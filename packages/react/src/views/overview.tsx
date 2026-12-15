import type { Condition } from "@barnacle/core/client";
import type { MetricsQuery, MetricsRow } from "@barnacle/core/client";
import { Figure, FigureStrip, RangeSelect } from "../components/controls.js";
import { DailyChart } from "../components/daily-chart.js";
import { Steps } from "../components/glyph.js";
import {
	type PortalClient,
	errorMessage,
	queryMetrics,
	useAsync,
	useClient,
} from "../lib/api.js";
import { formatCost, formatDuration, formatNumber } from "../lib/format.js";
import { cn } from "../lib/utils.js";
import { fieldQuery, useNav } from "../portal.js";
import { Board, SectionTitle } from "../ui/card.js";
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

/** Scales a column of the scoreboard to its largest value. */
function share(value: number | null, max: number) {
	return max && value ? value / max : 0;
}

function Metric({
	value,
	steps,
	tone,
	cells = 20,
	extra,
	valueTone,
}: {
	value: string;
	steps: number;
	tone: string;
	cells?: number;
	extra?: string;
	valueTone?: string;
}) {
	return (
		<div className="flex items-center gap-3.5">
			<Steps value={steps} cells={cells} tone={tone} className="h-4 flex-1" />
			<span className={cn("min-w-16 text-right text-base", valueTone)}>
				{value}
			</span>
			{extra !== undefined ? (
				<span className="min-w-10 text-right text-[13px] text-dim">
					{extra}
				</span>
			) : null}
		</div>
	);
}

export function OverviewView() {
	const { scope, setScope } = useNav();
	return (
		<div className="flex flex-col gap-4">
			<div className="flex">
				<RangeSelect
					value={scope.range}
					onChange={(range) => setScope({ range })}
				/>
			</div>
			<OverviewContent />
		</div>
	);
}

function OverviewContent() {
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
			<div className="flex flex-col gap-6">
				<Skeleton className="h-28" />
				<Skeleton className="h-80" />
				<Skeleton className="h-64" />
			</div>
		);
	}
	if (!data?.totals.traces) {
		return (
			<EmptyState title="No traces in this range">
				Send traces with a Langfuse SDK, or pick a longer time range.
			</EmptyState>
		);
	}
	const { totals } = data;
	const errorRate = (totals.errors / totals.traces) * 100;
	const rates = data.names.map((row) =>
		row.traces ? (row.errors / row.traces) * 100 : 0,
	);
	const max = {
		traces: Math.max(0, ...data.names.map((r) => r.traces)),
		rate: Math.max(0, ...rates),
		latency: Math.max(0, ...data.names.map((r) => r.avgLatencyMs ?? 0)),
		cost: Math.max(0, ...data.names.map((r) => r.totalCost)),
	};
	const models = [...data.models].sort((a, b) => b.totalCost - a.totalCost);
	return (
		<div className="flex flex-col gap-7">
			<FigureStrip>
				<Figure
					label="Traces"
					size="hero"
					tone="text-volume"
					value={formatNumber(totals.traces)}
					hint={`${formatNumber(totals.observations)} observations`}
				/>
				<Figure
					label="Errors"
					size="hero"
					tone="text-error"
					value={formatNumber(totals.errors)}
					hint={`${errorRate.toFixed(1)}% of traces`}
				/>
				<Figure
					label="Cost"
					tone="text-cost"
					value={formatCost(totals.totalCost)}
				/>
				<Figure
					label="Tokens"
					value={formatNumber(totals.totalTokens, true)}
					hint={`${formatNumber(totals.inputTokens, true)} in${totals.cachedTokens ? ` (${formatNumber(totals.cachedTokens, true)} cached)` : ""}, ${formatNumber(totals.outputTokens, true)} out`}
				/>
				<Figure
					label="Duration"
					values={[
						{ label: "p50", value: formatDuration(totals.latencyP50Ms) },
						{ label: "p95", value: formatDuration(totals.latencyP95Ms) },
					]}
				/>
				<Figure
					label="People"
					values={[
						{ label: "users", value: formatNumber(totals.users) },
						{ label: "sessions", value: formatNumber(totals.sessions) },
					]}
				/>
			</FigureStrip>
			<Board>
				<SectionTitle>Trace names</SectionTitle>
				<Table className="min-w-[920px] table-fixed">
					<colgroup>
						<col className="w-52" />
						<col className="w-[30%]" />
						<col />
						<col />
						<col />
					</colgroup>
					<TableHeader className="[&_tr]:border-b [&_tr]:border-line">
						<TableRow className="hover:bg-transparent">
							<TableHead>Name</TableHead>
							<TableHead>Traces</TableHead>
							<TableHead>Error rate and errors</TableHead>
							<TableHead>Avg duration</TableHead>
							<TableHead>Cost</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{data.names.map((row, i) => {
							const rate = rates[i] ?? 0;
							return (
								<TableRow
									key={row.name}
									className="cursor-pointer last:border-b-0 hover:bg-off"
									onClick={() =>
										go(["traces"], { q: fieldQuery("name", row.name) })
									}
								>
									<TableCell className="h-16 truncate text-lg font-medium">
										{row.name}
									</TableCell>
									<TableCell className="pr-10">
										<Metric
											value={formatNumber(row.traces)}
											steps={share(row.traces, max.traces)}
											tone="bg-volume"
											cells={24}
										/>
									</TableCell>
									<TableCell className="pr-10">
										<Metric
											value={`${rate.toFixed(1)}%`}
											steps={share(rate, max.rate)}
											tone="bg-error"
											extra={formatNumber(row.errors)}
											valueTone={
												rate > 0 && rate === max.rate ? "text-error" : undefined
											}
										/>
									</TableCell>
									<TableCell className="pr-10">
										<Metric
											value={formatDuration(row.avgLatencyMs)}
											steps={share(row.avgLatencyMs, max.latency)}
											tone="bg-ink-soft"
										/>
									</TableCell>
									<TableCell className="pr-0">
										<Metric
											value={formatCost(row.totalCost)}
											steps={share(row.totalCost, max.cost)}
											tone="bg-cost"
										/>
									</TableCell>
								</TableRow>
							);
						})}
					</TableBody>
				</Table>
			</Board>
			<div className="grid grid-cols-1 gap-x-14 gap-y-8 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
				<DailyChart days={data.daily} />
				<section className="flex flex-col gap-1.5">
					<SectionTitle>Models</SectionTitle>
					{models.length ? (
						<Table>
							<TableHeader>
								<TableRow className="hover:bg-transparent">
									<TableHead>Model</TableHead>
									<TableHead className="text-right">Generations</TableHead>
									<TableHead className="text-right">Tokens in</TableHead>
									<TableHead className="text-right">Tokens out</TableHead>
									<TableHead className="text-right">Cost</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{models.map((row) => (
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
										<TableCell className="text-right">
											{formatNumber(row.generations)}
										</TableCell>
										<TableCell className="text-right">
											{formatNumber(row.inputTokens, true)}
										</TableCell>
										<TableCell className="text-right">
											{row.outputTokens ? (
												formatNumber(row.outputTokens, true)
											) : (
												<span className="text-faint">none</span>
											)}
										</TableCell>
										<TableCell className="text-right text-cost">
											{formatCost(row.totalCost)}
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					) : (
						<p className="py-3 text-sm text-dim">
							No generations in this range.
						</p>
					)}
				</section>
			</div>
		</div>
	);
}
