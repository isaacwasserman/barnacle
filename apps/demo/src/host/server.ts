import { Database } from "bun:sqlite";
import {
	type BarnacleArgs,
	type BarnacleConfig,
	createBarnacle,
} from "@barnacle/core";
import { betterAuth as betterAuthIdentity } from "@barnacle/core/identity";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { testUtils } from "better-auth/plugins";
import { wrapBunSqlite } from "./sqlite";

const BARNACLE_DDL = await Bun.file(
	new URL(import.meta.resolve("@barnacle/core/migrations/sqlite.sql")),
).text();

export function createAuth(database: Database, baseURL: string) {
	return betterAuth({
		database: database as never,
		baseURL,
		emailAndPassword: { enabled: true },
		plugins: [testUtils()],
	});
}

export type Auth = ReturnType<typeof createAuth>;

export interface CreateAppOptions {
	/** SQLite path. Defaults to in-memory. */
	dbPath?: string;
	baseURL?: string;
	mount?: string;
	apiKey?: BarnacleConfig["apiKey"];
	canAccess?: BarnacleConfig["canAccess"];
	modelPrices?: BarnacleConfig["modelPrices"];
	/** Turns on the MCP server; at least 32 characters. */
	mcpSecret?: string;
}

export async function createApp(options: CreateAppOptions = {}) {
	const {
		dbPath = ":memory:",
		baseURL = "http://localhost:3000",
		mount = "/api/observability",
		apiKey = { publicKey: "pk-lf-demo", secretKey: "sk-lf-demo" },
		canAccess,
		modelPrices,
		mcpSecret,
	} = options;

	const inner = new Database(dbPath);
	inner.exec("PRAGMA journal_mode = WAL");
	const db = wrapBunSqlite(inner);

	const auth = createAuth(db, baseURL);
	const { runMigrations } = await getMigrations(auth.options);
	await runMigrations();
	inner.exec(BARNACLE_DDL);

	const barnacle = createBarnacle({
		database: {
			connection: db as unknown as BarnacleArgs["database"]["connection"],
			provider: "sqlite",
		},
		baseUrl: `${baseURL}${mount}`,
		// The portal page is the demo's sign-in page.
		identity: betterAuthIdentity(auth, { signInUrl: "/" }),
		config: {
			apiKey,
			canAccess,
			modelPrices,
			mcp: mcpSecret ? { secret: mcpSecret } : undefined,
		},
	});
	const handler = barnacle.createHandler({
		openApi: { servers: [{ url: mount }] },
	});

	async function fetch(request: Request): Promise<Response> {
		const { pathname } = new URL(request.url);
		if (pathname.startsWith("/api/auth")) return auth.handler(request);
		// MCP clients also look for OAuth metadata at the root `/.well-known/` path.
		if (
			pathname === mount ||
			pathname.startsWith(`${mount}/`) ||
			pathname.startsWith("/.well-known/")
		)
			return handler.handle(request);
		return Response.json({ error: "Not found" }, { status: 404 });
	}

	return { auth, barnacle, mount, fetch, close: () => inner.close() };
}

export type App = Awaited<ReturnType<typeof createApp>>;
