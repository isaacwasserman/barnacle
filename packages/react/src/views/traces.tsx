import { TRACE_SEARCH_FIELDS } from "@barnacle/core/client";
import { ArrowDown, ArrowUp } from "lucide-react";
import { AliasProvider, AliasText } from "../components/alias.js";
import { LevelBadge, Tags } from "../components/badges.js";
import { Pagination, SearchBar } from "../components/controls.js";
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
import { Card } from "../ui/card.js";
import { EmptyState, ErrorState, Spinner } from "../ui/feedback.js";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "../ui/table.js";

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
	const Icon = order === "asc" ? ArrowUp : ArrowDown;
	return (
		<TableHead
			className={className}
			aria-sort={
				active ? (order === "asc" ? "ascending" : "descending") : undefined
			}
		>
			<button
				type="button"
				className="inline-flex items-center gap-1 hover:text-foreground"
				onClick={() => onSort(column)}
			>
				{label}
				{active ? <Icon className="size-3" /> : null}
			</button>
		</TableHead>
	);
}

export function TracesView() {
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

	return (
		<AliasProvider aliases={state.data?.aliases}>
			<div className="flex flex-col gap-3">
				<div className="flex items-start gap-2">
					<SearchBar
						value={q}
						onSubmit={setQuery}
						placeholder="Search traces, e.g. name:chat level:ERROR latency:>2000"
						fields={SEARCH_FIELDS}
					/>
					{state.loading ? <Spinner className="mt-2.5" /> : null}
				</div>
				{state.error ? (
					<ErrorState
						message={errorMessage(state.error)}
						onRetry={state.reload}
					/>
				) : null}
				<Card className="gap-0 py-0">
					<Table>
						<TableHeader>
							<TableRow className="hover:bg-transparent">
								<SortHead
									label="Time"
									column="timestamp"
									sort={sort}
									order={order}
									onSort={onSort}
								/>
								<TableHead>Name</TableHead>
								<TableHead>Input</TableHead>
								<TableHead>Output</TableHead>
								<TableHead>User</TableHead>
								<TableHead>Session</TableHead>
								<SortHead
									label="Latency"
									column="latency"
									sort={sort}
									order={order}
									onSort={onSort}
									className="text-right"
								/>
								<SortHead
									label="Tokens"
									column="tokens"
									sort={sort}
									order={order}
									onSort={onSort}
									className="text-right"
								/>
								<SortHead
									label="Cost"
									column="cost"
									sort={sort}
									order={order}
									onSort={onSort}
									className="text-right"
								/>
							</TableRow>
						</TableHeader>
						<TableBody className={cn(state.loading && "opacity-60")}>
							{state.data?.data.map((trace) => (
								<TableRow
									key={trace.id}
									className="cursor-pointer"
									onClick={() => go(["traces", trace.id])}
								>
									<TableCell
										className="whitespace-nowrap text-muted-foreground"
										title={formatDateTime(trace.timestamp)}
									>
										{formatRelative(trace.timestamp)}
									</TableCell>
									<TableCell className="max-w-52">
										<div className="flex flex-col gap-1">
											<span className="flex items-center gap-1.5">
												<span className="truncate font-medium">
													{trace.name ? (
														<AliasText text={trace.name} />
													) : (
														shortId(trace.id)
													)}
												</span>
												<LevelBadge level={trace.level} />
											</span>
											<Tags
												tags={trace.tags}
												onSelect={(tag) => addFilter(fieldQuery("tag", tag))}
											/>
										</div>
									</TableCell>
									<TableCell
										className="max-w-64 truncate text-muted-foreground"
										title={trace.inputPreview ?? undefined}
									>
										{trace.inputPreview ? (
											<AliasText text={trace.inputPreview} />
										) : (
											"–"
										)}
									</TableCell>
									<TableCell
										className="max-w-64 truncate text-muted-foreground"
										title={trace.outputPreview ?? undefined}
									>
										{trace.outputPreview ? (
											<AliasText text={trace.outputPreview} />
										) : (
											"–"
										)}
									</TableCell>
									<TableCell className="max-w-32 truncate">
										{trace.userId ? (
											<button
												type="button"
												className="truncate hover:underline"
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
									<TableCell className="max-w-32 truncate">
										{trace.sessionId ? (
											<button
												type="button"
												className="truncate hover:underline"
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
									<TableCell className="text-right tabular-nums">
										{formatDuration(trace.latencyMs)}
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{formatNumber(trace.totalTokens, true)}
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{formatCost(trace.totalCost)}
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
				</Card>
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
