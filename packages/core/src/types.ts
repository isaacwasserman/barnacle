import type {
	DefineEndpoint,
	KyselyFromServiceDBSchema,
	ServiceContext,
} from "futonic";
import type { BarnacleSchema } from "./schema.js";

export const OBSERVATION_TYPES = [
	"SPAN",
	"GENERATION",
	"EVENT",
	"AGENT",
	"TOOL",
	"CHAIN",
	"RETRIEVER",
	"EVALUATOR",
	"EMBEDDING",
	"GUARDRAIL",
] as const;
export type ObservationType = (typeof OBSERVATION_TYPES)[number];

/** Langfuse observation levels, from least to most severe. */
export const LEVELS = ["DEBUG", "DEFAULT", "WARNING", "ERROR"] as const;
export type Level = (typeof LEVELS)[number];

/**
 * A signed-in better-auth user. It has the standard better-auth user fields and
 * any additional fields of the host.
 */
export interface SessionUser {
	id: string;
	email?: string | null;
	name?: string | null;
	emailVerified?: boolean;
	image?: string | null;
	createdAt?: Date;
	updatedAt?: Date;
	[field: string]: unknown;
}

/** A better-auth session record. */
export interface SessionRecord {
	id: string;
	userId: string;
	token?: string;
	expiresAt: Date;
	createdAt?: Date;
	updatedAt?: Date;
	ipAddress?: string | null;
	userAgent?: string | null;
	[field: string]: unknown;
}

/**
 * The part of a better-auth instance that Barnacle uses. Pass the host's
 * `betterAuth(...)` instance.
 */
export interface AuthLike {
	api: {
		getSession(opts: { headers: Headers }): Promise<{
			user: SessionUser;
			session?: SessionRecord;
		} | null>;
	};
}

type SessionOf<A extends AuthLike> = NonNullable<
	Awaited<ReturnType<A["api"]["getSession"]>>
>;

/** The user that `getSession` of `A` returns, with the host's additional fields. */
export type AuthUser<A extends AuthLike = AuthLike> = SessionOf<A>["user"];

/** The session that `getSession` of `A` returns. */
export type AuthSession<A extends AuthLike = AuthLike> = SessionOf<A> extends {
	session: infer S;
}
	? S
	: SessionRecord | undefined;

/** The second argument of `canAccess`. */
export interface CanAccessContext<A extends AuthLike = AuthLike> {
	/** Undefined when the request uses an MCP OAuth access token. */
	session: AuthSession<A> | undefined;
}

/**
 * Turns on the MCP server at `<basePath>/mcp`. Barnacle is an OAuth resource
 * server only: an external authorization server issues the tokens, and
 * `verifyToken` checks them.
 */
export interface McpConfig<A extends AuthLike = AuthLike> {
	/** Issuer URLs of the authorization servers that issue tokens for the MCP server. */
	authorizationServers: string[];
	/** Scopes that MCP clients must request. */
	scopes?: string[];
	/**
	 * Checks an OAuth access token. Returns the user that the token was issued
	 * to, or null when the token is not valid. It must refuse a token whose
	 * audience is not `resource`, the URL of the MCP server.
	 */
	verifyToken(
		token: string,
		context: { resource: string; request: Request },
	): Promise<AuthUser<A> | null>;
}

export type CanAccess<A extends AuthLike = AuthLike> = (
	user: AuthUser<A>,
	context: CanAccessContext<A>,
) => boolean | Promise<boolean>;

/**
 * A Langfuse key pair. Clients send it as HTTP Basic auth
 * (`publicKey:secretKey`), the same as for Langfuse Cloud. It authorizes
 * ingestion and the read API.
 */
export interface ApiKeyPair {
	publicKey: string;
	secretKey: string;
}

/**
 * USD price per token for models that match `match`. Barnacle uses a price only
 * when the SDK sends no cost for an observation.
 */
export interface ModelPrice {
	match: string | RegExp;
	/** Price of an uncached input token. Same as `prices.input`. */
	inputPerToken?: number;
	/** Same as `prices.output`. */
	outputPerToken?: number;
	/**
	 * Price per usage type, keyed as in Langfuse model prices: `input`,
	 * `output`, `input_cache_read`, `input_cache_creation`, or any other usage
	 * key that the SDK sends. Usage types without a price get no cost.
	 */
	prices?: Record<string, number>;
}

export type BarnacleConfig<A extends AuthLike = AuthLike> = {
	/** The host's better-auth instance. It authenticates read API requests from signed-in users. */
	auth: A;
	/** The key pair that Langfuse SDKs and API clients use. */
	apiKey: ApiKeyPair;
	/**
	 * Decides if a signed-in user can read the data. It gets the user and the
	 * session exactly as `auth.api.getSession` returns them, so the host's
	 * additional user fields are typed. For an MCP request, it gets the user
	 * from `mcp.verifyToken` and no session. When you omit it, all signed-in
	 * users can read the data.
	 */
	canAccess?: CanAccess<A>;
	/** Turns on the MCP server. Without it, `<basePath>/mcp` answers 404. */
	mcp?: McpConfig<A>;
	/** Prices that Barnacle uses to calculate cost when the SDK sends none. */
	modelPrices?: ModelPrice[];
	/** Largest OTLP request body that the ingestion endpoint accepts. Default 10 MiB. */
	maxIngestionBytes?: number;
	/** When the ingestion endpoint writes spans. Default `{ mode: "inline" }`. */
	ingestion?: IngestionConfig;
};

/**
 * - `inline`: the request writes its spans before it answers. Works on every
 *   host, serverless included.
 * - `buffer`: the request keeps its spans in memory and answers at once. A
 *   timer writes them in batches. Needs a long-lived process; spans that are
 *   not written yet are lost if the process stops without `ingestion.drain()`.
 * - `queue`: the request stores its spans in the `ingest_queue` table and
 *   answers. A worker (`ingestion.startWorker()`) or a scheduled job
 *   (`ingestion.drain()`) writes them in batches.
 */
export type IngestionConfig =
	| { mode: "inline" }
	| {
			mode: "buffer";
			/** Time between writes. Default 1000 ms. */
			flushIntervalMs?: number;
			/**
			 * Spans held in memory before the endpoint answers 503, so the SDK
			 * retries later. Default 50 000.
			 */
			maxBufferedSpans?: number;
	  }
	| { mode: "queue" };

export const DEFAULT_FLUSH_INTERVAL_MS = 1000;
export const DEFAULT_MAX_BUFFERED_SPANS = 50_000;

export const DEFAULT_MAX_INGESTION_BYTES = 10 * 1024 * 1024;

export type Db = KyselyFromServiceDBSchema<BarnacleSchema>;
export type SvcCtx = ServiceContext<BarnacleConfig, Db>;
export type DefineBarnacleEndpoint = DefineEndpoint<BarnacleConfig, Db>;

export type DBTables = Db extends import("kysely").Kysely<infer S> ? S : never;
export type TraceRow = DBTables["traces"];
export type ObservationRow = DBTables["observations"];
