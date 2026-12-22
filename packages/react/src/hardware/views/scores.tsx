import type { Score } from "@barnacle/core/client";
import type { CSSProperties } from "react";
import { errorMessage, useAsync, useClient } from "../../lib/api.js";
import { formatDateTime, formatRelative, shortId } from "../../lib/format.js";
import { useNav } from "../../lib/portal-state.js";
import { cn } from "../../lib/utils.js";
import { Led } from "../led.js";
import { Module } from "../module.js";
import {
	RangeKnob,
	Screen,
	SearchDisplay,
	SignalState,
	rowAction,
	tagHue,
} from "../parts.js";
import { formatScoreValue } from "../scores.js";
import { PushButton } from "../switch.js";
import { Th } from "./list.js";

const PAGE_SIZE = 50;

/** The view a score is on: its trace (at its observation) or its session. */
function targetOf(score: Score): { path: string[]; obs?: string } {
	const subject = score.subject;
	if (subject?.kind === "session") return { path: ["sessions", subject.id] };
	if (subject?.kind === "observation")
		return { path: ["traces", subject.traceId ?? ""], obs: subject.id };
	return { path: ["traces", subject?.id ?? ""] };
}

function subjectLabel(score: Score): string {
	const subject = score.subject;
	if (!subject) return "–";
	if (subject.kind === "session") return `Session ${subject.id}`;
	if (subject.kind === "observation")
		return `Observation ${shortId(subject.id)}`;
	return `Trace ${shortId(subject.id)}`;
}

/** Every score, newest first: user feedback and other evaluations. */
export function HwScoresView() {
	const client = useClient();
	const { route, scope, go } = useNav();
	const name = route.params.get("name") ?? "";
	const cursor = route.params.get("cursor") ?? undefined;
	const query = {
		name: name || undefined,
		fromTimestamp: scope.from,
		environment: scope.env || undefined,
		fields: "details,subject",
		limit: String(PAGE_SIZE),
		cursor,
	};
	const state = useAsync(
		() => client("/api/public/v3/scores", { query }),
		JSON.stringify(query),
	);
	const rows = state.data?.data ?? [];
	const next = state.data?.meta.cursor;

	return (
		<div className="flex flex-col gap-2">
			<Module ears bodyClassName="pt-3.5">
				<div className="flex flex-wrap items-center gap-x-8 gap-y-4">
					<SearchDisplay
						value={name}
						onSubmit={(value) => go(["scores"], { name: value || null })}
						placeholder="Score name"
					/>
					<RangeKnob />
					<div className="flex items-center gap-2">
						<Led on={state.loading} blink color="amber" label="Busy" />
						<span className="hw-silk hw-silk-dim">Busy</span>
					</div>
				</div>
			</Module>

			<Module title="Scores">
				{state.error ? (
					<SignalState state="error" title="No signal" onRetry={state.reload}>
						{errorMessage(state.error)}
					</SignalState>
				) : (
					<Screen bodyClassName="overflow-x-auto">
						<table
							className={cn(
								"w-full text-sm sm:min-w-[880px] sm:table-fixed",
								state.loading && "opacity-60",
							)}
						>
							<colgroup>
								<col className="sm:w-56" />
								<col className="sm:w-32" />
								<col />
								<col className="sm:w-52" />
								<col className="sm:w-32" />
							</colgroup>
							<thead>
								<tr className="hw-glass-line border-b">
									<Th>Score</Th>
									<Th>Value</Th>
									<Th className="max-sm:hidden">Comment</Th>
									<Th className="max-sm:hidden">On</Th>
									<Th>Time</Th>
								</tr>
							</thead>
							<tbody>
								{rows.map((score) => {
									const target = targetOf(score);
									return (
										<tr
											key={score.id}
											data-score-row={score.name}
											className="hw-row hw-glass-line border-b last:border-b-0"
											{...rowAction(() =>
												go(target.path, target.obs ? { obs: target.obs } : {}),
											)}
										>
											<td className="overflow-hidden px-3 py-1.5">
												<button
													type="button"
													className="hw-chip"
													style={
														{
															"--chip-hue": tagHue(score.name),
														} as CSSProperties
													}
													onClick={(e) => {
														e.stopPropagation();
														go(["scores"], { name: score.name });
													}}
												>
													{score.name}
												</button>
											</td>
											<td className="hw-glow-text overflow-hidden px-3 py-1.5 break-words">
												{formatScoreValue(score)}
											</td>
											<td className="overflow-hidden px-3 py-1.5 max-sm:hidden">
												<div
													className="truncate"
													title={score.comment ?? undefined}
												>
													{score.comment || (
														<span className="hw-glass-dim">–</span>
													)}
												</div>
											</td>
											<td className="hw-glass-dim overflow-hidden px-3 py-1.5 max-sm:hidden">
												<div className="truncate font-mono text-xs">
													{subjectLabel(score)}
												</div>
											</td>
											<td
												className="hw-glass-dim px-3 py-1.5 whitespace-nowrap"
												title={formatDateTime(score.timestamp)}
											>
												{formatRelative(score.timestamp)}
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
						{state.data && !rows.length ? (
							<SignalState state="empty" title="No scores">
								Send user feedback with POST /api/public/scores to see it here.
							</SignalState>
						) : null}
					</Screen>
				)}
				{cursor || next ? (
					<div className="mt-4 flex justify-end gap-2">
						<PushButton
							disabled={!cursor}
							onClick={() => go(["scores"], { name: name || null })}
						>
							Newest
						</PushButton>
						<PushButton
							disabled={!next}
							onClick={() =>
								go(["scores"], { name: name || null, cursor: next })
							}
						>
							Older
						</PushButton>
					</div>
				) : null}
			</Module>
		</div>
	);
}
