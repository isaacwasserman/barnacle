import { AliasProvider, AliasText } from "../components/alias.js";
import { Pagination, SearchBar } from "../components/controls.js";
import { errorMessage, useAsync, useClient } from "../lib/api.js";
import {
	formatCost,
	formatDateTime,
	formatDuration,
	formatNumber,
	formatRelative,
} from "../lib/format.js";
import { cn } from "../lib/utils.js";
import { useNav } from "../portal.js";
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

export function SessionsView() {
	const client = useClient();
	const { route, scope, go } = useNav();
	const q = route.params.get("q") ?? "";
	const offset = Number(route.params.get("offset") ?? 0) || 0;
	const query = {
		q: q || undefined,
		fromTimestamp: scope.from,
		environment: scope.env || undefined,
		limit: String(PAGE_SIZE),
		page: String(Math.floor(offset / PAGE_SIZE) + 1),
	};
	const state = useAsync(
		() => client("/api/public/v2/sessions", { query }),
		JSON.stringify(query),
	);

	return (
		<AliasProvider aliases={state.data?.aliases}>
			<div className="flex flex-col gap-3">
				<div className="flex items-start gap-2">
					<SearchBar
						value={q}
						onSubmit={(next) => go(["sessions"], { q: next || null })}
						placeholder="Search by session id or user id"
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
								<TableHead>Session</TableHead>
								<TableHead>Users</TableHead>
								<TableHead>Last activity</TableHead>
								<TableHead className="text-right">Traces</TableHead>
								<TableHead className="text-right">Duration</TableHead>
								<TableHead className="text-right">Errors</TableHead>
								<TableHead className="text-right">Tokens</TableHead>
								<TableHead className="text-right">Cost</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody className={cn(state.loading && "opacity-60")}>
							{state.data?.data.map((s) => (
								<TableRow
									key={s.id}
									className="cursor-pointer"
									onClick={() => go(["sessions", s.id])}
								>
									<TableCell className="max-w-64 truncate font-medium">
										<AliasText text={s.id} />
									</TableCell>
									<TableCell className="max-w-48 truncate text-muted-foreground">
										{s.userIds.length
											? s.userIds.map((userId, index) => (
													<span key={userId}>
														{index ? ", " : null}
														<AliasText text={userId} />
													</span>
												))
											: "–"}
									</TableCell>
									<TableCell
										className="whitespace-nowrap text-muted-foreground"
										title={formatDateTime(s.lastSeen)}
									>
										{formatRelative(s.lastSeen)}
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{formatNumber(s.traceCount)}
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{formatDuration(s.durationMs)}
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{formatNumber(s.errorCount)}
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{formatNumber(s.totalTokens, true)}
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{formatCost(s.totalCost)}
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
					{state.data && !state.data.data.length ? (
						<EmptyState title="No sessions">
							Set a session id on your traces (session.id) to group them into
							sessions.
						</EmptyState>
					) : null}
				</Card>
				{state.data ? (
					<Pagination
						total={state.data.meta.totalItems}
						limit={PAGE_SIZE}
						offset={offset}
						onChange={(next) =>
							go(["sessions"], {
								q: q || null,
								offset: next ? String(next) : null,
							})
						}
					/>
				) : null}
			</div>
		</AliasProvider>
	);
}
