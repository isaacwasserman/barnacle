import type {
	DefineEndpoint,
	Identity,
	KyselyFromServiceDBSchema,
	ServiceContext,
} from "futonic";
import type { OAuthServerApi } from "futonic/oauth";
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

/** Decides if a signed-in user can read the data. */
export type CanAccess = (identity: Identity) => boolean | Promise<boolean>;

/**
 * Turns on the MCP server at `<basePath>/mcp`. Barnacle is its OAuth
 * authorization server; users sign in through the host's identity provider.
 */
export interface McpConfig {
	/** Key material for OAuth cookies and signing keys; at least 32 characters. Keep it stable. */
	secret: string;
	/** Seconds. Defaults to 1 hour; a removed user keeps MCP access for at most this long. */
	accessTokenTtl?: number;
	/** Seconds. Defaults to 30 days. */
	refreshTokenTtl?: number;
}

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

export type BarnacleConfig = {
	/** The key pair that Langfuse SDKs and API clients use. */
	apiKey: ApiKeyPair;
	/**
	 * Decides if a signed-in user can read the data, in the portal and over
	 * MCP. It gets the identity from the host's identity provider. When you
	 * omit it, all signed-in users can read the data.
	 */
	canAccess?: CanAccess;
	/** Turns on the MCP server. Without it, `<basePath>/mcp` answers 404. */
	mcp?: McpConfig;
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
type Extensions = { oauth: OAuthServerApi<"/mcp"> };
export type SvcCtx = ServiceContext<
	BarnacleConfig,
	Db,
	undefined,
	false,
	Extensions
>;
/** The context of an endpoint, which also knows the signed-in user. */
export type EndpointCtx = ServiceContext<
	BarnacleConfig,
	Db,
	undefined,
	true,
	Extensions
>;
export type DefineBarnacleEndpoint = DefineEndpoint<
	BarnacleConfig,
	Db,
	undefined,
	true,
	Extensions
>;

export type DBTables = Db extends import("kysely").Kysely<infer S> ? S : never;
export type TraceRow = DBTables["traces"];
export type ObservationRow = DBTables["observations"];
