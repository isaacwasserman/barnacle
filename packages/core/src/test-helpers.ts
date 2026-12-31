import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import type { Identity } from "futonic";
import { session } from "futonic/identity";
import { type BarnacleArgs, createBarnacle } from "./index.js";
import type { BarnacleConfig } from "./types.js";

/** bun:sqlite does not set `stmt.reader`, which Kysely's SqliteDialect needs. */
export function wrapBunSqlite(inner: Database): Database {
	return new Proxy(inner, {
		get(target, prop) {
			if (prop === "prepare") {
				return (text: string) => {
					const stmt = target.prepare(text);
					const head = text.trimStart().toUpperCase();
					const reader =
						head.startsWith("SELECT") ||
						head.startsWith("WITH") ||
						head.startsWith("PRAGMA") ||
						/\bRETURNING\b/i.test(text);
					return new Proxy(stmt, {
						get(s, p) {
							if (p === "reader") return reader;
							const value = (s as never)[p];
							return typeof value === "function"
								? (value as (...a: unknown[]) => unknown).bind(s)
								: value;
						},
					});
				};
			}
			const value = (target as never)[prop];
			return typeof value === "function"
				? (value as (...a: unknown[]) => unknown).bind(target)
				: value;
		},
	}) as Database;
}

const migration = (name: string) =>
	readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), "utf8");

export const SQLITE_DDL = migration("sqlite");
const POSTGRES_DDL = migration("postgres");

export const KEYS = { publicKey: "pk-lf-test", secretKey: "sk-lf-test" };
export const MOUNT = "/api/observability";

export const BASE_URL = `http://localhost${MOUNT}`;
export const MCP_SECRET = "a-test-mcp-secret-of-at-least-32-chars";

function testIdentity(id: string): Identity {
	return {
		subject: id,
		email: `${id}@example.com`,
		name: id,
		claims: {
			emailVerified: !id.startsWith("unverified"),
			role: id === "alice" ? "admin" : "member",
		},
	};
}

/**
 * Fake host sign-in: the `x-test-user` header is the signed-in user id. Users
 * whose id starts with `unverified` have an unverified email. `removed` users
 * fail `refresh`.
 */
export function fakeIdentity(removed = new Set<string>()) {
	return session({
		identify: async (request) => {
			const id = request.headers.get("x-test-user");
			return id ? testIdentity(id) : null;
		},
		refresh: async (subject) =>
			removed.has(subject) ? null : testIdentity(subject),
		signInUrl: "http://localhost/login",
	});
}

function serviceOn(
	database: BarnacleArgs["database"],
	config: Partial<BarnacleConfig>,
) {
	const removedUsers = new Set<string>();
	const service = createBarnacle({
		database,
		baseUrl: BASE_URL,
		identity: fakeIdentity(removedUsers),
		config: { apiKey: KEYS, ...config },
		logger: { info() {}, warn() {}, error() {}, debug() {} },
	});
	return { service, handler: service.createHandler(), removedUsers };
}

export function createTestService(config: Partial<BarnacleConfig> = {}) {
	const inner = new Database(":memory:");
	inner.exec(SQLITE_DDL);
	const connection = wrapBunSqlite(
		inner,
	) as unknown as BarnacleArgs["database"]["connection"];
	return { inner, ...serviceOn({ connection, provider: "sqlite" }, config) };
}

/** A pool of one connection, because PGlite has only one session. */
function pglitePool(inner: PGlite) {
	let free = Promise.resolve();
	return {
		async connect() {
			const previous = free;
			let release = () => {};
			free = new Promise((resolve) => {
				release = resolve;
			});
			await previous;
			return {
				query: (text: string, params: readonly unknown[]) =>
					inner.query(text, [...params]),
				release,
			};
		},
		end: () => inner.close(),
	};
}

/** A test service on an in-process Postgres, which returns JSON columns parsed. */
export async function createPostgresTestService(
	config: Partial<BarnacleConfig> = {},
) {
	const inner = await PGlite.create();
	await inner.exec(POSTGRES_DDL);
	const connection = pglitePool(
		inner,
	) as unknown as BarnacleArgs["database"]["connection"];
	return { inner, ...serviceOn({ connection, provider: "pg" }, config) };
}

export function basicAuth(keys = KEYS): string {
	return `Basic ${Buffer.from(`${keys.publicKey}:${keys.secretKey}`).toString("base64")}`;
}

type Attr = string | number | boolean | string[];

export function attrs(values: Record<string, Attr>) {
	return Object.entries(values).map(([key, value]) => ({
		key,
		value: Array.isArray(value)
			? { arrayValue: { values: value.map((v) => ({ stringValue: v })) } }
			: typeof value === "string"
				? { stringValue: value }
				: typeof value === "boolean"
					? { boolValue: value }
					: Number.isInteger(value)
						? { intValue: String(value) }
						: { doubleValue: value },
	}));
}

const BASE_NANOS = 1_767_225_600_000n * 1_000_000n;

export function span(options: {
	traceId: string;
	spanId: string;
	parentSpanId?: string;
	name: string;
	startMs: number;
	endMs?: number;
	attributes?: Record<string, Attr>;
	error?: string;
}) {
	return {
		traceId: options.traceId,
		spanId: options.spanId,
		parentSpanId: options.parentSpanId,
		name: options.name,
		kind: 1,
		startTimeUnixNano: String(
			BASE_NANOS + BigInt(options.startMs) * 1_000_000n,
		),
		endTimeUnixNano:
			options.endMs === undefined
				? undefined
				: String(BASE_NANOS + BigInt(options.endMs) * 1_000_000n),
		attributes: attrs(options.attributes ?? {}),
		status: options.error ? { code: 2, message: options.error } : { code: 0 },
	};
}

export function exportRequest(
	spans: ReturnType<typeof span>[],
	resource: Record<string, Attr> = {},
) {
	return {
		resourceSpans: [
			{
				resource: {
					attributes: attrs({ "service.name": "test", ...resource }),
				},
				scopeSpans: [
					{ scope: { name: "langfuse-sdk", version: "6.2.0" }, spans },
				],
			},
		],
	};
}
