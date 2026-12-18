import type {
	Condition,
	MetricsQuery,
	MetricsRow,
} from "@barnacle/core/client";
import { type PortalClient, queryMetrics } from "./api.js";

const n = (value: unknown) => Number(value ?? 0) || 0;
const nullable = (value: unknown) =>
	value === null || value === undefined ? null : Number(value);
const count = { measure: "count", aggregation: "count" } as const;
const sum = (measure: string) => ({ measure, aggregation: "sum" as const });
const ERRORS: Condition = {
	type: "stringOptions",
	column: "level",
	operator: "any of",
	value: ["ERROR"],
};

/**
 * Loads the overview with metrics queries. With no start time, the range
 * starts at the first trace. Returns null when there are no traces.
 */
export async function loadOverview(
	client: PortalClient,
	from: string | undefined,
	environment: string,
) {
	const scopeFilters: Condition[] = environment
		? [
				{
					type: "stringOptions",
					column: "environment",
					operator: "any of",
					value: [environment],
				},
			]
		: [];
	let fromTimestamp = from;
	if (!fromTimestamp) {
		const first = await client("/api/public/v2/traces", {
			query: {
				orderBy: "timestamp.asc",
				limit: "1",
				environment: environment || undefined,
			},
		});
		fromTimestamp = first.data[0]?.timestamp;
		if (!fromTimestamp) return null;
	}
	const range = { fromTimestamp, toTimestamp: new Date().toISOString() };
	const traces = (
		query: Omit<MetricsQuery, "view" | "fromTimestamp" | "toTimestamp">,
	) =>
		queryMetrics(client, {
			view: "traces",
			...range,
			...query,
			filters: [...scopeFilters, ...(query.filters ?? [])],
		});
	const [
		[totals],
		[errors],
		[cached],
		daily,
		dailyErrors,
		names,
		nameErrors,
		models,
	] = await Promise.all([
		traces({
			metrics: [
				count,
				sum("observationCount"),
				sum("inputTokens"),
				sum("outputTokens"),
				sum("totalTokens"),
				sum("totalCost"),
				{ measure: "uniqueUsers", aggregation: "count" },
				{ measure: "uniqueSessions", aggregation: "count" },
				{ measure: "latency", aggregation: "p50" },
				{ measure: "latency", aggregation: "p95" },
			],
		}),
		traces({ metrics: [count], filters: [ERRORS] }),
		queryMetrics(client, {
			view: "observations",
			...range,
			metrics: [sum("cacheReadTokens")],
			filters: scopeFilters,
		}),
		traces({
			metrics: [count, sum("totalCost")],
			timeDimension: { granularity: "day" },
			config: { row_limit: 1000 },
		}),
		traces({
			metrics: [count],
			filters: [ERRORS],
			timeDimension: { granularity: "day" },
			config: { row_limit: 1000 },
		}),
		traces({
			dimensions: [{ field: "name" }],
			metrics: [
				count,
				{ measure: "latency", aggregation: "avg" },
				sum("totalCost"),
			],
			config: { row_limit: 20 },
		}),
		traces({
			dimensions: [{ field: "name" }],
			metrics: [count],
			filters: [ERRORS],
			config: { row_limit: 1000 },
		}),
		queryMetrics(client, {
			view: "observations",
			...range,
			dimensions: [{ field: "providedModelName" }],
			metrics: [
				count,
				sum("inputTokens"),
				sum("outputTokens"),
				sum("totalCost"),
			],
			filters: [
				...scopeFilters,
				{
					type: "null",
					column: "providedModelName",
					operator: "is not null",
				},
			],
			config: { row_limit: 20 },
		}),
	]);
	const t = totals as MetricsRow;
	const day = (row: MetricsRow) => String(row.time_dimension).slice(0, 10);
	const errorsByDay = new Map(
		dailyErrors.map((row) => [day(row), n(row.count_count)]),
	);
	const errorsByName = new Map(
		nameErrors.map((row) => [row.name, n(row.count_count)]),
	);
	return {
		totals: {
			traces: n(t.count_count),
			observations: n(t.sum_observationCount),
			errors: n(errors?.count_count),
			users: n(t.count_uniqueUsers),
			sessions: n(t.count_uniqueSessions),
			inputTokens: n(t.sum_inputTokens),
			cachedTokens: n(cached?.sum_cacheReadTokens),
			outputTokens: n(t.sum_outputTokens),
			totalTokens: n(t.sum_totalTokens),
			totalCost: n(t.sum_totalCost),
			latencyP50Ms: nullable(t.p50_latency),
			latencyP95Ms: nullable(t.p95_latency),
		},
		daily: daily.map((row) => ({
			label: day(row),
			traces: n(row.count_count),
			errors: errorsByDay.get(day(row)) ?? 0,
			cost: n(row.sum_totalCost),
		})),
		names: names
			.filter((row) => row.name !== null)
			.map((row) => ({
				name: String(row.name),
				traces: n(row.count_count),
				errors: errorsByName.get(row.name) ?? 0,
				avgLatencyMs:
					row.avg_latency === null ? null : Math.round(n(row.avg_latency)),
				totalCost: n(row.sum_totalCost),
			})),
		models: models.map((row) => ({
			model: String(row.providedModelName),
			generations: n(row.count_count),
			inputTokens: n(row.sum_inputTokens),
			outputTokens: n(row.sum_outputTokens),
			totalCost: n(row.sum_totalCost),
		})),
	};
}

export type OverviewData = NonNullable<
	Awaited<ReturnType<typeof loadOverview>>
>;
