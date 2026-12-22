import { APIError } from "better-call";
import {
	type Expression,
	type ExpressionBuilder,
	type SqlBool,
	sql,
} from "kysely";
import { z } from "zod";
import { aliasSchema, aliasesIn, aliasesOf } from "../aliases.js";
import { headersOf, requireReader } from "../auth.js";
import { bad } from "../conditions.js";
import {
	sessionDetailSchema,
	sessionSummarySchema,
	toObservation,
	toTraceDetail,
	toTraceSummary,
	toTraceWithIo,
	traceDetailSchema,
	traceSummarySchema,
	userSummarySchema,
} from "../dto.js";
import { exportStream } from "../export.js";
import { traceSearch } from "../filter.js";
import { limitsOf, readWithinBudget } from "../limits.js";
import { parseMetricsQuery, runMetricsQuery } from "../metrics.js";
import { PROJECT_ID, listObservationsV2 } from "../observations-api.js";
import { readQuery } from "../read-budget.js";
import { listScoresV3, scoresQuerySchema } from "../scores.js";
import { type Dialect, afterRow, jsonArrayHas, likeEscape } from "../sql.js";
import type {
	DBTables,
	Db,
	DefineBarnacleEndpoint,
	EndpointCtx,
	ObservationRow,
	TraceRow,
} from "../types.js";

type Ctx = { context: { serviceCtx: EndpointCtx } };
type TraceEb = ExpressionBuilder<DBTables, "traces">;

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 1000;

const multi = z.union([z.string(), z.array(z.string())]).optional();
const many = (value: string | string[] | undefined) =>
	[value ?? []].flat().filter(Boolean);

function pageOf(query?: { page?: string; limit?: string }) {
	const page = Number(query?.page ?? 1);
	const limit = Number(query?.limit ?? DEFAULT_LIMIT);
	if (!Number.isInteger(page) || page < 1)
		bad("page must be an integer of 1 or more");
	if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT)
		bad(`limit must be an integer from 1 to ${MAX_LIMIT}`);
	return { page, limit, offset: (page - 1) * limit };
}

function metaOf(page: number, limit: number, totalItems: number) {
	return { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) };
}

const pageMetaSchema = z.object({
	page: z.number(),
	limit: z.number(),
	totalItems: z.number(),
	totalPages: z.number(),
});

const pagedSchema = <T extends z.ZodType>(item: T) =>
	z.object({
		data: z.array(item),
		meta: pageMetaSchema,
		aliases: z.array(aliasSchema),
	});

function iso(value: string | undefined, field: string): string | null {
	if (!value) return null;
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) bad(`${field} must be an ISO 8601 date`);
	return date.toISOString();
}

const scopeQuery = {
	fromTimestamp: z
		.string()
		.optional()
		.describe("Earliest trace start time (ISO 8601)"),
	toTimestamp: z
		.string()
		.optional()
		.describe("Latest trace start time (ISO 8601)"),
	environment: multi,
	page: z.string().optional(),
	limit: z.string().optional(),
};

type Scope = {
	fromTimestamp?: string;
	toTimestamp?: string;
	environment?: string | string[];
};

function traceScope(scope: Scope | undefined) {
	const from = iso(scope?.fromTimestamp, "fromTimestamp");
	const to = iso(scope?.toTimestamp, "toTimestamp");
	const environments = many(scope?.environment);
	return (eb: TraceEb): Expression<SqlBool> => {
		const parts: Expression<SqlBool>[] = [];
		if (from) parts.push(eb("traces.timestamp", ">=", from));
		if (to) parts.push(eb("traces.timestamp", "<=", to));
		if (environments.length)
			parts.push(eb("traces.environment", "in", environments));
		return parts.length ? eb.and(parts) : sql<SqlBool>`1 = 1`;
	};
}

const traceFilterQuery = {
	q: z
		.string()
		.optional()
		.describe("Lucene-style search, e.g. `name:chat level:ERROR`"),
	name: z.string().optional(),
	userId: z.string().optional(),
	sessionId: z.string().optional(),
	release: z.string().optional(),
	version: z.string().optional(),
	tags: multi,
};

type TraceFilter = Scope & {
	[K in keyof typeof traceFilterQuery]?: z.infer<(typeof traceFilterQuery)[K]>;
};

/** The `WHERE` of the trace list and the trace export. */
function traceFilter(dialect: Dialect, query: TraceFilter | undefined) {
	const scope = traceScope(query);
	const search = traceSearch(dialect, query?.q);
	const tags = many(query?.tags);
	return (eb: TraceEb) =>
		eb.and([
			scope(eb),
			...(search ? [search(eb)] : []),
			...(["name", "userId", "sessionId", "release", "version"] as const)
				.filter((field) => query?.[field] !== undefined)
				.map((field) => eb(`traces.${field}`, "=", query?.[field] as string)),
			...tags.map((tag) => jsonArrayHas(dialect, sql.ref("traces.tags"), tag)),
		]);
}

function num(value: unknown): number {
	const n = Number(value ?? 0);
	return Number.isFinite(n) ? n : 0;
}

function costOrNull(value: unknown): number | null {
	return value === null || value === undefined ? null : num(value);
}

const errorCount = (eb: TraceEb) =>
	sql<number>`sum(case when ${eb.ref("traces.level")} = 'ERROR' then 1 else 0 end)`;
const lastSeen = sql<string>`max(coalesce(${sql.ref("traces.endTime")}, ${sql.ref("traces.timestamp")}))`;
/** The trace aggregates of a session or user. */
const traceStats = (eb: TraceEb) =>
	[
		eb.fn.countAll<number>().as("traceCount"),
		eb.fn.min("timestamp").as("firstSeen"),
		lastSeen.as("lastSeen"),
		eb.fn.sum<number>("totalTokens").as("totalTokens"),
		sql<number | null>`sum(${eb.ref("totalCost")})`.as("totalCost"),
		errorCount(eb).as("errorCount"),
	] as const;

function statsOf(
	r: Record<
		| "traceCount"
		| "firstSeen"
		| "lastSeen"
		| "totalTokens"
		| "totalCost"
		| "errorCount",
		unknown
	>,
) {
	return {
		traceCount: num(r.traceCount),
		firstSeen: String(r.firstSeen),
		lastSeen: String(r.lastSeen),
		totalTokens: num(r.totalTokens),
		totalCost: costOrNull(r.totalCost),
		errorCount: num(r.errorCount),
	};
}

const durationOf = (r: { firstSeen: unknown; lastSeen: unknown }) =>
	Math.max(0, Date.parse(String(r.lastSeen)) - Date.parse(String(r.firstSeen)));

const contains = (eb: TraceEb, column: "userId" | "sessionId", term: string) =>
	eb(sql`lower(${eb.ref(column)})`, "like", `%${likeEscape(term)}%`);

const TRACE_ORDER = {
	timestamp: "timestamp",
	name: "name",
	userId: "userId",
	sessionId: "sessionId",
	latency: "latencyMs",
	totalCost: "totalCost",
	totalTokens: "totalTokens",
	observationCount: "observationCount",
} as const;

function traceOrder(raw: string | undefined) {
	const [field = "timestamp", direction = "desc"] = (
		raw ?? "timestamp.desc"
	).split(".");
	const column = TRACE_ORDER[field as keyof typeof TRACE_ORDER];
	if (!column || (direction !== "asc" && direction !== "desc"))
		bad(
			`orderBy must be <field>.<asc|desc>, with field one of: ${Object.keys(TRACE_ORDER).join(", ")}`,
		);
	return { column, direction: direction as "asc" | "desc" };
}

async function userIdsBySession(db: Db, sessionIds: string[]) {
	const map = new Map<string, string[]>();
	if (!sessionIds.length) return map;
	const rows = await db
		.selectFrom("traces")
		.select(["sessionId", "userId"])
		.distinct()
		.where("sessionId", "in", sessionIds)
		.where("userId", "is not", null)
		.execute();
	for (const row of rows) {
		if (!row.sessionId || !row.userId) continue;
		map.set(row.sessionId, [...(map.get(row.sessionId) ?? []), row.userId]);
	}
	return map;
}

/**
 * The read API: Langfuse's public read endpoints, plus Barnacle extensions for
 * traces, sessions and users. A request authenticates with the Langfuse key
 * pair or with the host's signed-in user.
 */

export function createReadApiEndpoints(defineEndpoint: DefineBarnacleEndpoint) {
	// biome-ignore lint/suspicious/noExplicitAny: passthrough over defineEndpoint's generic signature
	const readEndpoint = ((path: any, options: any, handler: any) =>
		defineEndpoint(
			path,
			{
				...options,
				metadata: {
					...options.metadata,
					openapi: {
						tags: ["Read API"],
						security: [{ langfuseBasic: [] }, { sessionCookie: [] }],
						...options.metadata?.openapi,
					},
				},
			},
			async (ctx: unknown) => {
				const svc = (ctx as Ctx).context.serviceCtx;
				await requireReader(svc, headersOf(ctx));
				// One connection per request: its queries run in order.
				return readQuery(svc, (db) =>
					handler({
						...(ctx as Ctx),
						context: {
							...(ctx as Ctx).context,
							serviceCtx: { ...svc, db },
						},
					}),
				);
			},
		)) as unknown as DefineBarnacleEndpoint;

	const svcOf = (ctx: unknown) => (ctx as Ctx).context.serviceCtx;

	const listProjects = readEndpoint(
		"/api/public/projects",
		{
			method: "GET",
			metadata: {
				openapi: { summary: "The project of this Barnacle instance" },
			},
		},
		async () => ({
			data: [
				{
					id: PROJECT_ID,
					name: "Barnacle",
					organization: { id: PROJECT_ID, name: "Barnacle" },
					metadata: {},
				},
			],
		}),
	);

	const listObservations = readEndpoint(
		"/api/public/v2/observations",
		{
			method: "GET",
			query: z
				.object({
					fields: z.string().optional(),
					expandMetadata: z.string().optional(),
					limit: z.string().optional(),
					cursor: z.string().optional(),
					parseIoAsJson: z.string().optional(),
					name: z.string().optional(),
					userId: z.string().optional(),
					sessionId: z.string().optional(),
					type: z.string().optional(),
					traceId: z.string().optional(),
					level: z.string().optional(),
					parentObservationId: z.string().optional(),
					isRootObservation: z.string().optional(),
					environment: multi,
					fromStartTime: z.string().optional(),
					toStartTime: z.string().optional(),
					version: z.string().optional(),
					filter: z.string().optional(),
				})
				.optional(),
			metadata: {
				openapi: {
					summary: "List observations (Langfuse v2)",
					description:
						"Newest first, with cursor pagination. `fields` selects field groups: core, basic, time, io, metadata, model, usage, prompt, metrics, trace_context. Default: core,basic.",
				},
			},
		},
		async (ctx) => {
			const svc = svcOf(ctx);
			return listObservationsV2(
				svc.db,
				svc.dialect,
				svc.config,
				ctx.query ?? {},
			);
		},
	);

	const metrics = readEndpoint(
		"/api/public/v2/metrics",
		{
			method: "GET",
			query: z.object({ query: z.string() }),
			metadata: {
				openapi: {
					summary: "Query metrics (Langfuse v2)",
					description:
						"`query` is JSON: `{view, dimensions, metrics, filters, timeDimension, fromTimestamp, toTimestamp, orderBy, config}`. Views: `observations` (Langfuse) and `traces` (Barnacle).",
				},
			},
		},
		async (ctx) => ({
			data: await runMetricsQuery(
				svcOf(ctx).db,
				svcOf(ctx).dialect,
				parseMetricsQuery(ctx.query.query),
			),
		}),
	);

	const listScores = readEndpoint(
		"/api/public/v3/scores",
		{
			method: "GET",
			query: scoresQuerySchema.optional(),
			metadata: {
				openapi: {
					summary: "List scores (Langfuse v3)",
					description:
						"Newest first, with cursor pagination. Barnacle stores no experiment, config, annotation queue or author scores, so a filter on `experimentId`, `configId`, `queueId` or `authorUserId` returns no scores.",
				},
			},
		},
		async (ctx) => {
			const svc = svcOf(ctx);
			return listScoresV3(svc.db, svc.dialect, ctx.query ?? {});
		},
	);

	const listTraces = readEndpoint(
		"/api/public/v2/traces",
		{
			method: "GET",
			query: z
				.object({
					...scopeQuery,
					...traceFilterQuery,
					orderBy: z.string().optional().describe("e.g. `timestamp.desc`"),
				})
				.optional(),
			output: pagedSchema(traceSummarySchema),
			metadata: { openapi: { summary: "List traces (Barnacle extension)" } },
		},
		async (ctx) => {
			const { db, dialect } = svcOf(ctx);
			const query = ctx.query;
			const { page, limit, offset } = pageOf(query);
			const { column, direction } = traceOrder(query?.orderBy);
			const where = traceFilter(dialect, query);
			const rows = await db
				.selectFrom("traces")
				.selectAll()
				.where(where)
				.orderBy(column, direction)
				.orderBy("id")
				.limit(limit)
				.offset(offset)
				.execute();
			const countRow = await db
				.selectFrom("traces")
				.where(where)
				.select((eb) => eb.fn.countAll<number>().as("count"))
				.executeTakeFirst();
			return {
				data: rows.map((row) => toTraceSummary(dialect, row)),
				meta: metaOf(page, limit, num(countRow?.count)),
				aliases: await aliasesOf(
					db,
					dialect,
					rows.flatMap((r) => [r.id, r.name, r.userId, r.sessionId]),
				),
			};
		},
	);

	// Not a readEndpoint: the stream outlives the handler, so each batch takes
	// its own read connection.
	const exportTraces = defineEndpoint(
		"/api/public/export/traces",
		{
			method: "GET",
			query: z
				.object({
					fromTimestamp: scopeQuery.fromTimestamp,
					toTimestamp: scopeQuery.toTimestamp,
					environment: scopeQuery.environment,
					...traceFilterQuery,
				})
				.optional(),
			metadata: {
				openapi: {
					tags: ["Read API"],
					security: [{ langfuseBasic: [] }, { sessionCookie: [] }],
					summary:
						"Download traces with their observations (Barnacle extension)",
					description:
						'The traces that the filters of `GET /v2/traces` select, oldest first, as one streamed JSON file: `{"data": [trace with observations, ...], "truncated": false}`. The file stops before `limits.maxExportBytes` and then says `"truncated": true`. A file that does not parse was cut by a failed download.',
				},
			},
		},
		async (ctx) => {
			const svc = svcOf(ctx);
			await requireReader(svc, headersOf(ctx));
			const where = traceFilter(svc.dialect, ctx.query);
			return new Response(exportStream(svc, where), {
				headers: {
					"content-type": "application/json",
					"content-disposition": 'attachment; filename="traces.json"',
					"cache-control": "no-store",
				},
			});
		},
	);

	const getTrace = readEndpoint(
		"/api/public/v2/traces/:id",
		{
			method: "GET",
			output: traceDetailSchema,
			metadata: {
				openapi: {
					summary: "A trace with its observations (Barnacle extension)",
				},
			},
		},
		async (ctx) => {
			const { db, dialect } = svcOf(ctx);
			const { id } = ctx.params as { id: string };
			const trace = await db
				.selectFrom("traces")
				.selectAll()
				.where("id", "=", id)
				.executeTakeFirst();
			if (!trace)
				throw new APIError("NOT_FOUND", { message: "Trace not found" });
			const limits = limitsOf(svcOf(ctx).config);
			const read = await readWithinBudget({
				limits,
				max: limits.maxTraceObservations,
				next: (after: ObservationRow | undefined, size) =>
					db
						.selectFrom("observations")
						.selectAll()
						.where("traceId", "=", id)
						.where(afterRow("startTime", after && [after.startTime, after.id]))
						.orderBy("startTime", "asc")
						.orderBy("id")
						.limit(size)
						.execute(),
				map: (row) => toObservation(dialect, row),
			});
			const detail = toTraceDetail(dialect, trace, read.items, [], read.more);
			return { ...detail, aliases: await aliasesIn(db, dialect, detail) };
		},
	);

	const listSessions = readEndpoint(
		"/api/public/v2/sessions",
		{
			method: "GET",
			query: z
				.object({
					...scopeQuery,
					q: z.string().optional().describe("Session id or user id contains"),
				})
				.optional(),
			output: pagedSchema(sessionSummarySchema),
			metadata: { openapi: { summary: "List sessions (Barnacle extension)" } },
		},
		async (ctx) => {
			const { db, dialect } = svcOf(ctx);
			const { page, limit, offset } = pageOf(ctx.query);
			const scope = traceScope(ctx.query);
			const term = ctx.query?.q?.trim().toLowerCase();
			const where = (eb: TraceEb) =>
				eb.and([
					scope(eb),
					eb("sessionId", "is not", null),
					...(term
						? [
								eb.or([
									contains(eb, "sessionId", term),
									contains(eb, "userId", term),
								]),
							]
						: []),
				]);
			const rows = await db
				.selectFrom("traces")
				.where(where)
				.select((eb) => ["sessionId", ...traceStats(eb)])
				.groupBy("sessionId")
				.orderBy(lastSeen, "desc")
				.limit(limit)
				.offset(offset)
				.execute();
			const countRow = await db
				.selectFrom("traces")
				.where(where)
				.select(
					sql<number>`count(distinct ${sql.ref("sessionId")})`.as("count"),
				)
				.executeTakeFirst();
			const users = await userIdsBySession(
				db,
				rows.map((r) => r.sessionId as string),
			);
			const aliases = await aliasesOf(db, dialect, [
				...rows.map((r) => r.sessionId),
				...[...users.values()].flat(),
			]);
			return {
				data: rows.map((r) => ({
					id: r.sessionId as string,
					userIds: users.get(r.sessionId as string) ?? [],
					...statsOf(r),
					durationMs: durationOf(r),
				})),
				meta: metaOf(page, limit, num(countRow?.count)),
				aliases,
			};
		},
	);

	const getSession = readEndpoint(
		"/api/public/v2/sessions/:id",
		{
			method: "GET",
			output: sessionDetailSchema,
			metadata: {
				openapi: { summary: "A session with its traces (Barnacle extension)" },
			},
		},
		async (ctx) => {
			const { db, dialect } = svcOf(ctx);
			const { id } = ctx.params as { id: string };
			const stats = await db
				.selectFrom("traces")
				.where("sessionId", "=", id)
				.select(traceStats)
				.executeTakeFirst();
			if (!stats || !num(stats.traceCount))
				throw new APIError("NOT_FOUND", { message: "Session not found" });
			const limits = limitsOf(svcOf(ctx).config);
			const read = await readWithinBudget({
				limits,
				max: limits.maxSessionTraces,
				next: (after: TraceRow | undefined, size) =>
					db
						.selectFrom("traces")
						.selectAll()
						.where("sessionId", "=", id)
						.where(afterRow("timestamp", after && [after.timestamp, after.id]))
						.orderBy("timestamp", "asc")
						.orderBy("id")
						.limit(size)
						.execute(),
				map: (row) => toTraceWithIo(dialect, row),
			});
			const users = await userIdsBySession(db, [id]);
			return {
				id,
				userIds: users.get(id) ?? [],
				...statsOf(stats),
				durationMs: durationOf(stats),
				traces: read.items,
				tracesTruncated: read.more,
				aliases: await aliasesIn(db, dialect, read.items),
			};
		},
	);

	const listUsers = readEndpoint(
		"/api/public/v2/users",
		{
			method: "GET",
			query: z
				.object({
					...scopeQuery,
					q: z.string().optional().describe("User id contains"),
				})
				.optional(),
			output: pagedSchema(userSummarySchema),
			metadata: { openapi: { summary: "List users (Barnacle extension)" } },
		},
		async (ctx) => {
			const { db, dialect } = svcOf(ctx);
			const { page, limit, offset } = pageOf(ctx.query);
			const scope = traceScope(ctx.query);
			const term = ctx.query?.q?.trim().toLowerCase();
			const where = (eb: TraceEb) =>
				eb.and([
					scope(eb),
					eb("userId", "is not", null),
					...(term ? [contains(eb, "userId", term)] : []),
				]);
			const rows = await db
				.selectFrom("traces")
				.where(where)
				.select((eb) => [
					"userId",
					...traceStats(eb),
					sql<number>`count(distinct ${eb.ref("sessionId")})`.as(
						"sessionCount",
					),
				])
				.groupBy("userId")
				.orderBy(lastSeen, "desc")
				.limit(limit)
				.offset(offset)
				.execute();
			const countRow = await db
				.selectFrom("traces")
				.where(where)
				.select(sql<number>`count(distinct ${sql.ref("userId")})`.as("count"))
				.executeTakeFirst();
			return {
				data: rows.map((r) => ({
					id: r.userId as string,
					sessionCount: num(r.sessionCount),
					...statsOf(r),
				})),
				meta: metaOf(page, limit, num(countRow?.count)),
				aliases: await aliasesOf(
					db,
					dialect,
					rows.map((r) => r.userId),
				),
			};
		},
	);

	return {
		listProjects,
		listObservations,
		metrics,
		listScores,
		listTraces,
		exportTraces,
		getTrace,
		listSessions,
		getSession,
		listUsers,
	};
}
