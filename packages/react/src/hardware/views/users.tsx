import { AliasProvider, AliasText } from "../../components/alias.js";
import { errorMessage, useAsync, useClient } from "../../lib/api.js";
import {
	formatCost,
	formatDateTime,
	formatNumber,
	formatRelative,
} from "../../lib/format.js";
import { fieldQuery, useNav } from "../../lib/portal-state.js";
import { cn } from "../../lib/utils.js";
import { Led } from "../led.js";
import { Module } from "../module.js";
import {
	Counter,
	RangeKnob,
	Screen,
	SearchDisplay,
	SignalState,
	Transport,
	rowAction,
} from "../parts.js";
import { MeterCell, Th, share } from "./list.js";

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
	const max = {
		traces: Math.max(0, ...rows.map((u) => u.traceCount)),
		tokens: Math.max(0, ...rows.map((u) => u.totalTokens ?? 0)),
		cost: Math.max(0, ...rows.map((u) => u.totalCost ?? 0)),
	};

	return (
		<AliasProvider aliases={state.data?.aliases}>
			<div className="flex flex-col gap-2">
				<Module ears bodyClassName="pt-3.5">
					<div className="flex flex-wrap items-center gap-x-8 gap-y-4">
						<SearchDisplay
							value={q}
							onSubmit={(next) => go(["users"], { q: next || null })}
							placeholder="User id"
						/>
						<RangeKnob />
						<div className="flex items-center gap-2">
							<Led on={state.loading} blink color="amber" label="Busy" />
							<span className="hw-silk hw-silk-dim">Busy</span>
						</div>
					</div>
				</Module>

				<Module
					ears
					title="Users"
					meta={
						state.data ? (
							<Counter value={state.data.meta.totalItems} caption="Found" />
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
									"w-full text-sm sm:min-w-[1040px] sm:table-fixed",
									state.loading && "opacity-60",
								)}
							>
								<colgroup>
									<col />
									<col className="sm:w-36" />
									<col className="sm:w-64" />
									<col className="sm:w-24" />
									<col className="sm:w-20" />
									<col className="sm:w-56" />
									<col className="sm:w-64" />
								</colgroup>
								<thead>
									<tr className="hw-glass-line border-b">
										<Th>User</Th>
										<Th>Last seen</Th>
										<Th className="max-sm:text-right">Traces</Th>
										<Th right className="max-sm:hidden">
											Sessions
										</Th>
										<Th right className="max-sm:hidden">
											Errors
										</Th>
										<Th className="max-sm:hidden">Tokens</Th>
										<Th className="max-sm:hidden">Cost</Th>
									</tr>
								</thead>
								<tbody>
									{rows.map((u) => (
										<tr
											key={u.id}
											className="hw-row hw-glass-line border-b last:border-b-0"
											{...rowAction(() =>
												go(["traces"], { q: fieldQuery("user", u.id) }),
											)}
										>
											<td className="px-3 py-1.5 max-sm:w-full max-sm:max-w-0">
												<div className="truncate font-medium">
													<AliasText text={u.id} />
												</div>
												<div
													className="hw-glass-dim truncate text-xs"
													title={formatDateTime(u.firstSeen)}
												>
													First seen {formatRelative(u.firstSeen)}
												</div>
											</td>
											<td
												className="hw-glass-dim px-3 py-1.5 whitespace-nowrap"
												title={formatDateTime(u.lastSeen)}
											>
												{formatRelative(u.lastSeen)}
											</td>
											<MeterCell
												value={formatNumber(u.traceCount)}
												level={share(u.traceCount, max.traces)}
											/>
											<td className="px-3 py-1.5 text-right max-sm:hidden">
												{formatNumber(u.sessionCount)}
											</td>
											<td
												className={cn(
													"px-3 py-1.5 text-right max-sm:hidden",
													u.errorCount ? "hw-error" : "hw-glass-dim",
												)}
											>
												{formatNumber(u.errorCount)}
											</td>
											<MeterCell
												value={formatNumber(u.totalTokens, true)}
												level={share(u.totalTokens, max.tokens)}
												zones={[[0, "amber"]]}
												segments={10}
												className="max-sm:hidden"
											/>
											<MeterCell
												value={formatCost(u.totalCost)}
												level={share(u.totalCost, max.cost)}
												zones={[[0, "blue"]]}
												segments={10}
												tone="hw-cost"
												className="max-sm:hidden"
											/>
										</tr>
									))}
								</tbody>
							</table>
							{state.data && !rows.length ? (
								<SignalState state="empty" title="No users">
									Set a user id on your traces (user.id) to see per-user usage.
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
									go(["users"], {
										q: q || null,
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
