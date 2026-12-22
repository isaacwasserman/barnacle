import { TRACE_SEARCH_FIELDS } from "@barnacle/core/client";
import { useState } from "react";
import { AliasProvider, AliasText } from "../../components/alias.js";
import { errorMessage, useAsync, useClient } from "../../lib/api.js";
import {
	formatDuration,
	formatNumber,
	readablePreview,
	shortId,
} from "../../lib/format.js";
import {
	type PortalProps,
	fieldQuery,
	useNav,
} from "../../lib/portal-state.js";
import { cn } from "../../lib/utils.js";
import { Button } from "../../ui/button.js";
import { ChipList } from "../../ui/chip.js";
import { Icon } from "../../ui/icon.js";
import { SearchField } from "../../ui/search-field.js";
import { RangeKnob } from "../range-knob.js";
import { ScoreReadings, loadScores, traceIdOf } from "../scores.js";
import {
	type ListColumn,
	ListFilters,
	ListPanel,
	MainCell,
	costColumn,
	timeColumn,
} from "./list.js";

const PAGE_SIZE = 50;
const SEARCH_FIELDS = Object.entries(TRACE_SEARCH_FIELDS).map(
	([field, spec]) => ({ field, help: spec.help }),
);
type Sort = "timestamp" | "latency" | "cost" | "tokens";
const ORDER_FIELDS: Record<Sort, string> = {
	timestamp: "timestamp",
	latency: "latency",
	cost: "totalCost",
	tokens: "totalTokens",
};

const LEVEL_WORD = { ERROR: "Error", WARNING: "Warning" } as const;
const levelWord = (level: string) =>
	level === "ERROR" || level === "WARNING" ? LEVEL_WORD[level] : null;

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
			<Icon name="download" size={8} />
			{error ? (
				<span role="alert" className="sr-only">
					{error}
				</span>
			) : null}
		</>
	);
	return headers && Object.keys(headers).length ? (
		<Button
			variant="flush"
			aria-label={label}
			title={label}
			disabled={busy}
			onClick={download}
		>
			{icon}
		</Button>
	) : (
		<Button variant="flush" asChild>
			<a href={url} download="traces.json" aria-label={label} title={label}>
				{icon}
			</a>
		</Button>
	);
}

export function HwTracesView({ connection }: { connection: PortalProps }) {
	const client = useClient();
	const { route, scope, go } = useNav();
	const q = route.params.get("q") ?? "";
	const offset = Number(route.params.get("offset") ?? 0) || 0;
	const sort = (route.params.get("sort") as Sort | null) ?? "timestamp";
	const order = route.params.get("order") === "asc" ? "asc" : "desc";
	const query = {
		q: q || undefined,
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
	const columns: ListColumn<(typeof rows)[number], Sort>[] = [
		{
			key: "trace",
			label: "Trace",
			cell: (trace) => (
				<MainCell
					name={
						<>
							{levelWord(trace.level) ? (
								<span className="sr-only">{levelWord(trace.level)}:</span>
							) : null}
							{trace.name ? <AliasText text={trace.name} /> : shortId(trace.id)}
						</>
					}
					title={trace.id}
					extra={
						<>
							<ChipList
								items={trace.tags}
								onSelect={(tag) => addFilter(fieldQuery("tag", tag))}
								className="shrink-0 flex-nowrap max-sm:hidden"
							/>
							<ScoreReadings
								scores={scores.filter((score) => traceIdOf(score) === trace.id)}
								className="h-6 min-w-0 items-center overflow-hidden max-sm:hidden *:h-6"
							/>
						</>
					}
					detail={
						trace.inputPreview ? (
							<AliasText text={readablePreview(trace.inputPreview)} />
						) : null
					}
					detailTitle={[trace.inputPreview, trace.outputPreview]
						.filter(Boolean)
						.join("\n→ ")}
				/>
			),
		},
		{
			key: "who",
			label: "User · session",
			width: 224,
			wide: true,
			cell: (trace) => (
				<>
					{trace.userId ? (
						<button
							type="button"
							className="block max-w-full truncate text-left"
							onClick={(e) => {
								e.stopPropagation();
								addFilter(fieldQuery("user", trace.userId as string));
							}}
						>
							<AliasText text={trace.userId} />
						</button>
					) : (
						<span className="text-dim">–</span>
					)}
					{trace.sessionId ? (
						<button
							type="button"
							className="text-dim mt-0.5 block max-w-full truncate text-left font-mono text-xs"
							onClick={(e) => {
								e.stopPropagation();
								go(["sessions", trace.sessionId as string]);
							}}
						>
							<AliasText text={trace.sessionId} />
						</button>
					) : null}
				</>
			),
		},
		timeColumn(
			{ key: "time", label: "Time", sort: "timestamp" },
			(trace) => trace.timestamp,
		),
		{
			key: "latency",
			label: "Duration",
			sort: "latency",
			width: 112,
			end: true,
			wide: true,
			cell: (trace) => formatDuration(trace.latencyMs),
		},
		{
			key: "tokens",
			label: "Tokens",
			sort: "tokens",
			width: 80,
			end: true,
			wide: true,
			className: (trace) => !trace.totalTokens && "text-dim",
			cell: (trace) => formatNumber(trace.totalTokens, true),
		},
		costColumn((trace) => trace.totalCost, "cost"),
	];

	return (
		<AliasProvider aliases={state.data?.aliases}>
			<div className="flex flex-col gap-2">
				<ListFilters
					total={state.data?.meta.totalItems}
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
				>
					<SearchField
						value={q}
						onSubmit={setQuery}
						placeholder="name:chat latency:>2000"
						fields={SEARCH_FIELDS}
					/>
					<RangeKnob />
				</ListFilters>
				<ListPanel
					id="trace"
					columns={columns}
					rows={rows}
					rowKey={(trace) => trace.id}
					onOpen={(trace) => go(["traces", trace.id])}
					lamp={(trace) =>
						trace.level === "ERROR"
							? "red"
							: trace.level === "WARNING"
								? "amber"
								: null
					}
					sort={{ value: sort, order, onChange: onSort }}
					loading={state.loading}
					loaded={!!state.data}
					error={state.error}
					onRetry={state.reload}
					empty={{
						title: "No match",
						message:
							"Change the search, or turn the range knob to a longer time range.",
					}}
					page={
						state.data
							? {
									total: state.data.meta.totalItems,
									limit: PAGE_SIZE,
									offset,
									onChange: (next) =>
										go(["traces"], {
											...params,
											offset: next ? String(next) : null,
										}),
								}
							: undefined
					}
				/>
			</div>
		</AliasProvider>
	);
}
