import type { Score, SessionDetail } from "@barnacle/core/client";
import { AliasProvider, AliasText } from "../../components/alias.js";
import { IoView } from "../../components/io-view.js";
import { errorMessage, useAsync, useClient } from "../../lib/api.js";
import {
	formatCost,
	formatDateTime,
	formatDuration,
	formatNumber,
	shortId,
} from "../../lib/format.js";
import { fieldQuery, useNav } from "../../lib/portal-state.js";
import { Button } from "../../ui/button.js";
import { ChipList } from "../../ui/chip.js";
import { CopyButton } from "../../ui/copy-button.js";
import { Field } from "../../ui/field.js";
import { Icon } from "../../ui/icon.js";
import { Lcd } from "../../ui/lcd.js";
import { LevelLed } from "../../ui/led.js";
import { Module } from "../../ui/module.js";
import { NamePlate } from "../../ui/name-plate.js";
import { Readout, segCost, segCount, segDuration } from "../../ui/readout.js";
import { Screen } from "../../ui/screen.js";
import { SignalState } from "../../ui/signal-state.js";
import {
	ScoreReadings,
	ScoresPanel,
	loadScores,
	observationIdOf,
	traceIdOf,
	useSessionScores,
} from "../scores.js";

/** The session's readouts and fields: `open` goes to a view they link to. */
export function SessionSummary({
	session,
	scores = [],
	open,
	compact,
}: {
	session: SessionDetail;
	/** The scores on the session itself, shown only when compact. */
	scores?: Score[];
	open: (path: string[], params?: Record<string, string>) => void;
	/** Plain text in place of the readouts, in one dense panel. */
	compact?: boolean;
}) {
	return (
		<>
			{compact ? null : (
				<div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-5">
					<Readout
						label="Traces"
						reading={segCount(session.traceCount)}
						size={22}
					/>
					<Readout
						label="Errors"
						reading={segCount(session.errorCount)}
						size={22}
						tint="red"
					/>
					<Readout
						label="Duration"
						reading={segDuration(session.durationMs)}
						size={22}
						tint="green"
					/>
					<Readout
						label="Tokens"
						reading={segCount(session.totalTokens)}
						size={22}
					/>
					<Readout
						label="Cost"
						reading={segCost(session.totalCost)}
						size={22}
						tint="blue"
					/>
				</div>
			)}
			<Screen
				className={compact ? undefined : "mt-5"}
				bodyClassName={
					compact
						? "grid grid-cols-1 gap-x-4 gap-y-1 p-2 sm:grid-cols-4 sm:gap-y-2"
						: "grid grid-cols-1 gap-x-6 gap-y-3 p-3 md:grid-cols-3"
				}
			>
				{compact ? (
					<>
						<Field label="Traces">{formatNumber(session.traceCount)}</Field>
						<Field label="Errors">{formatNumber(session.errorCount)}</Field>
						<Field label="Duration">{formatDuration(session.durationMs)}</Field>
						<Field label="Tokens">{formatNumber(session.totalTokens)}</Field>
						<Field label="Cost">
							<span className="text-cost">{formatCost(session.totalCost)}</span>
						</Field>
					</>
				) : null}
				<Field label="First seen">{formatDateTime(session.firstSeen)}</Field>
				<Field label="Last seen">{formatDateTime(session.lastSeen)}</Field>
				<Field label={session.userIds.length === 1 ? "User" : "Users"}>
					{session.userIds.length
						? session.userIds.map((userId, index) => (
								<span key={userId}>
									{index ? ", " : null}
									<Button
										variant="link"
										onClick={() =>
											open(["traces"], { q: fieldQuery("user", userId) })
										}
									>
										<AliasText text={userId} />
									</Button>
								</span>
							))
						: "–"}
				</Field>
				{compact && scores.length ? (
					<Field label="Scores">
						<ScoreReadings scores={scores} />
					</Field>
				) : null}
			</Screen>
		</>
	);
}

export function HwSessionDetailView({ id }: { id: string }) {
	const client = useClient();
	const { go } = useNav();
	const state = useAsync(
		() => client("/api/public/v2/sessions/:id", { params: { id } }),
		id,
	);
	const sessionScores = useSessionScores(id);
	const traceIds = state.data?.traces.map((trace) => trace.id) ?? [];
	const traceScores =
		useAsync(
			() => loadScores(client, { traceIds }),
			`${id}:${traceIds.join(",")}`,
		).data ?? [];
	if (state.error)
		return (
			<Module>
				<SignalState state="error" title="No signal" onRetry={state.reload}>
					{errorMessage(state.error)}
				</SignalState>
			</Module>
		);
	const session = state.data;
	if (!session)
		return (
			<Module>
				<SignalState state="loading" title="Loading" />
			</Module>
		);

	return (
		<AliasProvider aliases={session.aliases}>
			<div className="flex flex-col gap-2">
				<Module ears>
					<div className="flex flex-wrap items-center gap-x-5 gap-y-3">
						<h1 className="hw-brand text-title">Session</h1>
						<NamePlate className="min-w-48 flex-1">
							<span className="font-mono">
								<AliasText text={session.id} />
							</span>
						</NamePlate>
						<span>
							<CopyButton value={session} label="Copy JSON" />
						</span>
					</div>
					<SessionSummary session={session} open={go} />
					<ScoresPanel scores={sessionScores ?? []} className="mt-5" />
				</Module>

				<Module title="Conversation">
					<ol className="flex flex-col gap-4">
						{session.traces.map((trace, index) => {
							const scores = traceScores.filter(
								(score) => traceIdOf(score) === trace.id,
							);
							return (
								<li key={trace.id}>
									<Screen
										head={
											<>
												<span className="flex items-center gap-3">
													<Lcd
														value={String(index + 1)}
														cells={2}
														size={12}
														label={`Turn ${index + 1}`}
													/>
													<Button
														variant="link"
														className="text-body font-medium"
														onClick={() => go(["traces", trace.id])}
													>
														{trace.name ? (
															<AliasText text={trace.name} />
														) : (
															"Trace"
														)}
													</Button>
												</span>
												<div className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
													<LevelLed level={trace.level} />
													<ChipList
														items={trace.tags}
														onSelect={(tag) =>
															go(["traces"], { q: fieldQuery("tag", tag) })
														}
													/>
													<span className="text-dim text-meta whitespace-nowrap">
														{formatDateTime(trace.timestamp)}
													</span>
													<span className="text-meta whitespace-nowrap">
														{formatDuration(trace.latencyMs)}
													</span>
													<span className="text-cost text-meta whitespace-nowrap">
														{formatCost(trace.totalCost)}
													</span>
													<ScoreReadings
														scores={scores}
														detailed
														subjectOf={(score) => {
															const observationId = observationIdOf(score);
															return observationId ? (
																<Button
																	variant="link"
																	className="text-meta"
																	onClick={() =>
																		go(["traces", trace.id], {
																			obs: observationId,
																		})
																	}
																>
																	on observation {shortId(observationId)}
																</Button>
															) : null;
														}}
													/>
													<Button onClick={() => go(["traces", trace.id])}>
														Open <Icon name="next" />
													</Button>
												</div>
											</>
										}
										bodyClassName="grid grid-cols-1 gap-x-8 px-3 lg:grid-cols-2"
									>
										<IoView label="Input" value={trace.input} />
										<IoView label="Output" value={trace.output} />
									</Screen>
								</li>
							);
						})}
					</ol>
				</Module>
			</div>
		</AliasProvider>
	);
}
