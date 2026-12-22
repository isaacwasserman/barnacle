import { AliasProvider, AliasText } from "../../components/alias.js";
import { errorMessage, useAsync, useClient } from "../../lib/api.js";
import {
	formatCost,
	formatDateTime,
	formatDuration,
	formatNumber,
	formatRelative,
} from "../../lib/format.js";
import { useNav } from "../../lib/portal-state.js";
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
	const max = {
		traces: Math.max(0, ...rows.map((s) => s.traceCount)),
		cost: Math.max(0, ...rows.map((s) => s.totalCost ?? 0)),
	};

	return (
		<AliasProvider aliases={state.data?.aliases}>
			<div className="flex flex-col gap-2">
				<Module ears bodyClassName="pt-3.5">
					<div className="flex flex-wrap items-center gap-x-8 gap-y-4">
						<SearchDisplay
							value={q}
							onSubmit={(next) => go(["sessions"], { q: next || null })}
							placeholder="Session id or user id"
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
					title="Sessions"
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
									"w-full text-sm sm:min-w-[960px] sm:table-fixed",
									state.loading && "opacity-60",
								)}
							>
								<colgroup>
									<col />
									<col className="sm:w-36" />
									<col className="sm:w-64" />
									<col className="sm:w-24" />
									<col className="sm:w-20" />
									<col className="sm:w-64" />
								</colgroup>
								<thead>
									<tr className="hw-glass-line border-b">
										<Th>Session</Th>
										<Th>Last activity</Th>
										<Th className="max-sm:text-right">Traces</Th>
										<Th right className="max-sm:hidden">
											Duration
										</Th>
										<Th right className="max-sm:hidden">
											Errors
										</Th>
										<Th className="max-sm:hidden">Cost</Th>
									</tr>
								</thead>
								<tbody>
									{rows.map((s) => (
										<tr
											key={s.id}
											className="hw-row hw-glass-line border-b last:border-b-0"
											{...rowAction(() => go(["sessions", s.id]))}
										>
											<td className="px-3 py-1.5 max-sm:w-full max-sm:max-w-0">
												<div className="truncate font-mono text-xs">
													<AliasText text={s.id} />
												</div>
												<div className="hw-glass-dim truncate text-xs">
													{s.userIds.length
														? s.userIds.map((userId, index) => (
																<span key={userId}>
																	{index ? ", " : null}
																	<AliasText text={userId} />
																</span>
															))
														: "No user"}
												</div>
											</td>
											<td
												className="hw-glass-dim px-3 py-1.5 whitespace-nowrap"
												title={formatDateTime(s.lastSeen)}
											>
												{formatRelative(s.lastSeen)}
											</td>
											<MeterCell
												value={formatNumber(s.traceCount)}
												level={share(s.traceCount, max.traces)}
											/>
											<td className="px-3 py-1.5 text-right whitespace-nowrap max-sm:hidden">
												{formatDuration(s.durationMs)}
											</td>
											<td
												className={cn(
													"px-3 py-1.5 text-right max-sm:hidden",
													s.errorCount ? "hw-error" : "hw-glass-dim",
												)}
											>
												{formatNumber(s.errorCount)}
											</td>
											<MeterCell
												value={formatCost(s.totalCost)}
												level={share(s.totalCost, max.cost)}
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
								<SignalState state="empty" title="No sessions">
									Set a session id on your traces (session.id) to group them
									into sessions.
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
									go(["sessions"], {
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
