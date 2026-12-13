import { TRACE_SEARCH_FIELDS } from "@barnacle/core/client";
import { AliasProvider, AliasText } from "../components/alias.js";
import { LevelMark, Tags } from "../components/badges.js";
import { Pagination, RangeSelect, SearchBar } from "../components/controls.js";
import { Glyph } from "../components/glyph.js";
import { errorMessage, useAsync, useClient } from "../lib/api.js";
import {
	formatCost,
	formatDateTime,
	formatDuration,
	formatNumber,
	formatRelative,
	shortId,
} from "../lib/format.js";
import { cn } from "../lib/utils.js";
import { fieldQuery, useNav } from "../portal.js";
import { EmptyState, ErrorState, Spinner } from "../ui/feedback.js";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "../ui/table.js";
import { SegmentedTabs } from "../ui/tabs.js";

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
		<TableHead
			className={className}
			aria-sort={
				active ? (order === "asc" ? "ascending" : "descending") : undefined
			}
		>
			<button
				type="button"
				className={cn(
					"inline-flex items-center gap-1.5 hover:text-ink",
					active && "text-ink",
				)}
				onClick={() => onSort(column)}
			>
				{label}
				{active ? <Glyph name={order === "asc" ? "up" : "down"} /> : null}
			</button>
		</TableHead>
	);
}

export function TracesView() {
	const client = useClient();
	const { route, scope, go, setScope } = useNav();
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

	return (
		<AliasProvider aliases={state.data?.aliases}>
			<div className="flex flex-col gap-4">
				<div className="flex flex-wrap items-start gap-x-6 gap-y-3">
					<SearchBar
						value={q}
						onSubmit={setQuery}
						placeholder="Search traces, e.g. name:chat latency:>2000"
						fields={SEARCH_FIELDS}
					/>
					<div className="flex h-9 items-center">
						<RangeSelect
							value={scope.range}
							onChange={(range) => setScope({ range })}
						/>
					</div>
					<div className="flex h-9 items-center gap-3 text-[13px] text-dim">
						Level
						<SegmentedTabs
							label="Level"
							value={level}
							onChange={(next) =>
								go(["traces"], { ...params, level: next || null })
							}
							options={[
								{ value: "", label: "All" },
								{
									value: "WARNING",
									label: (
										<>
											<Glyph name="warning" className="text-warning" />
											Warning
										</>
									),
								},
								{
									value: "ERROR",
									label: (
										<>
											<Glyph name="error" className="text-error" />
											Error
										</>
									),
								},
							]}
						/>
					</div>
					{state.loading ? <Spinner className="mt-4" /> : null}
				</div>
				{state.error ? (
					<ErrorState
						message={errorMessage(state.error)}
						onRetry={state.reload}
					/>
				) : null}
				<Table className="min-w-[1200px] table-fixed">
					<TableHeader>
						<TableRow className="hover:bg-transparent">
							<SortHead
								label="Time"
								column="timestamp"
								sort={sort}
								order={order}
								onSort={onSort}
								className="w-32"
							/>
							<TableHead className="w-72">Name</TableHead>
							<TableHead>Input</TableHead>
							<TableHead>Output</TableHead>
							<TableHead className="w-36">User</TableHead>
							<TableHead className="w-40">Session</TableHead>
							<SortHead
								label="Duration"
								column="latency"
								sort={sort}
								order={order}
								onSort={onSort}
								className="w-20 text-right"
							/>
							<SortHead
								label="Tokens"
								column="tokens"
								sort={sort}
								order={order}
								onSort={onSort}
								className="w-20 text-right"
							/>
							<SortHead
								label="Cost"
								column="cost"
								sort={sort}
								order={order}
								onSort={onSort}
								className="w-24 text-right"
							/>
							<TableHead className="w-24">Level</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody className={cn(state.loading && "opacity-60")}>
						{state.data?.data.map((trace) => (
							<TableRow
								key={trace.id}
								className={cn(
									"cursor-pointer",
									trace.level === "ERROR" && "bg-error/8 hover:bg-error/15",
									trace.level === "WARNING" &&
										"bg-warning/6 hover:bg-warning/12",
								)}
								onClick={() => go(["traces", trace.id])}
							>
								<TableCell
									className="whitespace-nowrap text-ink-soft"
									title={formatDateTime(trace.timestamp)}
								>
									{formatRelative(trace.timestamp)}
								</TableCell>
								<TableCell className="overflow-hidden">
									<div className="flex min-w-0 items-center gap-2">
										<span
											className="max-w-[70%] shrink-0 truncate font-medium"
											title={trace.id}
										>
											{trace.name ? (
												<AliasText text={trace.name} />
											) : (
												shortId(trace.id)
											)}
										</span>
										<Tags
											tags={trace.tags}
											onSelect={(tag) => addFilter(fieldQuery("tag", tag))}
											className="min-w-0 flex-nowrap overflow-hidden"
										/>
									</div>
								</TableCell>
								<TableCell
									className="truncate text-ink-soft"
									title={trace.inputPreview ?? undefined}
								>
									{trace.inputPreview ? (
										<AliasText text={trace.inputPreview} />
									) : (
										"–"
									)}
								</TableCell>
								<TableCell
									className="truncate text-ink-soft"
									title={trace.outputPreview ?? undefined}
								>
									{trace.outputPreview ? (
										<AliasText text={trace.outputPreview} />
									) : (
										"–"
									)}
								</TableCell>
								<TableCell className="truncate">
									{trace.userId ? (
										<button
											type="button"
											className="block max-w-full truncate hover:text-volume"
											onClick={(e) => {
												e.stopPropagation();
												addFilter(fieldQuery("user", trace.userId as string));
											}}
										>
											<AliasText text={trace.userId} />
										</button>
									) : (
										"–"
									)}
								</TableCell>
								<TableCell className="truncate">
									{trace.sessionId ? (
										<button
											type="button"
											className="block max-w-full truncate font-mono text-xs text-ink-soft hover:text-volume"
											onClick={(e) => {
												e.stopPropagation();
												go(["sessions", trace.sessionId as string]);
											}}
										>
											<AliasText text={trace.sessionId} />
										</button>
									) : (
										"–"
									)}
								</TableCell>
								<TableCell className="text-right whitespace-nowrap">
									{formatDuration(trace.latencyMs)}
								</TableCell>
								<TableCell
									className={cn(
										"text-right",
										!trace.totalTokens && "text-faint",
									)}
								>
									{formatNumber(trace.totalTokens, true)}
								</TableCell>
								<TableCell
									className={cn("text-right", !trace.totalCost && "text-faint")}
								>
									{formatCost(trace.totalCost)}
								</TableCell>
								<TableCell>
									<LevelMark level={trace.level} />
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
				{state.data && !state.data.data.length ? (
					<EmptyState title="No traces match">
						Change the search or pick a longer time range.
					</EmptyState>
				) : null}
				{state.data ? (
					<Pagination
						total={state.data.meta.totalItems}
						limit={PAGE_SIZE}
						offset={offset}
						onChange={(next) =>
							go(["traces"], { ...params, offset: next ? String(next) : null })
						}
					/>
				) : null}
			</div>
		</AliasProvider>
	);
}
