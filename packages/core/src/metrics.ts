import { type RawBuilder, sql } from "kysely";
import { z } from "zod";
import { bad, compileConditions, conditionSchema } from "./conditions.js";
import { type Dialect, weekStart } from "./sql.js";
import type { Db } from "./types.js";
import { type Dimension, type Measure, VIEWS, type View } from "./views.js";

const SQL_AGGREGATIONS = ["sum", "avg", "count", "max", "min"] as const;
const PERCENTILES = { p50: 0.5, p75: 0.75, p90: 0.9, p95: 0.95, p99: 0.99 };
const AGGREGATIONS = [
	...SQL_AGGREGATIONS,
	"p50",
	"p75",
	"p90",
	"p95",
	"p99",
	"histogram",
] as const;
type Aggregation = (typeof AGGREGATIONS)[number];

const GRANULARITIES = ["minute", "hour", "day", "week", "month"] as const;
type Granularity = (typeof GRANULARITIES)[number];

const STEP_MS: Record<Exclude<Granularity, "month">, number> = {
	minute: 60_000,
	hour: 3_600_000,
	day: 86_400_000,
	week: 7 * 86_400_000,
};
const AUTO_MAX_BUCKETS = 100;
const MAX_BUCKETS = 10_000;
const DEFAULT_ROW_LIMIT = 100;
const DEFAULT_BINS = 10;

/** The JSON in the `query` parameter of `GET /api/public/v2/metrics`. */
export const metricsQuerySchema = z.object({
	view: z.string(),
	dimensions: z.array(z.object({ field: z.string() })).nullish(),
	metrics: z
		.array(z.object({ measure: z.string(), aggregation: z.enum(AGGREGATIONS) }))
		.min(1),
	filters: z.array(conditionSchema).nullish(),
	timeDimension: z
		.object({ granularity: z.enum(["auto", ...GRANULARITIES]) })
		.nullish(),
	fromTimestamp: z.string(),
	toTimestamp: z.string(),
	orderBy: z
		.array(z.object({ field: z.string(), direction: z.enum(["asc", "desc"]) }))
		.nullish(),
	config: z
		.object({
			bins: z.number().int().min(1).max(100).optional(),
			row_limit: z.number().int().min(1).max(1000).optional(),
		})
		.nullish(),
});

export type MetricsQuery = z.infer<typeof metricsQuerySchema>;
export type MetricsRow = Record<string, unknown>;

export function parseMetricsQuery(raw: string | undefined): MetricsQuery {
	if (!raw) bad("query is required");
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch {
		bad("query must be JSON");
	}
	const parsed = metricsQuerySchema.safeParse(value);
	if (!parsed.success) {
		const issue = parsed.error.issues[0];
		bad(`Invalid query at ${issue?.path.join(".")}: ${issue?.message}`);
	}
	return parsed.data;
}

function date(value: string, field: string): Date {
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) bad(`${field} must be an ISO 8601 date`);
	return d;
}

function autoGranularity(from: Date, to: Date): Granularity {
	const span = to.getTime() - from.getTime();
	for (const g of ["minute", "hour", "day", "week"] as const)
		if (span / STEP_MS[g] <= AUTO_MAX_BUCKETS) return g;
	return "month";
}

function bucketSql(
	dialect: Dialect,
	granularity: Granularity,
	column: RawBuilder<unknown>,
) {
	const prefix = (n: number) => sql`substr(${column}, 1, ${sql.lit(n)})`;
	switch (granularity) {
		case "minute":
			return prefix(16);
		case "hour":
			return prefix(13);
		case "day":
			return prefix(10);
		case "week":
			return weekStart(dialect, column);
		case "month":
			return prefix(7);
	}
}

/** The same bucket key as {@link bucketSql}, for a JS date. */
function bucketKey(granularity: Granularity, d: Date): string {
	const iso = d.toISOString();
	switch (granularity) {
		case "minute":
			return iso.slice(0, 16);
		case "hour":
			return iso.slice(0, 13);
		case "day":
			return iso.slice(0, 10);
		case "week": {
			const monday = new Date(
				Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
			);
			monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
			return monday.toISOString().slice(0, 10);
		}
		case "month":
			return iso.slice(0, 7);
	}
}

function keyToIso(key: string): string {
	const suffix: Record<number, string> = {
		16: ":00.000Z",
		13: ":00:00.000Z",
		10: "T00:00:00.000Z",
		7: "-01T00:00:00.000Z",
	};
	return `${key}${suffix[key.length] ?? ""}`;
}

const STEPS: Record<
	Granularity,
	{ pg: string; sqlite: string; mysql: string }
> = {
	minute: { pg: "1 minute", sqlite: "+1 minute", mysql: "interval 1 minute" },
	hour: { pg: "1 hour", sqlite: "+1 hour", mysql: "interval 1 hour" },
	day: { pg: "1 day", sqlite: "+1 day", mysql: "interval 1 day" },
	week: { pg: "7 days", sqlite: "+7 days", mysql: "interval 7 day" },
	month: { pg: "1 month", sqlite: "+1 month", mysql: "interval 1 month" },
};

/** Formats that give the same keys as {@link bucketSql}. */
const KEY_FORMATS: Record<
	Granularity,
	{ pg: string; sqlite: string; mysql: string }
> = {
	minute: {
		pg: 'YYYY-MM-DD"T"HH24:MI',
		sqlite: "%Y-%m-%dT%H:%M",
		mysql: "%Y-%m-%dT%H:%i",
	},
	hour: {
		pg: 'YYYY-MM-DD"T"HH24',
		sqlite: "%Y-%m-%dT%H",
		mysql: "%Y-%m-%dT%H",
	},
	day: { pg: "YYYY-MM-DD", sqlite: "%Y-%m-%d", mysql: "%Y-%m-%d" },
	week: { pg: "YYYY-MM-DD", sqlite: "%Y-%m-%d", mysql: "%Y-%m-%d" },
	month: { pg: "YYYY-MM", sqlite: "%Y-%m", mysql: "%Y-%m" },
};

/** CTEs that end in `buckets(k)`: every time bucket key from `from` to `to`. */
function bucketCtes(
	dialect: Dialect,
	granularity: Granularity,
	from: Date,
	to: Date,
) {
	const start = new Date(keyToIso(bucketKey(granularity, from)));
	const estimate =
		(to.getTime() - start.getTime()) /
		(granularity === "month" ? 28 * 86_400_000 : STEP_MS[granularity]);
	if (estimate > MAX_BUCKETS)
		bad("Too many time buckets. Use a larger granularity.");
	const plain = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
	const step = STEPS[granularity][dialect];
	const format = KEY_FORMATS[granularity][dialect];
	switch (dialect) {
		case "pg":
			return sql`buckets(k) as (select to_char(t, ${format}) from generate_series(cast(${plain(start)} as timestamp), cast(${plain(to)} as timestamp), cast(${step} as interval)) as t)`;
		case "sqlite":
			return sql`bt(t) as (select datetime(${plain(start)}) union all select datetime(t, ${step}) from bt where datetime(t, ${step}) <= datetime(${plain(to)})), buckets(k) as (select strftime(${format}, t) from bt)`;
		case "mysql":
			return sql`bt(t) as (select cast(${plain(start)} as datetime) union all select t + ${sql.raw(step)} from bt where t + ${sql.raw(step)} <= cast(${plain(to)} as datetime)), buckets(k) as (select date_format(t, ${format}) from bt)`;
	}
}

function fromClause(
	dialect: Dialect,
	view: View,
	unnest: Dimension | undefined,
) {
	const base =
		view.base === "observations"
			? sql`${sql.table("observations")} left join ${sql.table("traces")} on ${sql.ref("traces.id")} = ${sql.ref("observations.traceId")}`
			: sql`${sql.table("traces")}`;
	if (!unnest) return base;
	const source = unnest.expr;
	switch (dialect) {
		case "pg":
			return sql`${base} cross join lateral jsonb_array_elements_text(coalesce(${source}, '[]'::jsonb)) as tag(value)`;
		case "mysql":
			return sql`${base} cross join json_table(coalesce(${source}, json_array()), '$[*]' columns (value varchar(512) path '$')) as tag`;
		case "sqlite":
			return sql`${base} cross join json_each(coalesce(${source}, '[]')) as tag`;
	}
}

const TAG_VALUE = sql.raw("tag.value");

/** Floor of a non-negative number. */
function floorOf(dialect: Dialect, expr: RawBuilder<unknown>) {
	return dialect === "sqlite"
		? sql`cast(${expr} as integer)`
		: sql`floor(${expr})`;
}

function smaller(
	dialect: Dialect,
	a: RawBuilder<unknown>,
	b: RawBuilder<unknown>,
) {
	return dialect === "sqlite" ? sql`min(${a}, ${b})` : sql`least(${a}, ${b})`;
}

/** Equality that matches NULL with NULL, to join groups. */
function sameGroup(
	dialect: Dialect,
	a: RawBuilder<unknown>,
	b: RawBuilder<unknown>,
) {
	switch (dialect) {
		case "pg":
			return sql`${a} is not distinct from ${b}`;
		case "mysql":
			return sql`${a} <=> ${b}`;
		case "sqlite":
			return sql`${a} is ${b}`;
	}
}

function num(value: unknown): number | null {
	if (value === null || value === undefined) return null;
	const n = Number(value);
	return Number.isFinite(n) ? n : null;
}

const id = (name: string) => sql.raw(name);
const list = (items: RawBuilder<unknown>[]) => sql.join(items);

/**
 * Runs a Langfuse v2 metrics query. All aggregation runs in the database:
 * percentiles with `row_number()` windows, histograms with window `min` and
 * `max`, empty time buckets with a generated series. The process only formats
 * the result rows.
 */
function measureSql(measure: Measure | undefined, dialect: Dialect) {
	const expr = measure?.expr;
	return typeof expr === "function" ? expr(dialect) : expr;
}

export async function runMetricsQuery(
	db: Db,
	dialect: Dialect,
	query: MetricsQuery,
): Promise<MetricsRow[]> {
	const view = VIEWS[query.view];
	if (!view)
		bad(
			`Unknown view "${query.view}". Use one of: ${Object.keys(VIEWS).join(", ")}`,
		);
	const from = date(query.fromTimestamp, "fromTimestamp");
	const to = date(query.toTimestamp, "toTimestamp");

	const dimensions = (query.dimensions ?? []).map(({ field }) => {
		if (view.highCardinality.includes(field))
			bad(`"${field}" has too many values to group by`);
		const dimension = view.dimensions[field];
		if (!dimension) bad(`Unknown dimension "${field}" in view "${query.view}"`);
		return { field, ...dimension };
	});
	const unnested = dimensions.filter((d) => d.unnest);
	if (unnested.length > 1) bad("Only one array dimension can be used");

	const measureColumns = new Map<string, string>();
	const metrics = query.metrics.map(({ measure, aggregation }, i) => {
		const spec = view.measures[measure];
		if (!spec) bad(`Unknown measure "${measure}" in view "${query.view}"`);
		const isCount = measure === "count";
		if (
			(spec.distinct || isCount) &&
			aggregation !== "count" &&
			aggregation !== "sum"
		)
			bad(`"${measure}" supports only the count and sum aggregations`);
		if (!isCount && !measureColumns.has(measure))
			measureColumns.set(measure, `x${measureColumns.size}`);
		return {
			alias: `${aggregation}_${measure}`,
			name: `m${i}`,
			aggregation: aggregation as Aggregation,
			column: id(measureColumns.get(measure) ?? "one"),
			spec,
			isCount,
		};
	});

	const granularity = query.timeDimension
		? query.timeDimension.granularity === "auto"
			? autoGranularity(from, to)
			: query.timeDimension.granularity
		: null;

	const groupExprs = dimensions.map((d) => (d.unnest ? TAG_VALUE : d.expr));
	if (granularity)
		groupExprs.push(bucketSql(dialect, granularity, view.timeColumn));
	const groups = groupExprs.map((_, i) => `g${i}`);
	const groupCols = (table?: string) =>
		groups.map((g) => id(table ? `${table}.${g}` : g));
	const groupBy = groups.length ? sql` group by ${list(groupCols())}` : sql``;
	const partition = groups.length
		? sql`partition by ${list(groupCols())}`
		: sql``;

	const where = sql`${compileConditions(dialect, view.columns, query.filters ?? [])} and ${view.timeColumn} >= ${from.toISOString()} and ${view.timeColumn} <= ${to.toISOString()}`;
	const src = sql`src as (select ${list([
		sql`1 as one`,
		...groupExprs.map((e, i) => sql`${e} as ${id(`g${i}`)}`),
		...[...measureColumns].map(
			([measure, column]) =>
				sql`${measureSql(view.measures[measure], dialect)} as ${id(column)}`,
		),
	])} from ${fromClause(dialect, view, unnested[0])} where ${where})`;

	const isSql = (m: (typeof metrics)[number]) =>
		(SQL_AGGREGATIONS as readonly string[]).includes(m.aggregation);
	const sqlMetrics = metrics.filter(isSql);
	const percentileMetrics = metrics.filter((m) => m.aggregation in PERCENTILES);
	const histogramMetrics = metrics.filter((m) => m.aggregation === "histogram");

	const agg = sql`agg as (select ${list([
		...groupCols(),
		sql`count(*) as n`,
		...sqlMetrics.map((m) => {
			const expr = m.isCount
				? sql`count(*)`
				: m.spec.distinct
					? sql`count(distinct ${m.column})`
					: sql`${sql.raw(m.aggregation)}(${m.column})`;
			return sql`${expr} as ${id(m.name)}`;
		}),
	])} from src${groupBy})`;

	const percentileCtes = percentileMetrics.map((m) => {
		const p = sql.lit(PERCENTILES[m.aggregation as keyof typeof PERCENTILES]);
		const position = sql`(cnt - 1) * ${p}`;
		return sql`${id(`r_${m.name}`)} as (select ${list([
			...groupCols(),
			sql`${m.column} as v`,
			sql`row_number() over (${partition} order by ${m.column}) as rn`,
			sql`count(*) over (${partition}) as cnt`,
		])} from src where ${m.column} is not null), ${id(`q_${m.name}`)} as (select ${list(
			[
				...groupCols(),
				sql`v`,
				sql`rn`,
				sql`${floorOf(dialect, position)} as lo`,
				sql`${position} - ${floorOf(dialect, position)} as fr`,
			],
		)} from ${id(`r_${m.name}`)}), ${id(`p_${m.name}`)} as (select ${list([
			...groupCols(),
			sql`max(case when rn = lo + 1 then v end) as a`,
			sql`max(case when rn = lo + 2 then v end) as b`,
			sql`max(fr) as f`,
		])} from ${id(`q_${m.name}`)}${groupBy})`;
	});

	const fill = granularity !== null && dimensions.length === 0;
	const base = fill ? "buckets" : "agg";
	const baseGroups = fill ? [id("buckets.k")] : groupCols("agg");
	const joinOn = (table: string) =>
		groups.length
			? sql.join(
					groups.map((g, i) =>
						sameGroup(
							dialect,
							id(`${table}.${g}`),
							baseGroups[i] as RawBuilder<unknown>,
						),
					),
					sql` and `,
				)
			: sql`1 = 1`;

	const columns = [
		...baseGroups.map((g, i) => sql`${g} as ${id(`g${i}`)}`),
		sql`agg.n as n`,
		...sqlMetrics.map((m) => {
			const value = id(`agg.${m.name}`);
			return m.aggregation === "count" || m.aggregation === "sum"
				? sql`coalesce(${value}, 0) as ${id(m.name)}`
				: sql`${value} as ${id(m.name)}`;
		}),
		...percentileMetrics.map((m) => {
			const t = (c: string) => id(`p_${m.name}.${c}`);
			return sql`${t("a")} + (coalesce(${t("b")}, ${t("a")}) - ${t("a")}) * ${t("f")} as ${id(m.name)}`;
		}),
	];
	const joins = [
		...(fill ? [sql` left join agg on ${joinOn("agg")}`] : []),
		...percentileMetrics.map(
			(m) => sql` left join ${id(`p_${m.name}`)} on ${joinOn(`p_${m.name}`)}`,
		),
	];

	const outputs = new Map<string, string>([
		...dimensions.map((d, i): [string, string] => [d.field, `g${i}`]),
		...metrics
			.filter((m) => m.aggregation !== "histogram")
			.map((m): [string, string] => [m.alias, m.name]),
	]);
	if (granularity) outputs.set("time_dimension", `g${dimensions.length}`);
	const firstOrderable = metrics.find((m) => m.aggregation !== "histogram");
	const orderBy =
		query.orderBy ??
		(granularity
			? [{ field: "time_dimension", direction: "asc" as const }]
			: firstOrderable
				? [{ field: firstOrderable.alias, direction: "desc" as const }]
				: []);
	const order = orderBy.map(({ field, direction }) => {
		const column = outputs.get(field);
		if (!column) bad(`Cannot order by "${field}"`);
		return sql`(${id(column)} is null), ${id(column)} ${sql.raw(direction)}`;
	});
	// Group columns break ties, so every dialect returns the same order.
	order.push(...groups.map((g) => sql`(${id(g)} is null), ${id(g)}`));
	const rowLimit = query.config?.row_limit ?? DEFAULT_ROW_LIMIT;
	const hint =
		dialect === "mysql"
			? sql.raw(`/*+ SET_VAR(cte_max_recursion_depth = ${MAX_BUCKETS + 1}) */ `)
			: sql``;

	const ctes = [
		src,
		agg,
		...percentileCtes,
		...(fill && granularity
			? [bucketCtes(dialect, granularity, from, to)]
			: []),
	];
	const result = await sql<
		Record<string, unknown>
	>`with recursive ${list(ctes)} select ${hint}* from (select ${list(columns)} from ${id(base)}${sql.join(joins, sql``)}) as res${order.length ? sql` order by ${list(order)}` : sql``} limit ${sql.lit(rowLimit)}`.execute(
		db,
	);

	const keyOf = (row: Record<string, unknown>) =>
		JSON.stringify(groups.map((g) => row[g] ?? null));
	const histograms = new Map<string, Map<string, [number, number, number][]>>();
	const bins = query.config?.bins ?? DEFAULT_BINS;
	for (const m of histogramMetrics) {
		const byGroup = new Map<string, [number, number, number][]>();
		histograms.set(m.name, byGroup);
		const { rows } = await sql<
			Record<string, unknown>
		>`with ${src}, h as (select ${list([
			...groupCols(),
			sql`${m.column} as v`,
			sql`min(${m.column}) over (${partition}) as lo`,
			sql`(max(${m.column}) over (${partition}) - min(${m.column}) over (${partition})) * 1.0 / ${sql.lit(bins)} as w`,
		])} from src where ${m.column} is not null) select ${list([
			...groupCols(),
			sql`lo`,
			sql`w`,
			sql`bin`,
			sql`count(*) as height`,
		])} from (select ${list([
			...groupCols(),
			sql`lo`,
			sql`w`,
			sql`case when w = 0 then 0 else ${smaller(dialect, sql.lit(bins - 1), floorOf(dialect, sql`(v - lo) / w`))} end as bin`,
		])} from h) as binned group by ${list([...groupCols(), sql`lo`, sql`w`, sql`bin`])}`.execute(
			db,
		);
		for (const row of rows) {
			const key = keyOf(row);
			const lo = num(row.lo) ?? 0;
			const w = num(row.w) ?? 0;
			const tuples =
				byGroup.get(key) ??
				Array.from(
					{ length: w === 0 ? 1 : bins },
					(_, i): [number, number, number] => [lo + i * w, lo + (i + 1) * w, 0],
				);
			const tuple = tuples[num(row.bin) ?? 0];
			if (tuple) tuple[2] = num(row.height) ?? 0;
			byGroup.set(key, tuples);
		}
	}

	return result.rows.map((row) => {
		const out: MetricsRow = {};
		dimensions.forEach((d, i) => {
			const v = row[`g${i}`] ?? null;
			out[d.field] = d.boolean && v !== null ? Number(v) === 1 : v;
		});
		if (granularity)
			out.time_dimension = keyToIso(String(row[`g${dimensions.length}`]));
		for (const m of metrics)
			out[m.alias] =
				m.aggregation === "histogram"
					? (histograms.get(m.name)?.get(keyOf(row)) ?? [])
					: num(row[m.name]);
		return out;
	});
}
