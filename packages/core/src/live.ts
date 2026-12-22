import { APIError } from "better-call";
import {
	type Expression,
	type ExpressionBuilder,
	type SqlBool,
	sql,
} from "kysely";
import { z } from "zod";
import { type Alias, aliasSchema, aliasesOf } from "./aliases.js";
import { traceSearch } from "./filter.js";
import {
	LIVE_GROUP_BY,
	LIVE_GROUP_FIELD,
	LIVE_NO_GROUP,
	type LiveGroupBy,
	rowKeyOf,
} from "./live-keys.js";
import { readQuery } from "./read-budget.js";
import { type Dialect, parseCost, readStringArray } from "./sql.js";
import {
	type DBTables,
	type Db,
	LEVELS,
	type LiveConfig,
	OBSERVATION_TYPES,
	type SvcCtx,
} from "./types.js";

type TraceEb = ExpressionBuilder<DBTables, "traces">;

type LiveSettings = Required<LiveConfig>;

const DEFAULTS: Omit<LiveSettings, "maxKeys"> = {
	intervalMs: 2000,
	windowMs: 15 * 60_000,
	maxRows: 20,
	idleMs: 60_000,
	transport: "sse",
	maxTraces: 500,
	maxObservationsPerTrace: 200,
	maxObservations: 20_000,
	maxRowSummaries: 100,
	rankSample: 2000,
	overlapMs: 5000,
	streamMs: 5 * 60_000,
	heartbeatMs: 15_000,
	countIntervalMs: 60_000,
	maxCountIntervalMs: 5 * 60_000,
	countCostFactor: 50,
	maxViewMs: 30 * 60_000,
	maxCachedReads: 256,
};

function liveSettings(
	config: LiveConfig | false | undefined,
): LiveSettings | null {
	if (config === false) return null;
	const settings = { ...DEFAULTS, ...config };
	return { ...settings, maxKeys: config?.maxKeys ?? settings.maxRows * 2 };
}

const liveObservationSchema = z.object({
	id: z.string(),
	traceId: z.string(),
	parentObservationId: z.string().nullable(),
	type: z.enum(OBSERVATION_TYPES),
	name: z.string(),
	startTime: z.string(),
	endTime: z.string().nullable(),
	completionStartTime: z.string().nullable(),
	level: z.enum(LEVELS),
	updatedAt: z.string(),
});

const liveTraceSchema = z.object({
	id: z.string(),
	name: z.string().nullable(),
	userId: z.string().nullable(),
	sessionId: z.string().nullable(),
	environment: z.string(),
	tags: z.array(z.string()),
	timestamp: z.string(),
	endTime: z.string().nullable(),
	latencyMs: z.number().nullable(),
	level: z.enum(LEVELS),
	observationCount: z.number(),
	totalTokens: z.number(),
	totalCost: z.number().nullable(),
	updatedAt: z.string(),
	/**
	 * The root span has arrived. A root span is exported when it ends, so the
	 * trace is over; until then, more spans can come.
	 */
	ended: z.boolean(),
	observations: z.array(liveObservationSchema),
});

const rowSummarySchema = z.object({
	key: z.string(),
	/** The latest `updatedAt` of the row's traces in this response's read. */
	lastSeen: z.string(),
	traces: z.number(),
	errors: z.number(),
});

export const liveSnapshotSchema = z.object({
	/** Send it back as `since` to get only what changed after this response. */
	cursor: z.string(),
	/** The server's clock, so the client can place "now" on its time axis. */
	serverTime: z.string(),
	/** True for a full snapshot of the window, false for a delta. */
	snapshot: z.boolean(),
	settings: z.object({
		intervalMs: z.number(),
		windowMs: z.number(),
		maxRows: z.number(),
		idleMs: z.number(),
		transport: z.enum(["sse", "poll"]),
	}),
	groupBy: z.enum(LIVE_GROUP_BY),
	/**
	 * The rows whose traces this response holds. A snapshot picks them; send
	 * them back as `keys`. Empty when the request had no `keys`: then
	 * `traces` holds every row.
	 */
	keys: z.array(z.string()),
	/**
	 * The traces of the `keys` rows. Only traces of `expand` rows carry
	 * observations: in a snapshot all of them (at most `maxObservationsPerTrace`), in a delta the
	 * ones that changed. Merge traces and observations by id.
	 */
	traces: z.array(liveTraceSchema),
	/** Other rows with new traces, newest first (errors first when asked), at most `maxRowSummaries`. */
	rows: z.array(rowSummarySchema),
	/**
	 * More traces or observations than one response holds; the newest traces
	 * came first. A delta that would be truncated comes back as a snapshot.
	 */
	truncated: z.boolean(),
	/** Rows with traces in the window that match the filter, on screen or not. */
	activeRows: z.number(),
	/** The aliases of the row keys and of the trace names, users and sessions in this response. */
	aliases: z.array(aliasSchema),
});

export type LiveObservation = z.infer<typeof liveObservationSchema>;
export type LiveTrace = z.infer<typeof liveTraceSchema>;
export type LiveSnapshot = z.infer<typeof liveSnapshotSchema>;
type LiveRowSummary = z.infer<typeof rowSummarySchema>;

export type LiveQuery = {
	since?: string;
	environment?: string | string[];
	q?: string;
	groupBy?: string;
	keys?: string | string[];
	expand?: string | string[];
	add?: string | string[];
	errorsFirst?: string;
	from?: string;
	to?: string;
};

type Filter = {
	environments: string[];
	q: string;
	groupBy: LiveGroupBy;
	errorsFirst: boolean;
};

type Rows = {
	keys: string[];
	/** Rows whose traces carry observations; `*` for all. */
	expand: string[] | "*";
	/** Rows new on screen: their traces from the whole window come in a delta too. */
	add: string[];
};

type TimeRange = { from: number; to: number };

type LiveRequest = Filter &
	Rows & {
		since: number | null;
		/** A time range in the past to read in place of the live window. */
		range: TimeRange | null;
		/** When the viewer's last snapshot was read; it limits the view to `maxViewMs`. */
		viewStart: number;
	};

/**
 * A cursor is `<read time>~<view start>`, both ISO 8601. The view start rides
 * along so the server can end a view without keeping state.
 */
export function parseCursor(
	text: string,
): { since: number; viewStart: number } | null {
	const [at = "", start] = text.split("~");
	const since = Date.parse(at);
	const viewStart = start ? Date.parse(start) : since;
	if (Number.isNaN(since) || Number.isNaN(viewStart)) return null;
	return { since, viewStart };
}

const cursorOf = (at: number, viewStart: number) =>
	`${new Date(at).toISOString()}~${new Date(viewStart).toISOString()}`;

const many = (value: string | string[] | undefined) =>
	[...new Set([value ?? []].flat().filter(Boolean))].sort();

function bad(message: string): never {
	throw new APIError("BAD_REQUEST", { message });
}

function rangeOf(
	query: LiveQuery | undefined,
	settings: LiveSettings,
): TimeRange | null {
	if (!query?.from && !query?.to) return null;
	if (query.since) bad("since cannot go with from and to");
	const from = Date.parse(query.from ?? "");
	const to = Date.parse(query.to ?? "");
	if (Number.isNaN(from) || Number.isNaN(to))
		bad("from and to must both be ISO 8601 dates");
	if (to <= from) bad("to must be after from");
	if (to - from > settings.windowMs)
		bad(`from and to must be at most windowMs (${settings.windowMs} ms) apart`);
	return { from, to };
}

export function parseLiveQuery(
	query: LiveQuery | undefined,
	settings: LiveSettings,
): LiveRequest {
	const groupBy = (query?.groupBy ?? "session") as LiveGroupBy;
	if (!LIVE_GROUP_BY.includes(groupBy))
		bad(`groupBy must be one of: ${LIVE_GROUP_BY.join(", ")}`);
	const cursor = query?.since ? parseCursor(query.since) : null;
	if (query?.since && !cursor)
		bad("since must be a cursor or an ISO 8601 date");
	const limit = settings.maxKeys;
	const add = many(query?.add);
	const keys = many([...many(query?.keys), ...add]);
	const expandRaw = many(query?.expand);
	const expand = expandRaw.includes("*") ? "*" : expandRaw;
	for (const [name, list] of [
		["keys", keys],
		["expand", expandRaw],
	] as const)
		if (list.length > limit) bad(`${name} holds at most ${limit} values`);
	return {
		range: rangeOf(query, settings),
		environments: many(query?.environment),
		q: query?.q?.trim() ?? "",
		groupBy,
		errorsFirst: query?.errorsFirst === "1" || query?.errorsFirst === "true",
		since: cursor?.since ?? null,
		viewStart: cursor?.viewStart ?? Date.now(),
		keys,
		expand,
		add,
	};
}

const filterKey = (f: Filter) =>
	JSON.stringify([f.environments, f.q, f.groupBy, f.errorsFirst]);

function filterOf(dialect: Dialect, f: Filter) {
	const search = traceSearch(dialect, f.q);
	return (eb: TraceEb): Expression<SqlBool>[] => [
		...(f.environments.length
			? [eb("traces.environment", "in", f.environments)]
			: []),
		...(search ? [search(eb)] : []),
	];
}

function inKeys(eb: TraceEb, groupBy: LiveGroupBy, keys: string[]) {
	const column = `traces.${LIVE_GROUP_FIELD[groupBy]}` as const;
	const values = keys.filter((k) => k !== LIVE_NO_GROUP);
	const parts: Expression<SqlBool>[] = [];
	if (values.length) parts.push(eb(column, "in", values));
	if (keys.includes(LIVE_NO_GROUP)) parts.push(eb(column, "is", null));
	return parts.length ? eb.or(parts) : sql<SqlBool>`1 = 0`;
}

const TRACE_COLUMNS = [
	"id",
	"name",
	"userId",
	"sessionId",
	"environment",
	"tags",
	"timestamp",
	"endTime",
	"latencyMs",
	"level",
	"observationCount",
	"totalTokens",
	"totalCost",
	"updatedAt",
] as const;

const OBSERVATION_COLUMNS = [
	"id",
	"traceId",
	"parentObservationId",
	"type",
	"name",
	"startTime",
	"endTime",
	"completionStartTime",
	"level",
	"updatedAt",
] as const;

const iso = (ms: number) => new Date(ms).toISOString();

/** Traces changed after a time: the `updatedAt` index reads them newest first. */
const changedAfter = (from: number): TraceBound => ({
	where: (eb) => eb("traces.updatedAt", ">", iso(from)),
	order: "updatedAt",
});

/**
 * Traces that run in part between `from` and `to`. The `timestamp` index reads
 * the traces that start in the range or up to `lookback` before it.
 */
const inRange = (from: number, to: number, lookback: number): TraceBound => ({
	where: (eb) =>
		eb.and([
			eb("traces.timestamp", ">=", iso(from - lookback)),
			eb("traces.timestamp", "<=", iso(to)),
			eb.or([
				eb("traces.endTime", ">=", iso(from)),
				eb("traces.endTime", "is", null),
			]),
		]),
	order: "timestamp",
});

type TraceBound = {
	where: (eb: TraceEb) => Expression<SqlBool>;
	order: "updatedAt" | "timestamp";
};

/** The traces in `bound`, newest first, at most `max`. */
async function readTraces(
	db: Db,
	dialect: Dialect,
	bound: TraceBound,
	where: ReturnType<typeof filterOf>,
	max: number,
) {
	const rows = await db
		.selectFrom("traces")
		.select(TRACE_COLUMNS)
		.select((eb) =>
			eb
				.exists(
					eb
						.selectFrom("observations")
						.select(sql`1`.as("one"))
						.whereRef("observations.traceId", "=", "traces.id")
						.where("observations.parentObservationId", "is", null),
				)
				.as("ended"),
		)
		.where((eb) => eb.and([bound.where(eb), ...where(eb)]))
		.orderBy(`traces.${bound.order}`, "desc")
		.limit(max + 1)
		.execute();
	return {
		truncated: rows.length > max,
		traces: rows.slice(0, max).map(
			(row): LiveTrace => ({
				id: row.id,
				name: row.name ?? null,
				userId: row.userId ?? null,
				sessionId: row.sessionId ?? null,
				environment: row.environment,
				tags: readStringArray(dialect, row.tags),
				timestamp: row.timestamp,
				endTime: row.endTime ?? null,
				latencyMs: row.latencyMs ?? null,
				level: row.level as LiveTrace["level"],
				observationCount: Number(row.observationCount),
				totalTokens: Number(row.totalTokens),
				totalCost: parseCost(row.totalCost),
				updatedAt: row.updatedAt,
				// Postgres gives a boolean, SQLite and MySQL give 1 or 0.
				ended: row.ended === true || Number(row.ended) === 1,
				observations: [],
			}),
		),
	};
}

/**
 * The observations of `traceIds`: all of them, or only those changed after
 * `changedAfter`. A trace over the cap keeps its newest observations.
 */
async function readObservations(
	db: Db,
	traceIds: string[],
	changedAfter: number | null,
	limits: Pick<LiveSettings, "maxObservations" | "maxObservationsPerTrace">,
): Promise<{
	byTrace: Map<string, LiveObservation[]>;
	truncated: boolean;
	capped: boolean;
}> {
	const byTrace = new Map<string, LiveObservation[]>();
	if (!traceIds.length) return { byTrace, truncated: false, capped: false };
	// The cap for each trace is in SQL, so one large trace cannot use up the global limit.
	const rows = await db
		.selectFrom((eb) => {
			let numbered = eb
				.selectFrom("observations")
				// The global limit drops the observations of the oldest traces first.
				.innerJoin("traces", "traces.id", "observations.traceId")
				.select(OBSERVATION_COLUMNS.map((c) => `observations.${c}` as const))
				.select("traces.updatedAt as traceUpdatedAt")
				.select(
					sql<number>`row_number() over (partition by ${sql.ref("observations.traceId")} order by ${sql.ref("observations.startTime")} desc)`.as(
						"n",
					),
				)
				.select(
					sql<number>`count(*) over (partition by ${sql.ref("observations.traceId")})`.as(
						"total",
					),
				)
				.where("observations.traceId", "in", traceIds);
			if (changedAfter !== null)
				numbered = numbered.where(
					"observations.updatedAt",
					">",
					iso(changedAfter),
				);
			return numbered.as("o");
		})
		.selectAll()
		.where("n", "<=", limits.maxObservationsPerTrace)
		.orderBy("traceUpdatedAt", "desc")
		.orderBy("traceId")
		.orderBy("startTime")
		.limit(limits.maxObservations + 1)
		.execute();
	let capped = false;
	for (const { n: _, total, traceUpdatedAt: __, ...row } of rows.slice(
		0,
		limits.maxObservations,
	)) {
		if (Number(total) > limits.maxObservationsPerTrace) capped = true;
		const list = byTrace.get(row.traceId) ?? [];
		list.push({
			...row,
			parentObservationId: row.parentObservationId ?? null,
			endTime: row.endTime ?? null,
			completionStartTime: row.completionStartTime ?? null,
			type: row.type as LiveObservation["type"],
			level: row.level as LiveObservation["level"],
		});
		byTrace.set(row.traceId, list);
	}
	return {
		byTrace,
		truncated: rows.length > limits.maxObservations,
		capped,
	};
}

const rowKeySql = (groupBy: LiveGroupBy) =>
	// A literal, not a parameter: Postgres matches a GROUP BY expression only when its text is the same.
	sql<string>`coalesce(${sql.ref(`traces.${LIVE_GROUP_FIELD[groupBy]}`)}, ${sql.lit(LIVE_NO_GROUP)})`;

/** Folds sampled traces into row summaries, lowest `rank` first (errors first when asked). */
function summarize(
	traces: { key: string; at: string; level: string }[],
	errorsFirst: boolean,
	rank: (at: number) => number,
): LiveRowSummary[] {
	const rows = new Map<string, LiveRowSummary & { rank: number }>();
	for (const t of traces) {
		const row = rows.get(t.key) ?? {
			key: t.key,
			lastSeen: t.at,
			traces: 0,
			errors: 0,
			rank: Number.POSITIVE_INFINITY,
		};
		row.traces++;
		if (t.level === "ERROR") row.errors++;
		if (t.at > row.lastSeen) row.lastSeen = t.at;
		row.rank = Math.min(row.rank, rank(Date.parse(t.at)));
		rows.set(t.key, row);
	}
	return [...rows.values()]
		.sort(
			(a, b) =>
				(errorsFirst ? Number(b.errors > 0) - Number(a.errors > 0) : 0) ||
				a.rank - b.rank,
		)
		.map(({ rank: _, ...row }) => row);
}

/**
 * The rows of the newest traces in the window. It reads at most `sample`
 * traces through the `updatedAt` index, never the whole window, so its
 * counts cover that sample.
 */
async function recentRows(
	db: Db,
	from: number,
	f: Filter,
	where: ReturnType<typeof filterOf>,
	sample: number,
): Promise<LiveRowSummary[]> {
	const newest = await db
		.selectFrom("traces")
		.select([rowKeySql(f.groupBy).as("key"), "updatedAt as at", "level"])
		.where((eb) =>
			eb.and([eb("traces.updatedAt", ">", iso(from)), ...where(eb)]),
		)
		.orderBy("traces.updatedAt", "desc")
		.limit(sample)
		.execute();
	return summarize(newest, f.errorsFirst, (at) => -at);
}

/**
 * The rows with traces nearest the middle of `from`..`to`, nearest first
 * (errors first when asked). Two reads through the `timestamp` index, back
 * and forward from the middle, take at most `sample` traces in all.
 * `lastSeen` is the start of a row's newest trace in the sample.
 */
async function rangeRows(
	db: Db,
	from: number,
	to: number,
	f: Filter,
	where: ReturnType<typeof filterOf>,
	sample: number,
): Promise<LiveRowSummary[]> {
	const middle = (from + to) / 2;
	const side = (lo: number, hi: number, order: "asc" | "desc") =>
		db
			.selectFrom("traces")
			.select([rowKeySql(f.groupBy).as("key"), "timestamp as at", "level"])
			.where((eb) =>
				eb.and([
					eb("traces.timestamp", order === "desc" ? ">=" : ">", iso(lo)),
					eb("traces.timestamp", "<=", iso(hi)),
					...where(eb),
				]),
			)
			.orderBy("traces.timestamp", order)
			.limit(Math.ceil(sample / 2))
			.execute();
	const [before, after] = await Promise.all([
		side(from, middle, "desc"),
		side(middle, to, "asc"),
	]);
	return summarize([...before, ...after], f.errorsFirst, (at) =>
		Math.abs(at - middle),
	);
}

/** Summaries of the rows other than `keys` with traces changed after `from`. */
async function otherRows(
	db: Db,
	from: number,
	f: Filter,
	where: ReturnType<typeof filterOf>,
	keys: string[],
	max: number,
): Promise<LiveRowSummary[]> {
	const key = rowKeySql(f.groupBy);
	const lastSeen = sql<string>`max(${sql.ref("traces.updatedAt")})`;
	const errors = sql<number>`sum(case when ${sql.ref("traces.level")} = 'ERROR' then 1 else 0 end)`;
	let query = db
		.selectFrom("traces")
		.select([
			key.as("key"),
			lastSeen.as("lastSeen"),
			errors.as("errors"),
			sql<number>`count(*)`.as("traces"),
		])
		.where((eb) =>
			eb.and([
				eb("traces.updatedAt", ">", iso(from)),
				eb(key, "not in", keys),
				...where(eb),
			]),
		)
		.groupBy(key);
	if (f.errorsFirst)
		query = query.orderBy(sql`case when ${errors} > 0 then 0 else 1 end`);
	const rows = await query.orderBy(lastSeen, "desc").limit(max).execute();
	return rows.map((r) => ({
		key: r.key,
		lastSeen: String(r.lastSeen),
		traces: Number(r.traces),
		errors: Number(r.errors),
	}));
}

type Body = {
	cursor: number;
	keys: string[];
	traces: LiveTrace[];
	rows: LiveRowSummary[];
	/** Traces or observations left out; a delta like this becomes a snapshot. */
	truncated: boolean;
	/** A trace kept only its newest `maxObservationsPerTrace` observations. */
	capped?: boolean;
	/** Set by a range read: the rows in its sample. */
	activeRows?: number;
	aliases: Alias[];
};
type Cached<T> = { at: number; from: number; value: Promise<T> };

/**
 * The live read state of one service in this process. A read serves every
 * identical request whose cursor it covers until `intervalMs` passes, so the
 * database gets at most one read per interval for each request shape. Its
 * queries go through the read budget, with the read API.
 */
class LiveHub {
	private reads = new Map<string, Cached<Body>>();
	private counts = new Map<string, Cached<number> & { ttl: number }>();
	private channels = new Map<string, Channel>();
	constructor(
		readonly svc: Pick<SvcCtx, "db" | "dialect" | "logger" | "config">,
		readonly settings: LiveSettings,
	) {}

	/** The lower `updatedAt` bound of a delta read for `since`, never older than the window. */
	fromOf(since: number, now = Date.now()) {
		return Math.max(
			now - this.settings.windowMs,
			Math.min(since, now) - this.settings.overlapMs,
		);
	}

	private query<T>(task: (db: Db) => Promise<T>): Promise<T> {
		return readQuery(this.svc, task);
	}

	private cached(
		key: string,
		from: number,
		load: () => Promise<Omit<Body, "aliases">>,
	): Promise<Body> {
		const now = Date.now();
		const hit = this.reads.get(key);
		if (hit && now - hit.at < this.settings.intervalMs && hit.from <= from)
			return hit.value;
		// The aliases go with the cached read, so they cost one query per read.
		const value = load().then(async (body) => ({
			...body,
			aliases: await this.query((db) =>
				aliasesOf(db, this.svc.dialect, [
					...body.keys,
					...body.rows.map((r) => r.key),
					...body.traces.flatMap((t) => [t.name, t.userId, t.sessionId]),
				]),
			),
		}));
		this.reads.set(key, { at: now, from, value });
		value.catch(() => {
			if (this.reads.get(key)?.value === value) this.reads.delete(key);
		});
		if (this.reads.size > this.settings.maxCachedReads)
			for (const [k, entry] of this.reads)
				if (now - entry.at > this.settings.intervalMs) this.reads.delete(k);
		return value;
	}

	/** Adds observations to the traces of open rows. */
	private async withObservations(
		f: Filter,
		traces: LiveTrace[],
		expand: Rows["expand"],
		changedAfter: number | null,
	): Promise<{ traces: LiveTrace[]; truncated: boolean; capped: boolean }> {
		const open = traces.filter(
			(t) => expand === "*" || expand.includes(rowKeyOf(f.groupBy, t)),
		);
		if (!open.length) return { traces, truncated: false, capped: false };
		const { byTrace, truncated, capped } = await this.query((db) =>
			readObservations(
				db,
				open.map((t) => t.id),
				changedAfter,
				this.settings,
			),
		);
		return {
			truncated,
			capped,
			traces: traces.map((t) =>
				byTrace.has(t.id) ? { ...t, observations: byTrace.get(t.id) ?? [] } : t,
			),
		};
	}

	/** The traces of rows `keys` in `bound`, by default the live window. */
	private windowTraces(
		f: Filter,
		keys: string[],
		expand: Rows["expand"],
		bound = changedAfter(Date.now() - this.settings.windowMs),
	) {
		const { dialect } = this.svc;
		const where = filterOf(dialect, f);
		return this.query((db) =>
			readTraces(
				db,
				dialect,
				bound,
				(eb) => [...where(eb), inKeys(eb, f.groupBy, keys)],
				this.settings.maxTraces,
			),
		).then(async (read) => {
			const full = await this.withObservations(f, read.traces, expand, null);
			return {
				truncated: read.truncated || full.truncated,
				capped: full.capped,
				traces: full.traces,
			};
		});
	}

	/** Shows the pinned rows, then the best `ranked` rows up to `maxRows`; the rest become summaries. */
	private async topRows(
		request: LiveRequest,
		ranked: LiveRowSummary[],
		bound?: TraceBound,
	) {
		const keys = [
			...new Set([...request.keys, ...ranked.map((r) => r.key)]),
		].slice(0, Math.max(this.settings.maxRows, request.keys.length));
		const picked = new Set(keys);
		return {
			keys,
			...(await this.windowTraces(request, keys, request.expand, bound)),
			rows: ranked
				.filter((r) => !picked.has(r.key))
				.slice(0, this.settings.maxRowSummaries),
		};
	}

	private snapshot(request: LiveRequest): Promise<Body> {
		const where = filterOf(this.svc.dialect, request);
		return this.cached(
			JSON.stringify(["s", filterKey(request), request.keys, request.expand]),
			Number.NEGATIVE_INFINITY,
			async () => {
				const cursor = Date.now();
				const ranked = await this.query((db) =>
					recentRows(
						db,
						cursor - this.settings.windowMs,
						request,
						where,
						this.settings.rankSample,
					),
				);
				return { cursor, ...(await this.topRows(request, ranked)) };
			},
		);
	}

	private delta(request: LiveRequest, from: number): Promise<Body> {
		const { dialect } = this.svc;
		const where = filterOf(dialect, request);
		const { keys, expand, add } = request;
		return this.cached(
			JSON.stringify(["d", filterKey(request), keys, expand, add]),
			from,
			async () => {
				const cursor = Date.now();
				const shown = (eb: TraceEb) =>
					keys.length
						? [...where(eb), inKeys(eb, request.groupBy, keys)]
						: where(eb);
				const [read, rows, added] = await Promise.all([
					this.query((db) =>
						readTraces(
							db,
							dialect,
							changedAfter(from),
							shown,
							this.settings.maxTraces,
						),
					),
					keys.length
						? this.query((db) =>
								otherRows(
									db,
									from,
									request,
									where,
									keys,
									this.settings.maxRowSummaries,
								),
							)
						: [],
					add.length ? this.windowTraces(request, add, expand) : undefined,
				]);
				const changed = await this.withObservations(
					request,
					read.traces,
					expand,
					from,
				);
				// A trace of an added row carries all its observations, so it wins.
				const byId = new Map(
					[...changed.traces, ...(added?.traces ?? [])].map((t) => [t.id, t]),
				);
				return {
					cursor,
					keys,
					traces: [...byId.values()],
					truncated: read.truncated || changed.truncated || !!added?.truncated,
					capped: changed.capped || !!added?.capped,
					rows,
				};
			},
		);
	}

	/**
	 * A snapshot of a time range in the past: the traces of the rows with the
	 * newest traces in it. A range is at most `windowMs` long, so a read costs
	 * about as much as a live snapshot.
	 */
	private range(request: LiveRequest, range: TimeRange): Promise<Body> {
		const where = filterOf(this.svc.dialect, request);
		const { from, to } = range;
		return this.cached(
			JSON.stringify([
				"r",
				filterKey(request),
				request.keys,
				request.expand,
				from,
				to,
			]),
			Number.NEGATIVE_INFINITY,
			async () => {
				const ranked = await this.query((db) =>
					rangeRows(db, from, to, request, where, this.settings.rankSample),
				);
				return {
					cursor: Date.now(),
					...(await this.topRows(
						request,
						ranked,
						inRange(from, to, this.settings.windowMs),
					)),
					activeRows: ranked.length,
				};
			},
		);
	}

	activeRows(f: Filter): Promise<number> {
		const key = filterKey(f);
		const hit = this.counts.get(key);
		const now = Date.now();
		if (hit && now - hit.at < hit.ttl) return hit.value;
		const where = filterOf(this.svc.dialect, f);
		const value = this.query(async (db) => {
			const row = await db
				.selectFrom("traces")
				.select(sql<number>`count(distinct ${rowKeySql(f.groupBy)})`.as("rows"))
				.where((eb) =>
					eb.and([
						eb("traces.updatedAt", ">", iso(now - this.settings.windowMs)),
						...where(eb),
					]),
				)
				.executeTakeFirst();
			return Number(row?.rows ?? 0);
		});
		const { countIntervalMs, maxCountIntervalMs, countCostFactor } =
			this.settings;
		const entry = { at: now, from: 0, value, ttl: countIntervalMs };
		this.counts.set(key, entry);
		if (this.counts.size > this.settings.maxCachedReads)
			for (const [k, old] of this.counts)
				if (now - old.at > old.ttl) this.counts.delete(k);
		value.then(
			() => {
				entry.ttl = Math.min(
					maxCountIntervalMs,
					Math.max(entry.ttl, (Date.now() - now) * countCostFactor),
				);
			},
			() => this.counts.delete(key),
		);
		return value;
	}

	/** A snapshot without `since`, else the changes after `since`. */
	async read(request: LiveRequest): Promise<LiveSnapshot> {
		let snapshot = request.since === null;
		if (!snapshot && this.viewEnded(request.viewStart))
			throw new APIError("GONE", {
				message: "The view reached maxViewMs; read a new snapshot",
			});
		const { range } = request;
		let [body, activeRows] = range
			? await this.range(request, range).then(
					(b) => [b, b.activeRows ?? 0] as const,
				)
			: await Promise.all([
					request.since === null
						? this.snapshot(request)
						: this.delta(request, this.fromOf(request.since)),
					this.activeRows(request),
				]);
		// The next delta would start after the traces a truncated delta left out.
		if (!snapshot && !range && body.truncated) {
			snapshot = true;
			body = await this.snapshot(request);
		}
		return {
			// A snapshot in place of a truncated delta keeps the view's start, so maxViewMs still applies.
			cursor: cursorOf(
				body.cursor,
				request.since === null ? Date.now() : request.viewStart,
			),
			serverTime: iso(Date.now()),
			snapshot,
			settings: {
				intervalMs: this.settings.intervalMs,
				windowMs: this.settings.windowMs,
				maxRows: this.settings.maxRows,
				idleMs: this.settings.idleMs,
				transport: this.settings.transport,
			},
			groupBy: request.groupBy,
			keys: body.keys,
			traces: body.traces,
			rows: body.rows,
			truncated: body.truncated || !!body.capped,
			activeRows,
			aliases: body.aliases,
		};
	}

	viewEnded(viewStart: number) {
		return Date.now() - viewStart > this.settings.maxViewMs;
	}

	/** An SSE stream: a snapshot (or a catch-up delta after `since`), then deltas. */
	stream(request: LiveRequest, signal: AbortSignal | undefined): Response {
		const key = filterKey(request);
		let channel: Channel | undefined;
		const encoder = new TextEncoder();
		let subscriber: Subscriber | undefined;
		let closed = false;
		const body = new ReadableStream<Uint8Array>({
			start: (controller) => {
				subscriber = {
					keys: request.keys,
					expand: request.expand,
					add: request.add,
					cursor: request.since ?? 0,
					viewStart: request.viewStart,
					sent: new Map(),
					lastSent: Date.now(),
					lastActive: -1,
					started: false,
					// A client that has not read the last event gets no new one, so the
					// stream never buffers more than one event. Its cursor stays, and the
					// next event holds everything it missed.
					ready: () => (controller.desiredSize ?? 1) > 0,
					write: (text) => {
						if (!closed) controller.enqueue(encoder.encode(text));
					},
					close: () => {
						if (closed) return;
						closed = true;
						channel?.leave(subscriber as Subscriber);
						try {
							controller.close();
						} catch {}
					},
					end: () => {
						subscriber?.write(
							`event: end\ndata: ${JSON.stringify({ reason: "maxViewMs" })}\n\n`,
						);
						subscriber?.close();
					},
				};
				subscriber.write(`retry: ${this.settings.intervalMs}\n\n`);
				const viewLeft =
					request.viewStart + this.settings.maxViewMs - Date.now();
				const endAt = setTimeout(
					() => {
						if (viewLeft <= this.settings.streamMs) subscriber?.end();
						else subscriber?.close();
					},
					Math.max(0, Math.min(this.settings.streamMs, viewLeft)),
				);
				(endAt as { unref?: () => void }).unref?.();
				signal?.addEventListener("abort", () => {
					clearTimeout(endAt);
					subscriber?.close();
				});
				if (request.since !== null && this.viewEnded(request.viewStart))
					subscriber.end();
				else {
					channel =
						this.channels.get(key) ??
						new Channel(this, request, () => this.channels.delete(key));
					this.channels.set(key, channel);
					channel.join(subscriber, request.since === null);
				}
			},
			cancel: () => subscriber?.close(),
		});
		return new Response(body, {
			headers: {
				"content-type": "text/event-stream",
				"cache-control": "no-cache, no-transform",
				connection: "keep-alive",
				"x-accel-buffering": "no",
			},
		});
	}
}

type Subscriber = Rows & {
	/** The cursor of the last event sent; 0 before the first. */
	cursor: number;
	viewStart: number;
	/** The `updatedAt` of each trace sent, so the stream sends each version once. */
	sent: Map<string, string>;
	lastSent: number;
	lastActive: number;
	/** Set when the first event is sent; ticks skip the subscriber until then. */
	started: boolean;
	ready: () => boolean;
	write: (text: string) => void;
	close: () => void;
	/** Tells the client that the view reached `maxViewMs`, then closes. */
	end: () => void;
};

/** The streams that share one filter, on one timer. */
class Channel {
	private subscribers = new Set<Subscriber>();
	private timer: ReturnType<typeof setInterval> | undefined;
	private busy = false;

	constructor(
		private hub: LiveHub,
		private filter: Filter,
		private onEmpty: () => void,
	) {}

	join(subscriber: Subscriber, snapshot: boolean) {
		this.subscribers.add(subscriber);
		void this.first(subscriber, snapshot);
		if (!this.timer) {
			this.timer = setInterval(
				() => void this.tick(),
				this.hub.settings.intervalMs,
			);
			(this.timer as { unref?: () => void }).unref?.();
		}
	}

	leave(subscriber: Subscriber) {
		this.subscribers.delete(subscriber);
		if (this.subscribers.size || !this.timer) return;
		clearInterval(this.timer);
		this.timer = undefined;
		this.onEmpty();
	}

	private read(subscriber: Subscriber, snapshot: boolean) {
		return this.hub.read({
			...this.filter,
			keys: subscriber.keys,
			expand: subscriber.expand,
			add: subscriber.add,
			range: null,
			since: snapshot ? null : subscriber.cursor,
			viewStart: subscriber.viewStart,
		});
	}

	private async first(subscriber: Subscriber, snapshot: boolean) {
		try {
			const event = await this.read(subscriber, snapshot);
			if (!this.subscribers.has(subscriber)) return;
			subscriber.keys = event.keys;
			subscriber.add = [];
			this.send(subscriber, event, true);
			subscriber.started = true;
		} catch (error) {
			this.fail(subscriber, error);
		}
	}

	private async tick() {
		if (this.busy) return;
		this.busy = true;
		// Streams with the same rows share one cached read.
		await Promise.allSettled(
			[...this.subscribers]
				.filter((s) => s.started && s.ready())
				.map(async (subscriber) => {
					try {
						const from = this.hub.fromOf(subscriber.cursor);
						const event = await this.read(subscriber, false);
						if (!this.subscribers.has(subscriber)) return;
						if (event.snapshot) {
							subscriber.sent.clear();
							subscriber.keys = event.keys;
							subscriber.add = [];
						}
						this.send(
							subscriber,
							event.snapshot
								? event
								: { ...event, traces: unsent(subscriber, event.traces, from) },
							event.snapshot,
						);
					} catch (error) {
						this.fail(subscriber, error);
					}
				}),
		);
		this.busy = false;
	}

	private send(subscriber: Subscriber, event: LiveSnapshot, force: boolean) {
		const now = Date.now();
		const cursor = parseCursor(event.cursor);
		subscriber.cursor = cursor?.since ?? subscriber.cursor;
		subscriber.viewStart = cursor?.viewStart ?? subscriber.viewStart;
		const changed =
			event.traces.length > 0 ||
			event.rows.length > 0 ||
			event.activeRows !== subscriber.lastActive;
		if (force || changed) {
			subscriber.write(
				`event: ${event.snapshot ? "snapshot" : "delta"}\nid: ${event.cursor}\ndata: ${JSON.stringify(event)}\n\n`,
			);
			subscriber.lastActive = event.activeRows;
			subscriber.lastSent = now;
		} else if (
			subscriber.ready() &&
			now - subscriber.lastSent >= this.hub.settings.heartbeatMs
		) {
			subscriber.write(": ping\n\n");
			subscriber.lastSent = now;
		}
	}

	private fail(subscriber: Subscriber, error: unknown) {
		if (error instanceof APIError && error.status === "GONE")
			return subscriber.end();
		const message =
			error instanceof APIError ? error.message : "Live read failed";
		if (!(error instanceof APIError))
			this.hub.svc.logger?.warn?.("live read failed", error);
		subscriber.write(`event: error\ndata: ${JSON.stringify({ message })}\n\n`);
		subscriber.close();
	}
}

/** Drops trace versions already sent, and observations older than the version sent. */
function unsent(
	subscriber: Subscriber,
	traces: LiveTrace[],
	from: number,
): LiveTrace[] {
	const out: LiveTrace[] = [];
	for (const trace of traces) {
		const before = subscriber.sent.get(trace.id);
		if (before === trace.updatedAt) continue;
		subscriber.sent.set(trace.id, trace.updatedAt);
		out.push(
			before
				? {
						...trace,
						observations: trace.observations.filter(
							(o) => o.updatedAt > before,
						),
					}
				: trace,
		);
	}
	const oldest = iso(from);
	for (const [id, updatedAt] of subscriber.sent)
		if (updatedAt < oldest) subscriber.sent.delete(id);
	return out;
}

const hubs = new WeakMap<Db, LiveHub>();

/** The live state of a service, or a 404 when `config.live` is `false`. */
export function liveHubOf(svc: SvcCtx): LiveHub {
	const existing = hubs.get(svc.db);
	if (existing) return existing;
	const settings = liveSettings(svc.config.live);
	if (!settings)
		throw new APIError("NOT_FOUND", { message: "The live timeline is off" });
	const hub = new LiveHub(svc, settings);
	hubs.set(svc.db, hub);
	return hub;
}
