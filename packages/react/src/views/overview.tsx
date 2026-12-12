import type { Condition } from "@barnacle/core/client";
import type { MetricsQuery, MetricsRow } from "@barnacle/core/client";
import { BarChart } from "../components/bar-chart.js";
import { Stat } from "../components/controls.js";
import {
	type PortalClient,
	errorMessage,
	queryMetrics,
	useAsync,
	useClient,
} from "../lib/api.js";
import { formatCost, formatDuration, formatNumber } from "../lib/format.js";
import { fieldQuery, useNav } from "../portal.js";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card.js";
import { EmptyState, ErrorState, Skeleton } from "../ui/feedback.js";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "../ui/table.js";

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
async function loadOverview(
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
	const [[totals], [errors], daily, names, nameErrors, models] =
		await Promise.all([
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
			traces({
				metrics: [count, sum("totalCost")],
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
			outputTokens: n(t.sum_outputTokens),
			totalTokens: n(t.sum_totalTokens),
			totalCost: n(t.sum_totalCost),
			latencyP50Ms: nullable(t.p50_latency),
			latencyP95Ms: nullable(t.p95_latency),
		},
		daily: daily.map((row) => ({
			label: String(row.time_dimension).slice(0, 10),
			traces: n(row.count_count),
			totalCost: n(row.sum_totalCost),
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

export function OverviewView() {
	const client = useClient();
	const { scope, go } = useNav();
	const state = useAsync(
		() => loadOverview(client, scope.from, scope.env),
		JSON.stringify([scope.from, scope.env]),
	);

	if (state.error)
		return (
			<ErrorState message={errorMessage(state.error)} onRetry={state.reload} />
		);
	const data = state.data;
	if (data === undefined) {
		return (
			<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
				{Array.from({ length: 8 }, (_, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
					<Skeleton key={i} className="h-20" />
				))}
			</div>
		);
	}
	if (!data?.totals.traces) {
		return (
			<Card>
				<EmptyState title="No traces in this range">
					Send traces with a Langfuse SDK, or pick a longer time range.
				</EmptyState>
			</Card>
		);
	}
	const { totals } = data;
	const errorRate = totals.traces ? (totals.errors / totals.traces) * 100 : 0;
	return (
		<div className="flex flex-col gap-4">
			<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
				<Stat
					label="Traces"
					value={formatNumber(totals.traces, true)}
					hint={`${formatNumber(totals.observations, true)} observations`}
				/>
				<Stat
					label="Errors"
					value={formatNumber(totals.errors)}
					hint={`${errorRate.toFixed(1)}% of traces`}
				/>
				<Stat label="Total cost" value={formatCost(totals.totalCost)} />
				<Stat
					label="Tokens"
					value={formatNumber(totals.totalTokens, true)}
					hint={`${formatNumber(totals.inputTokens, true)} in · ${formatNumber(totals.outputTokens, true)} out`}
				/>
				<Stat label="Latency p50" value={formatDuration(totals.latencyP50Ms)} />
				<Stat label="Latency p95" value={formatDuration(totals.latencyP95Ms)} />
				<Stat label="Users" value={formatNumber(totals.users)} />
				<Stat label="Sessions" value={formatNumber(totals.sessions)} />
			</div>
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
				<Card>
					<CardContent>
						<BarChart
							title="Traces per day (UTC)"
							data={data.daily.map((d) => ({
								label: d.label,
								value: d.traces,
							}))}
							format={(v) => formatNumber(v, true)}
						/>
					</CardContent>
				</Card>
				<Card>
					<CardContent>
						<BarChart
							title="Cost per day (UTC)"
							data={data.daily.map((d) => ({
								label: d.label,
								value: d.totalCost,
							}))}
							format={formatCost}
						/>
					</CardContent>
				</Card>
			</div>
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
				<Card className="pb-1">
					<CardHeader>
						<CardTitle>Trace names</CardTitle>
					</CardHeader>
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>Name</TableHead>
								<TableHead className="text-right">Traces</TableHead>
								<TableHead className="text-right">Errors</TableHead>
								<TableHead className="text-right">Avg latency</TableHead>
								<TableHead className="text-right">Cost</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{data.names.map((row) => (
								<TableRow
									key={row.name}
									className="cursor-pointer"
									onClick={() =>
										go(["traces"], { q: fieldQuery("name", row.name) })
									}
								>
									<TableCell className="max-w-56 truncate font-medium">
										{row.name}
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{formatNumber(row.traces)}
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{formatNumber(row.errors)}
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{formatDuration(row.avgLatencyMs)}
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{formatCost(row.totalCost)}
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</Card>
				<Card className="pb-1">
					<CardHeader>
						<CardTitle>Models</CardTitle>
					</CardHeader>
					{data.models.length ? (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Model</TableHead>
									<TableHead className="text-right">Generations</TableHead>
									<TableHead className="text-right">Input tokens</TableHead>
									<TableHead className="text-right">Output tokens</TableHead>
									<TableHead className="text-right">Cost</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{data.models.map((row) => (
									<TableRow
										key={row.model}
										className="cursor-pointer"
										onClick={() =>
											go(["traces"], { q: fieldQuery("model", row.model) })
										}
									>
										<TableCell className="max-w-56 truncate font-medium">
											{row.model}
										</TableCell>
										<TableCell className="text-right tabular-nums">
											{formatNumber(row.generations)}
										</TableCell>
										<TableCell className="text-right tabular-nums">
											{formatNumber(row.inputTokens, true)}
										</TableCell>
										<TableCell className="text-right tabular-nums">
											{formatNumber(row.outputTokens, true)}
										</TableCell>
										<TableCell className="text-right tabular-nums">
											{formatCost(row.totalCost)}
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					) : (
						<div className="px-4 pb-3 text-sm text-muted-foreground">
							No generations in this range.
						</div>
					)}
				</Card>
			</div>
		</div>
	);
}
