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

/** A signed-in better-auth user, as the read API sees it. */
export interface SessionUser {
	id: string;
	email: string | null;
	name: string | null;
}

/**
 * The part of a better-auth instance that Barnacle uses. Pass the host's
 * `betterAuth(...)` instance.
 */
export interface AuthLike {
	api: {
		getSession(opts: { headers: Headers }): Promise<{
			user: { id: string; email?: string | null; name?: string | null };
		} | null>;
	};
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
	inputPerToken: number;
	outputPerToken: number;
}

export type BarnacleConfig = {
	/** The host's better-auth instance. It authenticates read API requests from signed-in users. */
	auth: AuthLike;
	/** The key pair that Langfuse SDKs and API clients use. */
	apiKey: ApiKeyPair;
	/**
	 * Decides if a signed-in user can read the data. When you omit it, all
	 * signed-in users can read it.
	 */
	canAccess?: (user: SessionUser) => boolean | Promise<boolean>;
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
