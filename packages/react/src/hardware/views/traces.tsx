import { TRACE_SEARCH_FIELDS } from "@barnacle/core/client";
import { useState } from "react";
import { AliasProvider, AliasText } from "../../components/alias.js";
import { errorMessage, useAsync, useClient } from "../../lib/api.js";
import {
	formatCost,
	formatDateTime,
	formatDuration,
	formatNumber,
	formatRelative,
	shortId,
} from "../../lib/format.js";
import {
	type PortalProps,
	fieldQuery,
	useNav,
} from "../../lib/portal-state.js";
import { cn } from "../../lib/utils.js";
import { KeyIcon } from "../icons.js";
import { Led, LedLadder } from "../led.js";
import { Module } from "../module.js";
import {
	Counter,
	KeyGroup,
	RangeKnob,
	Screen,
	SearchDisplay,
	SignalState,
	TagChips,
	Transport,
	readablePreview,
	rowAction,
} from "../parts.js";
import { ScoreReadings, loadScores, traceIdOf } from "../scores.js";

const PAGE_SIZE = 50;
const SEARCH_FIELDS = Object.entries(TRACE_SEARCH_FIELDS).map(
	([field, spec]) => ({ field, help: spec.help }),
);
type Sort = "timestamp" | "latency" | "cost" | "tokens";
const LEVELS = ["", "WARNING", "ERROR"] as const;
type LevelFilter = (typeof LEVELS)[number];
const ORDER_FIELDS: Record<Sort, string> = {
	timestamp: "timestamp",
	latency: "latency",
	cost: "totalCost",
	tokens: "totalTokens",
};

function SortHead({
	label,
	column,
	sort,
	order,
	onSort,
	className,
}: {
	label: string;
	column: Sort;
	sort: Sort;
	order: "asc" | "desc";
	onSort: (column: Sort) => void;
	className?: string;
}) {
	const active = sort === column;
	return (
		<th
			className={cn("hw-th px-3 py-1.5", className)}
			aria-sort={
				active ? (order === "asc" ? "ascending" : "descending") : undefined
			}
		>
			<button
				type="button"
				className="inline-flex items-center gap-1.5"
				onClick={() => onSort(column)}
			>
				<Led on={active} color="blue" size={5} />
				{label}
				{active ? (
					<KeyIcon name={order === "asc" ? "asc" : "desc"} size={8} />
				) : null}
			</button>
		</th>
	);
}

const EXPORT_PATH = "/api/public/export/traces";

/**
 * Downloads the traces of the current filters. A link streams the file to
 * disk; a link cannot send headers, so with `requestInit.headers` the file
 * comes through fetch and stays in memory until the browser saves it.
 */
function ExportKey({
	connection: { baseUrl, requestInit },
	filters,
}: {
	connection: PortalProps;
	filters: Record<string, string | undefined>;
}) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const search = new URLSearchParams(
		Object.entries(filters).filter((e): e is [string, string] => !!e[1]),
	);
	const url = `${baseUrl.replace(/\/$/, "")}${EXPORT_PATH}?${search}`;
	const headers = requestInit?.headers as Record<string, string> | undefined;

	const download = async () => {
		setBusy(true);
		setError(null);
		try {
			const res = await fetch(url, {
				credentials: requestInit?.credentials ?? "include",
				headers,
			});
			if (!res.ok) throw new Error(`Export failed (${res.status})`);
			const href = URL.createObjectURL(await res.blob());
			const link = document.createElement("a");
			link.href = href;
			link.download = "traces.json";
			link.click();
			URL.revokeObjectURL(href);
		} catch (cause) {
			setError(errorMessage(cause));
		} finally {
			setBusy(false);
		}
	};

	const label = error ?? "Export traces as JSON";
	const icon = (
		<>
			<KeyIcon name="download" size={8} />
			{error ? (
				<span role="alert" className="sr-only">
					{error}
				</span>
			) : null}
		</>
	);
	return headers && Object.keys(headers).length ? (
		<button
			type="button"
			aria-label={label}
			title={label}
			disabled={busy}
			onClick={download}
			className={cn("hw-button hw-silk", error && "text-error")}
		>
			{icon}
		</button>
	) : (
		<a
			className="hw-button hw-silk"
			href={url}
			download="traces.json"
			aria-label={label}
			title={label}
		>
			{icon}
		</a>
	);
}

export function HwTracesView({ connection }: { connection: PortalProps }) {
	const client = useClient();
	const { route, scope, go } = useNav();
	const q = route.params.get("q") ?? "";
	const offset = Number(route.params.get("offset") ?? 0) || 0;
	const sort = (route.params.get("sort") as Sort | null) ?? "timestamp";
	const order = route.params.get("order") === "asc" ? "asc" : "desc";
	const levelParam = route.params.get("level");
	const level: LevelFilter = LEVELS.find((l) => l && l === levelParam) ?? "";
	const levelTerm = level ? `level:${level}` : "";
	const query = {
		q: (q && levelTerm ? `(${q}) ${levelTerm}` : q || levelTerm) || undefined,
		fromTimestamp: scope.from,
		environment: scope.env || undefined,
		orderBy: `${ORDER_FIELDS[sort]}.${order}`,
		limit: String(PAGE_SIZE),
		page: String(Math.floor(offset / PAGE_SIZE) + 1),
	} as const;
	const state = useAsync(
		() => client("/api/public/v2/traces", { query }),
		JSON.stringify(query),
	);
	const params = {
		q: q || null,
		level: level || null,
		sort: sort === "timestamp" ? null : sort,
		order: order === "desc" ? null : order,
	};
	const setQuery = (next: string) =>
		go(["traces"], { ...params, q: next || null });
	const addFilter = (term: string) => setQuery(q ? `${q} ${term}` : term);
	const onSort = (column: Sort) =>
		go(["traces"], {
			...params,
			sort: column === "timestamp" ? null : column,
			order: sort === column && order === "desc" ? "asc" : null,
		});
	const rows = state.data?.data ?? [];
	const traceIds = rows.map((trace) => trace.id);
	const scores =
		useAsync(() => loadScores(client, { traceIds }), traceIds.join(",")).data ??
		[];
	const max = {
		latency: Math.max(0, ...rows.map((t) => t.latencyMs ?? 0)),
		cost: Math.max(0, ...rows.map((t) => t.totalCost ?? 0)),
	};

	return (
		<AliasProvider aliases={state.data?.aliases}>
			<div className="flex flex-col gap-2">
				<Module ears bodyClassName="pt-3.5">
					<div className="flex flex-wrap items-center gap-x-8 gap-y-4">
						<SearchDisplay
							value={q}
							onSubmit={setQuery}
							placeholder="name:chat latency:>2000"
							fields={SEARCH_FIELDS}
						/>
						<KeyGroup
							label="Level"
							value={level}
							onChange={(next) =>
								go(["traces"], { ...params, level: next || null })
							}
							options={[
								{ value: "", label: "All", led: "green" },
								{ value: "WARNING", label: "Warn", led: "amber" },
								{ value: "ERROR", label: "Error", led: "red" },
							]}
						/>
						<RangeKnob />
						<div className="flex items-center gap-2">
							<Led on={state.loading} blink color="amber" label="Busy" />
							<span className="hw-silk hw-silk-dim">Busy</span>
						</div>
					</div>
				</Module>

				<Module
					title="Traces"
					meta={
						state.data ? (
							<Counter
								value={state.data.meta.totalItems}
								caption="Found"
								action={
									<ExportKey
										connection={connection}
										filters={{
											q: query.q,
											fromTimestamp: query.fromTimestamp,
											environment: query.environment,
										}}
									/>
								}
							/>
						) : null
					}
				>
					{state.error ? (
						<SignalState state="error" title="No signal" onRetry={state.reload}>
							{errorMessage(state.error)}
						</SignalState>
					) : (
						<Screen bodyClassName="overflow-x-auto">
							<table
								className={cn(
									"w-full text-sm sm:min-w-[1080px] sm:table-fixed",
									state.loading && "opacity-60",
								)}
							>
								<colgroup>
									<col className="w-9" />
									<col />
									<col className="sm:w-52" />
									<col className="sm:w-32" />
									<col className="sm:w-44" />
									<col className="sm:w-20" />
									<col className="sm:w-44" />
								</colgroup>
								<thead>
									<tr className="hw-glass-line border-b">
										<th className="hw-th py-2.5 pl-3">
											<span className="sr-only">Level</span>
										</th>
										<th className="hw-th px-3 py-1.5">Trace</th>
										<th className="hw-th px-3 py-1.5 max-sm:hidden">
											User · session
										</th>
										<SortHead
											label="Time"
											column="timestamp"
											sort={sort}
											order={order}
											onSort={onSort}
										/>
										<SortHead
											label="Duration"
											column="latency"
											sort={sort}
											order={order}
											onSort={onSort}
											className="max-sm:hidden"
										/>
										<SortHead
											label="Tokens"
											column="tokens"
											sort={sort}
											order={order}
											onSort={onSort}
											className="text-right max-sm:hidden"
										/>
										<SortHead
											label="Cost"
											column="cost"
											sort={sort}
											order={order}
											onSort={onSort}
											className="max-sm:hidden"
										/>
									</tr>
								</thead>
								<tbody>
									{rows.map((trace) => (
										<tr
											key={trace.id}
											className="hw-row hw-glass-line border-b last:border-b-0"
											{...rowAction(() => go(["traces", trace.id]))}
										>
											<td className="py-2 pl-3 align-top">
												<span className="mt-1 block">
													<Led
														on={
															trace.level === "ERROR" ||
															trace.level === "WARNING"
														}
														color={trace.level === "ERROR" ? "red" : "amber"}
														size={7}
														label={
															trace.level === "ERROR"
																? "Error"
																: trace.level === "WARNING"
																	? "Warning"
																	: undefined
														}
													/>
												</span>
											</td>
											<td className="overflow-hidden px-3 py-1.5 max-sm:w-full max-sm:max-w-0">
												<div className="flex min-w-0 items-center gap-2">
													<span
														className="hw-glow-text shrink-0 truncate font-medium"
														title={trace.id}
													>
														{trace.name ? (
															<AliasText text={trace.name} />
														) : (
															shortId(trace.id)
														)}
													</span>
													<TagChips
														tags={trace.tags}
														onSelect={(tag) =>
															addFilter(fieldQuery("tag", tag))
														}
														className="shrink-0 flex-nowrap max-sm:hidden"
													/>
													<ScoreReadings
														scores={scores.filter(
															(score) => traceIdOf(score) === trace.id,
														)}
														className="h-6 min-w-0 items-center overflow-hidden max-sm:hidden *:h-6"
													/>
												</div>
												<div
													className="hw-glass-dim mt-0.5 flex min-w-0 gap-2 text-xs"
													title={[trace.inputPreview, trace.outputPreview]
														.filter(Boolean)
														.join("\n→ ")}
												>
													<span className="min-w-0 flex-1 truncate">
														{trace.inputPreview ? (
															<AliasText
																text={readablePreview(trace.inputPreview)}
															/>
														) : (
															"–"
														)}
													</span>
													<span aria-hidden="true">→</span>
													<span className="min-w-0 flex-1 truncate">
														{trace.outputPreview ? (
															<AliasText
																text={readablePreview(trace.outputPreview)}
															/>
														) : (
															"–"
														)}
													</span>
												</div>
											</td>
											<td className="overflow-hidden px-3 py-1.5 max-sm:hidden">
												{trace.userId ? (
													<button
														type="button"
														className="block max-w-full truncate text-left"
														onClick={(e) => {
															e.stopPropagation();
															addFilter(
																fieldQuery("user", trace.userId as string),
															);
														}}
													>
														<AliasText text={trace.userId} />
													</button>
												) : (
													<span className="hw-glass-dim">–</span>
												)}
												{trace.sessionId ? (
													<button
														type="button"
														className="hw-glass-dim mt-0.5 block max-w-full truncate text-left font-mono text-xs"
														onClick={(e) => {
															e.stopPropagation();
															go(["sessions", trace.sessionId as string]);
														}}
													>
														<AliasText text={trace.sessionId} />
													</button>
												) : null}
											</td>
											<td
												className="hw-glass-dim px-3 py-1.5 whitespace-nowrap"
												title={formatDateTime(trace.timestamp)}
											>
												{formatRelative(trace.timestamp)}
											</td>
											<MeterCell
												value={formatDuration(trace.latencyMs)}
												level={share(trace.latencyMs, max.latency)}
												color="amber"
												className="max-sm:hidden"
											/>
											<td
												className={cn(
													"px-3 py-1.5 text-right max-sm:hidden",
													!trace.totalTokens && "hw-glass-dim",
												)}
											>
												{formatNumber(trace.totalTokens, true)}
											</td>
											<MeterCell
												value={formatCost(trace.totalCost)}
												level={share(trace.totalCost, max.cost)}
												color="blue"
												tone={trace.totalCost ? "hw-cost" : "hw-glass-dim"}
												className="max-sm:hidden"
											/>
										</tr>
									))}
								</tbody>
							</table>
							{state.data && !rows.length ? (
								<SignalState state="empty" title="No match">
									Change the search, or turn the range knob to a longer time
									range.
								</SignalState>
							) : null}
						</Screen>
					)}
					{state.data ? (
						<div className="mt-4">
							<Transport
								total={state.data.meta.totalItems}
								limit={PAGE_SIZE}
								offset={offset}
								onChange={(next) =>
									go(["traces"], {
										...params,
										offset: next ? String(next) : null,
									})
								}
							/>
						</div>
					) : null}
				</Module>
			</div>
		</AliasProvider>
	);
}

const share = (value: number | null, of: number) =>
	of && value ? value / of : 0;

/** A short LED meter, scaled to the largest value on the page, and its value. */
function MeterCell({
	value,
	level,
	color,
	tone,
	className,
}: {
	value: string;
	level: number;
	color: "amber" | "blue";
	tone?: string;
	className?: string;
}) {
	return (
		<td className={cn("px-3 py-1.5", className)}>
			<div className="flex items-center gap-2.5">
				<LedLadder
					value={level}
					segments={8}
					zones={[[0, color]]}
					className="w-16 flex-none"
				/>
				<span className={cn("min-w-0 flex-1 truncate text-right", tone)}>
					{value}
				</span>
			</div>
		</td>
	);
}
