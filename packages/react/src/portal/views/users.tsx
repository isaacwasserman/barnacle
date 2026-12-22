import { AliasProvider, AliasText } from "../../components/alias.js";
import { useAsync, useClient } from "../../lib/api.js";
import {
	formatDateTime,
	formatNumber,
	formatRelative,
} from "../../lib/format.js";
import { fieldQuery, useNav } from "../../lib/portal-state.js";
import { SearchField } from "../../ui/search-field.js";
import { RangeKnob } from "../range-knob.js";
import {
	type ListColumn,
	ListFilters,
	ListPanel,
	MainCell,
	costColumn,
	timeColumn,
} from "./list.js";

const PAGE_SIZE = 50;

export function HwUsersView() {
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
		() => client("/api/public/v2/users", { query }),
		JSON.stringify(query),
	);
	const rows = state.data?.data ?? [];
	const columns: ListColumn<(typeof rows)[number]>[] = [
		{
			key: "user",
			label: "User",
			cell: (u) => (
				<MainCell
					name={<AliasText text={u.id} />}
					detail={`First seen ${formatRelative(u.firstSeen)}`}
					detailTitle={formatDateTime(u.firstSeen)}
				/>
			),
		},
		timeColumn({ key: "last", label: "Last seen" }, (u) => u.lastSeen),
		{
			key: "traces",
			label: "Traces",
			width: 80,
			end: true,
			cell: (u) => formatNumber(u.traceCount),
		},
		{
			key: "sessions",
			label: "Sessions",
			width: 88,
			end: true,
			wide: true,
			cell: (u) => formatNumber(u.sessionCount),
		},
		{
			key: "errors",
			label: "Errors",
			width: 80,
			end: true,
			wide: true,
			className: (u) => (u.errorCount ? "text-error" : "text-dim"),
			cell: (u) => formatNumber(u.errorCount),
		},
		{
			key: "tokens",
			label: "Tokens",
			width: 80,
			end: true,
			wide: true,
			className: (u) => !u.totalTokens && "text-dim",
			cell: (u) => formatNumber(u.totalTokens, true),
		},
		costColumn((u) => u.totalCost),
	];

	return (
		<AliasProvider aliases={state.data?.aliases}>
			<div className="flex flex-col gap-2">
				<ListFilters total={state.data?.meta.totalItems}>
					<SearchField
						value={q}
						onSubmit={(next) => go(["users"], { q: next || null })}
						placeholder="User id"
					/>
					<RangeKnob />
				</ListFilters>
				<ListPanel
					id="user"
					columns={columns}
					rows={rows}
					rowKey={(u) => u.id}
					onOpen={(u) => go(["traces"], { q: fieldQuery("user", u.id) })}
					lamp={(u) => (u.errorCount ? "red" : null)}
					loading={state.loading}
					loaded={!!state.data}
					error={state.error}
					onRetry={state.reload}
					empty={{
						title: "No users",
						message:
							"Set a user id on your traces (user.id) to see per-user usage.",
					}}
					page={
						state.data
							? {
									total: state.data.meta.totalItems,
									limit: PAGE_SIZE,
									offset,
									onChange: (next) =>
										go(["users"], {
											q: q || null,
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
