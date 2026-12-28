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
	/**
	 * Calculates the cost of one observation, for pricing that a price per
	 * token cannot express. It replaces the other prices of this entry.
	 */
	cost?: CostFunction;
}

/** The observation that a `CostFunction` prices. */
export interface CostCall {
	model: string;
	/**
	 * Count per usage type, under the canonical names of `ModelPrice.prices`.
	 * `input` holds only the uncached input tokens.
	 */
	usage: Record<string, number>;
	/** All input tokens, cache reads and writes included. */
	inputTokens: number;
	outputTokens: number;
	/** Cache writes by TTL. `ttlSeconds` is null when the SDK does not send it. */
	cacheWrites: { tokens: number; ttlSeconds: number | null }[];
	modelParameters: Record<string, unknown> | null;
	/** Includes the span attributes that Barnacle does not use, in `attributes`. */
	metadata: Record<string, unknown> | null;
	startTime: string;
	endTime: string | null;
}

/**
 * Returns USD per line item, or null for no cost. The total is the sum of the
 * items, unless the function returns a `total`. It must be deterministic:
 * Barnacle can price an observation more than once.
 */
export type CostFunction = (call: CostCall) => Record<string, number> | null;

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
	/** The live timeline. `false` turns off its endpoints. */
	live?: LiveConfig | false;
	/** Limits on read queries: the read API, MCP and the live timeline. */
	reads?: ReadsConfig;
	/** Size limits on request bodies, stored values and responses. */
	limits?: LimitsConfig;
};

/** Size limits, so no single request, value or response can be too large. */
export interface LimitsConfig {
	/** Largest request body, on every endpoint but ingestion (see `maxIngestionBytes`). Default 1 MiB. */
	maxRequestBytes?: number;
	/**
	 * Largest stored input, output, metadata or model parameters value, as
	 * JSON. Ingestion replaces a larger value with
	 * `{"barnacle.cut": {bytes, preview}}`. Default 1 MiB.
	 */
	maxValueBytes?: number;
	/** Largest stored name, model, status message or tag. Ingestion cuts a longer one; ids stay whole. Default 16 KiB. */
	maxStringBytes?: number;
	/**
	 * Largest JSON response. Trace, session and observation reads stop
	 * adding items before it; any other larger response answers 400. Default 32 MiB.
	 */
	maxResponseBytes?: number;
	/** Most observations in `GET /traces/:id`. Default 5000. */
	maxTraceObservations?: number;
	/** Most traces in `GET /sessions/:id`. Default 500. */
	maxSessionTraces?: number;
	/**
	 * Largest trace export, as JSON. The export stops before it and says
	 * `"truncated": true`. Default 1 GiB.
	 */
	maxExportBytes?: number;
}

/**
 * Read queries have low priority. Ingestion has no limit, so it always finds
 * free connections. The limits apply in each process.
 */
export interface ReadsConfig {
	/** Most read queries at a time in one process. Default 4. */
	maxConnections?: number;
	/** Postgres and MySQL stop a read query after this long. Not on SQLite. Default 10 000 ms. */
	statementTimeoutMs?: number;
}

/**
 * The live timeline endpoints. Limits apply in each process: with several
 * server processes, each one reads and caches on its own.
 */
export interface LiveConfig {
	/** Time between reads of new traces. Default 2000 ms. */
	intervalMs?: number;
	/** How far back the timeline goes. Default 15 minutes. */
	windowMs?: number;
	/** Most rows (sessions, users or names) on the timeline. Default 20. */
	maxRows?: number;
	/** A row with no new traces for this long can give its place to a new row. Default 60 000 ms. */
	idleMs?: number;
	/**
	 * How the portal gets updates. `sse` keeps one stream open; use it on a
	 * long-lived server. `poll` sends one request per `intervalMs`; use it on
	 * a serverless host. Default `sse`.
	 */
	transport?: "sse" | "poll";
	/** Most rows a request can send in `keys` or `expand`. Default `2 * maxRows`. */
	maxKeys?: number;
	/** Most traces in one response; a busier read sets `truncated`. Default 500. */
	maxTraces?: number;
	/** Most observations of one trace in a response. Default 200. */
	maxObservationsPerTrace?: number;
	/** Most observations in one response. Default 20 000. */
	maxObservations?: number;
	/** Most row summaries in one response. Default 100. */
	maxRowSummaries?: number;
	/** Most of the newest traces that a snapshot reads to rank rows. Default 2000. */
	rankSample?: number;
	/**
	 * A delta also reads traces from this long before its cursor, for
	 * transactions that commit after the read. Default 5000 ms.
	 */
	overlapMs?: number;
	/** The server closes a stream after this long; the client reconnects. Default 5 minutes. */
	streamMs?: number;
	/** A stream with no events sends a comment this often. Default 15 000 ms. */
	heartbeatMs?: number;
	/** Shortest time between counts of active rows for one filter. Default 60 000 ms. */
	countIntervalMs?: number;
	/** Longest time between counts of active rows. Default 5 minutes. */
	maxCountIntervalMs?: number;
	/**
	 * After a count that took `d` ms, the next one waits at least
	 * `countCostFactor * d` ms. Default 50 (about 2% of one core).
	 */
	countCostFactor?: number;
	/**
	 * Longest time a viewer gets updates from one snapshot. After it, a poll
	 * answers 410 and a stream sends `end`; the client gets a new snapshot to
	 * go on. It stops tabs left open from reading forever. Default 30 minutes.
	 */
	maxViewMs?: number;
	/** Most cached reads in one process before old ones are dropped. Default 256. */
	maxCachedReads?: number;
}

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
