import { AliasProvider, AliasText } from "../../components/alias.js";
import { useAsync, useClient } from "../../lib/api.js";
import { formatDuration, formatNumber } from "../../lib/format.js";
import { useNav } from "../../lib/portal-state.js";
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

export function HwSessionsView() {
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
	const rows = state.data?.data ?? [];
	const columns: ListColumn<(typeof rows)[number]>[] = [
		{
			key: "session",
			label: "Session",
			cell: (s) => (
				<MainCell
					name={<AliasText text={s.id} />}
					detail={
						s.userIds.length
							? s.userIds.map((userId, index) => (
									<span key={userId}>
										{index ? ", " : null}
										<AliasText text={userId} />
									</span>
								))
							: "No user"
					}
				/>
			),
		},
		timeColumn({ key: "last", label: "Last activity" }, (s) => s.lastSeen),
		{
			key: "traces",
			label: "Traces",
			width: 80,
			end: true,
			cell: (s) => formatNumber(s.traceCount),
		},
		{
			key: "duration",
			label: "Duration",
			width: 112,
			end: true,
			wide: true,
			cell: (s) => formatDuration(s.durationMs),
		},
		{
			key: "errors",
			label: "Errors",
			width: 80,
			end: true,
			wide: true,
			className: (s) => (s.errorCount ? "text-error" : "text-dim"),
			cell: (s) => formatNumber(s.errorCount),
		},
		costColumn((s) => s.totalCost),
	];

	return (
		<AliasProvider aliases={state.data?.aliases}>
			<div className="flex flex-col gap-2">
				<ListFilters total={state.data?.meta.totalItems}>
					<SearchField
						value={q}
						onSubmit={(next) => go(["sessions"], { q: next || null })}
						placeholder="Session id or user id"
					/>
					<RangeKnob />
				</ListFilters>
				<ListPanel
					id="session"
					columns={columns}
					rows={rows}
					rowKey={(s) => s.id}
					onOpen={(s) => go(["sessions", s.id])}
					lamp={(s) => (s.errorCount ? "red" : null)}
					loading={state.loading}
					loaded={!!state.data}
					error={state.error}
					onRetry={state.reload}
					empty={{
						title: "No sessions",
						message:
							"Set a session id on your traces (session.id) to group them into sessions.",
					}}
					page={
						state.data
							? {
									total: state.data.meta.totalItems,
									limit: PAGE_SIZE,
									offset,
									onChange: (next) =>
										go(["sessions"], {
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
