import {
	type HandlerOptions,
	type IdentityProvider,
	type SecurityScheme,
	createFutonicServiceConstructor,
	defineService,
} from "futonic";
import { oauthServer } from "futonic/oauth";
import { z } from "zod";
import { type AliasInput, registerAlias } from "./aliases.js";
import { canRead } from "./auth.js";
import { backfillCacheUsage } from "./backfill.js";
import { createBarnacleEndpoints } from "./endpoints/index.js";
import {
	type DrainOptions,
	type IngestWorker,
	type IngestWorkerOptions,
	drain,
	processQueueBatch,
	startIngestWorker,
} from "./ingestion.js";
import { limitsOf, withBodyLimits } from "./limits.js";
import { MCP_RESOURCE, MCP_SCOPES, createMcpEndpoint } from "./mcp.js";
import { barnacleSchema } from "./schema.js";
import type { BarnacleConfig, CostFunction } from "./types.js";

export {
	DEFAULT_MAX_INGESTION_BYTES,
	LEVELS,
	OBSERVATION_TYPES,
} from "./types.js";
export type {
	DrainOptions,
	IngestWorker,
	IngestWorkerOptions,
} from "./ingestion.js";
export type {
	ApiKeyPair,
	BarnacleConfig,
	CanAccess,
	CostCall,
	CostFunction,
	IngestionConfig,
	Level,
	LimitsConfig,
	LiveConfig,
	ReadsConfig,
	McpConfig,
	ModelPrice,
	ObservationType,
} from "./types.js";
export type {
	Observation,
	Page,
	PageMeta,
	SessionDetail,
	SessionSummary,
	TraceDetail,
	TraceSummary,
	UserSummary,
} from "./dto.js";
export type { Alias, AliasInput } from "./aliases.js";
export type { Condition } from "./conditions.js";
export type { MetricsQuery, MetricsRow } from "./metrics.js";
export type { LiveObservation, LiveSnapshot, LiveTrace } from "./live.js";
export { LIVE_GROUP_BY, LIVE_NO_GROUP, type LiveGroupBy } from "./live-keys.js";
export type { BarnacleSchema } from "./schema.js";
export { TRACE_SEARCH_FIELDS } from "./filter.js";
export { priceUsage } from "./usage.js";

export type * from "better-call";
export type * from "futonic";

const configSchema = z.object({
	apiKey: z.object({
		publicKey: z.string().min(1),
		secretKey: z.string().min(1),
	}),
	canAccess: z
		.custom<BarnacleConfig["canAccess"]>(
			(v) => v == null || typeof v === "function",
		)
		.optional(),
	mcp: z
		.object({
			secret: z.string().min(32),
			accessTokenTtl: z.number().int().positive().optional(),
			refreshTokenTtl: z.number().int().positive().optional(),
		})
		.optional(),
	modelPrices: z
		.array(
			z.object({
				match: z.union([z.string(), z.instanceof(RegExp)]),
				inputPerToken: z.number().optional(),
				outputPerToken: z.number().optional(),
				prices: z.record(z.string(), z.number()).optional(),
				cost: z
					.custom<CostFunction>((value) => typeof value === "function")
					.optional(),
			}),
		)
		.optional(),
	maxIngestionBytes: z.number().int().positive().optional(),
	ingestion: z
		.discriminatedUnion("mode", [
			z.object({ mode: z.literal("inline") }),
			z.object({
				mode: z.literal("buffer"),
				flushIntervalMs: z.number().int().positive().optional(),
				maxBufferedSpans: z.number().int().positive().optional(),
			}),
			z.object({ mode: z.literal("queue") }),
		])
		.optional(),
	live: z
		.union([
			z.literal(false),
			z.object({
				...Object.fromEntries(
					[
						"intervalMs",
						"windowMs",
						"maxRows",
						"maxKeys",
						"maxTraces",
						"maxObservationsPerTrace",
						"maxObservations",
						"maxRowSummaries",
						"rankSample",
						"streamMs",
						"heartbeatMs",
						"countIntervalMs",
						"maxCountIntervalMs",
						"countCostFactor",
						"maxViewMs",
						"maxCachedReads",
					].map((key) => [key, z.number().int().positive().optional()]),
				),
				idleMs: z.number().int().nonnegative().optional(),
				overlapMs: z.number().int().nonnegative().optional(),
				transport: z.enum(["sse", "poll"]).optional(),
			}),
		])
		.optional(),
	limits: z
		.object({
			maxRequestBytes: z.number().int().positive().optional(),
			maxValueBytes: z.number().int().positive().optional(),
			maxStringBytes: z.number().int().positive().optional(),
			maxResponseBytes: z.number().int().positive().optional(),
			maxTraceObservations: z.number().int().positive().optional(),
			maxSessionTraces: z.number().int().positive().optional(),
			maxExportBytes: z.number().int().positive().optional(),
		})
		.optional(),
	reads: z
		.object({
			maxConnections: z.number().int().positive().optional(),
			statementTimeoutMs: z.number().int().positive().optional(),
		})
		.optional(),
});

export const barnacleServiceDefinition = defineService({
	id: "barnacle",
	dbSchema: barnacleSchema,
	configSchema,
	identity: { enabled: true },
	access: (identity, config) => canRead(config as BarnacleConfig, identity),
	extensions: (use) => [
		use(
			oauthServer({
				resources: {
					[MCP_RESOURCE]: { name: "Barnacle", scopes: MCP_SCOPES },
				},
				settings: (config) => config.mcp ?? null,
			}),
		),
	],
	endpoints: (defineEndpoint) => createBarnacleEndpoints(defineEndpoint),
	serviceMethods: (define) => ({
		/** Writes buffered or queued spans now. See {@link Barnacle.ingestion}. */
		drainIngestion: define((options: DrainOptions, svc) => drain(svc, options)),
		processIngestQueueBatch: define(async (_: undefined, svc) =>
			processQueueBatch(svc),
		),
		registerAlias: define((input: AliasInput, svc) =>
			registerAlias(svc, input),
		),
		backfillCacheUsage: define(async (_: undefined, svc) =>
			backfillCacheUsage(svc),
		),
		/**
		 * Deletes traces (with their observations and scores) that started
		 * before `before`, and session scores older than `before`.
		 */
		deleteTracesBefore: define(async (input: { before: Date }, { db }) => {
			const cutoff = input.before.toISOString();
			return db.transaction().execute(async (trx) => {
				await trx
					.deleteFrom("scores")
					.where((eb) =>
						eb.or([
							eb("traceId", "in", (sub) =>
								sub
									.selectFrom("traces")
									.select("traces.id")
									.where("traces.timestamp", "<", cutoff),
							),
							eb.and([
								eb("sessionId", "is not", null),
								eb("timestamp", "<", cutoff),
							]),
						]),
					)
					.execute();
				await trx
					.deleteFrom("observations")
					.where("traceId", "in", (eb) =>
						eb
							.selectFrom("traces")
							.select("traces.id")
							.where("traces.timestamp", "<", cutoff),
					)
					.execute();
				const result = await trx
					.deleteFrom("traces")
					.where("timestamp", "<", cutoff)
					.executeTakeFirst();
				return { deletedTraces: Number(result.numDeletedRows) };
			});
		}),
	}),
});

const barnacleConstructor = createFutonicServiceConstructor(
	barnacleServiceDefinition,
);

const securitySchemes: Record<string, SecurityScheme> = {
	sessionCookie: {
		type: "apiKey",
		in: "cookie",
		name: "session",
		description:
			"The host's sign-in session, as its identity provider reads it. It authorizes the read API, as an alternative to `langfuseBasic`.",
	},
	langfuseBasic: {
		type: "http",
		scheme: "basic",
		description:
			"Langfuse key pair as HTTP Basic auth: the public key is the user name and the secret key is the password. It authorizes ingestion and the read API.",
	},
};

function withAuthDocs(options: HandlerOptions): HandlerOptions {
	if (options.openApi === false) return options;
	const openApi = options.openApi ?? {};
	return {
		...options,
		openApi: {
			...openApi,
			info: { title: "Barnacle", version: "0.1.0", ...openApi.info },
			securitySchemes: { ...securitySchemes, ...openApi.securitySchemes },
			security: openApi.security ?? [
				{ langfuseBasic: [] },
				{ sessionCookie: [] },
			],
		},
	};
}

/**
 * Options for {@link createBarnacle}: `config`, `database`, `identity` (the
 * host's identity provider), `baseUrl` (the public URL of the mount; needed
 * for MCP), and an optional `logger`.
 */
export type BarnacleArgs = Omit<
	Parameters<typeof barnacleConstructor>[0],
	"config" | "identity"
> & {
	config: BarnacleConfig;
	/** Who the signed-in user is. Without it, only the key pair can read. */
	identity?: IdentityProvider;
};

/** For hosts without sign-in: nobody is ever signed in. */
const NO_IDENTITY: IdentityProvider = {
	identify: async () => null,
	signIn: () =>
		Response.json({ message: "This host has no sign-in." }, { status: 404 }),
};

export type BarnacleEndpoints = ReturnType<typeof createBarnacleEndpoints>;

/** Endpoints type for the typed client. */
export type BarnacleRouter = BarnacleEndpoints;

/**
 * Creates the Barnacle service. Mount `createHandler()` on a catch-all route,
 * then point Langfuse SDKs at that base path.
 */
export function createBarnacle(options: BarnacleArgs) {
	if (options.config.mcp) {
		if (!options.baseUrl) throw new Error("Barnacle: mcp needs baseUrl.");
		if (!options.identity?.refresh) {
			throw new Error(
				"Barnacle: mcp needs an identity provider with refresh(), such as betterAuth or oidc.",
			);
		}
	}
	const service = barnacleConstructor({
		...options,
		identity: options.identity ?? NO_IDENTITY,
	});
	return {
		...service,
		createHandler: (handlerOptions: HandlerOptions = {}) => {
			const handler = service.createHandler(withAuthDocs(handlerOptions));
			const basePath = (
				handlerOptions.basePath ??
				(options.baseUrl ? new URL(options.baseUrl).pathname : "")
			).replace(/\/$/, "");
			const mcp = createMcpEndpoint(
				options.config,
				service.extensions.oauth,
				basePath,
				handler.handle,
			);
			return {
				handle: withBodyLimits(
					(request: Request) => mcp(request) ?? handler.handle(request),
					limitsOf(options.config),
				),
			};
		},
		/**
		 * Gives `target` (a user id, for example) a readable `alias`. The portal
		 * shows the alias wherever the target appears in trace data, links it to
		 * `url`, and shows `metadata` on hover. A second call for the same target
		 * replaces its alias.
		 */
		registerAlias: (input: AliasInput) =>
			service.serviceMethods.registerAlias(input),
		/**
		 * Splits cached input tokens out of observations stored before Barnacle
		 * read cache usage, and calculates their cost again with `modelPrices`.
		 * A cost that the SDK sent stays as it is. Safe to run more than once.
		 * Returns the number of observations that changed.
		 */
		backfillCacheUsage: () =>
			service.serviceMethods.backfillCacheUsage(undefined),
		ingestion: {
			/**
			 * Writes buffered spans (`buffer` mode) or queued spans (`queue` mode)
			 * until none remain or `timeLimitMs` passes. Call it on shutdown, or
			 * from a scheduled job on a serverless host.
			 */
			drain: (drainOptions: DrainOptions = {}) =>
				service.serviceMethods.drainIngestion(drainOptions),
			/**
			 * Starts a loop that writes queued spans (`queue` mode). Start it once
			 * at startup, in the web process or in a separate worker process.
			 */
			startWorker: (workerOptions: IngestWorkerOptions = {}): IngestWorker => {
				if (options.config.ingestion?.mode !== "queue") {
					throw new Error('startWorker needs config.ingestion.mode "queue"');
				}
				return startIngestWorker(
					() => service.serviceMethods.processIngestQueueBatch(undefined),
					(error) =>
						(options.logger ?? console).error("ingest worker failed", error),
					workerOptions,
				);
			},
		},
	};
}

export type Barnacle = ReturnType<typeof createBarnacle>;
