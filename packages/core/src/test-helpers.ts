import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { type BarnacleArgs, createBarnacle } from "./index.js";
import type { AuthLike, BarnacleConfig } from "./types.js";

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

export const SQLITE_DDL = readFileSync(
	new URL("../migrations/sqlite.sql", import.meta.url),
	"utf8",
);

export const KEYS = { publicKey: "pk-lf-test", secretKey: "sk-lf-test" };
export const MOUNT = "/api/observability";

/**
 * Fake better-auth: the `x-test-user` header is the signed-in user id. Users
 * whose id starts with `unverified` have an unverified email.
 */
export const fakeAuth = {
	api: {
		async getSession({ headers }: { headers: Headers }) {
			const id = headers.get("x-test-user");
			if (!id) return null;
			return {
				user: {
					id,
					email: `${id}@example.com`,
					name: id,
					emailVerified: !id.startsWith("unverified"),
					role: id === "alice" ? "admin" : "member",
				},
				session: {
					id: `session-${id}`,
					userId: id,
					expiresAt: new Date("2099-01-01T00:00:00.000Z"),
				},
			};
		},
	},
} satisfies AuthLike;

export function createTestService(
	config: Partial<BarnacleConfig<typeof fakeAuth>> = {},
) {
	const inner = new Database(":memory:");
	inner.exec(SQLITE_DDL);
	const service = createBarnacle({
		database: {
			connection: wrapBunSqlite(
				inner,
			) as unknown as BarnacleArgs["database"]["connection"],
			provider: "sqlite",
		},
		config: { auth: fakeAuth, apiKey: KEYS, ...config },
		logger: { info() {}, warn() {}, error() {}, debug() {} },
	});
	const handler = service.createHandler({ basePath: MOUNT });
	return { service, handler, inner };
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
