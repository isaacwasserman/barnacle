import {
	type HandlerOptions,
	type SecurityScheme,
	createFutonicServiceConstructor,
	defineService,
} from "futonic";
import { z } from "zod";
import { type AliasInput, registerAlias } from "./aliases.js";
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
import { createMcpEndpoint } from "./mcp.js";
import { barnacleSchema } from "./schema.js";
import type { AuthLike, BarnacleConfig, McpConfig } from "./types.js";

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
	AuthLike,
	AuthSession,
	AuthUser,
	BarnacleConfig,
	CanAccess,
	CanAccessContext,
	IngestionConfig,
	Level,
	McpConfig,
	ModelPrice,
	ObservationType,
	SessionRecord,
	SessionUser,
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
export type { BarnacleSchema } from "./schema.js";
export { TRACE_SEARCH_FIELDS } from "./filter.js";

export type * from "better-call";
export type * from "futonic";

const configSchema = z.object({
	auth: z.custom<AuthLike>((value) => value != null, {
		message: "auth is required",
	}),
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
			authorizationServers: z.array(z.url()).min(1),
			scopes: z.array(z.string().min(1)).optional(),
			verifyToken: z.custom<McpConfig["verifyToken"]>(
				(v) => typeof v === "function",
			),
		})
		.optional(),
	modelPrices: z
		.array(
			z.object({
				match: z.union([z.string(), z.instanceof(RegExp)]),
				inputPerToken: z.number().optional(),
				outputPerToken: z.number().optional(),
				prices: z.record(z.string(), z.number()).optional(),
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
});

export const barnacleServiceDefinition = defineService({
	id: "barnacle",
	dbSchema: barnacleSchema,
	configSchema,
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
		/** Deletes traces (and their observations) that started before `before`. */
		deleteTracesBefore: define(async (input: { before: Date }, { db }) => {
			const cutoff = input.before.toISOString();
			return db.transaction().execute(async (trx) => {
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
		name: "better-auth.session_token",
		description:
			"The host's better-auth session cookie. It authorizes the read API, as an alternative to `langfuseBasic`.",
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

/** Options for {@link createBarnacle}: `config`, `database`, and an optional `logger`. */
export type BarnacleArgs<A extends AuthLike = AuthLike> = Omit<
	Parameters<typeof barnacleConstructor>[0],
	"config"
> & { config: BarnacleConfig<A> };

export type BarnacleEndpoints = ReturnType<typeof createBarnacleEndpoints>;

/** Endpoints type for the typed client. */
export type BarnacleRouter = BarnacleEndpoints;

/**
 * Creates the Barnacle service. Mount `createHandler({ basePath })` on a
 * catch-all route, then point Langfuse SDKs at that base path.
 */
export function createBarnacle<A extends AuthLike>(options: BarnacleArgs<A>) {
	const service = barnacleConstructor(options as BarnacleArgs);
	return {
		...service,
		createHandler: (handlerOptions: HandlerOptions) => {
			const handler = service.createHandler(withAuthDocs(handlerOptions));
			const basePath = handlerOptions.basePath.replace(/\/$/, "");
			const mcp = createMcpEndpoint(options.config, basePath, handler.handle);
			return {
				handle: (request: Request) => mcp(request) ?? handler.handle(request),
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
