import { AliasProvider, AliasText } from "../components/alias.js";
import { Pagination, RangeSelect, SearchBar } from "../components/controls.js";
import { errorMessage, useAsync, useClient } from "../lib/api.js";
import {
	formatCost,
	formatDateTime,
	formatNumber,
	formatRelative,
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

const PAGE_SIZE = 50;

export function UsersView() {
	const client = useClient();
	const { route, scope, go, setScope } = useNav();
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
		() => client("/api/public/v2/users", { query }),
		JSON.stringify(query),
	);

	return (
		<AliasProvider aliases={state.data?.aliases}>
			<div className="flex flex-col gap-4">
				<div className="flex flex-wrap items-start gap-x-6 gap-y-3">
					<SearchBar
						value={q}
						onSubmit={(next) => go(["users"], { q: next || null })}
						placeholder="Search by user id"
					/>
					<div className="flex h-9 items-center gap-3">
						<RangeSelect
							value={scope.range}
							onChange={(range) => setScope({ range })}
						/>
						{state.loading ? <Spinner /> : null}
					</div>
				</div>
				{state.error ? (
					<ErrorState
						message={errorMessage(state.error)}
						onRetry={state.reload}
					/>
				) : null}
				<div>
					<Table>
						<TableHeader>
							<TableRow className="hover:bg-transparent">
								<TableHead>User</TableHead>
								<TableHead>First seen</TableHead>
								<TableHead>Last seen</TableHead>
								<TableHead className="text-right">Traces</TableHead>
								<TableHead className="text-right">Sessions</TableHead>
								<TableHead className="text-right">Errors</TableHead>
								<TableHead className="text-right">Tokens</TableHead>
								<TableHead className="text-right">Cost</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody className={cn(state.loading && "opacity-60")}>
							{state.data?.data.map((u) => (
								<TableRow
									key={u.id}
									className="cursor-pointer"
									onClick={() =>
										go(["traces"], { q: fieldQuery("user", u.id) })
									}
								>
									<TableCell className="max-w-64 truncate font-medium">
										<AliasText text={u.id} />
									</TableCell>
									<TableCell
										className="whitespace-nowrap text-ink-soft"
										title={formatDateTime(u.firstSeen)}
									>
										{formatRelative(u.firstSeen)}
									</TableCell>
									<TableCell
										className="whitespace-nowrap text-ink-soft"
										title={formatDateTime(u.lastSeen)}
									>
										{formatRelative(u.lastSeen)}
									</TableCell>
									<TableCell className="text-right">
										{formatNumber(u.traceCount)}
									</TableCell>
									<TableCell className="text-right">
										{formatNumber(u.sessionCount)}
									</TableCell>
									<TableCell className="text-right">
										{formatNumber(u.errorCount)}
									</TableCell>
									<TableCell className="text-right">
										{formatNumber(u.totalTokens, true)}
									</TableCell>
									<TableCell className="text-right">
										{formatCost(u.totalCost)}
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
					{state.data && !state.data.data.length ? (
						<EmptyState title="No users">
							Set a user id on your traces (user.id) to see per-user usage.
						</EmptyState>
					) : null}
				</div>
				{state.data ? (
					<Pagination
						total={state.data.meta.totalItems}
						limit={PAGE_SIZE}
						offset={offset}
						onChange={(next) =>
							go(["users"], {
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
