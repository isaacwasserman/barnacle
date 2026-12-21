import type { SessionDetail } from "@barnacle/core/client";
import type { ReactNode } from "react";
import { AliasProvider, AliasText } from "../../components/alias.js";
import { CopyButton } from "../../components/copy-button.js";
import { IoView } from "../../components/io-view.js";
import { errorMessage, useAsync, useClient } from "../../lib/api.js";
import {
	formatCost,
	formatDateTime,
	formatDuration,
	formatNumber,
} from "../../lib/format.js";
import { fieldQuery, useNav } from "../../lib/portal-state.js";
import { Lcd } from "../lcd.js";
import { Module } from "../module.js";
import {
	Field,
	LevelLed,
	NamePlate,
	Readout,
	Screen,
	SignalState,
	TagChips,
	segCost,
	segCount,
	segDuration,
} from "../parts.js";
import { PushButton } from "../switch.js";

/** The session's readouts and fields: `open` goes to a view they link to. */
export function SessionSummary({
	session,
	open,
	compact,
}: {
	session: SessionDetail;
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
						? "grid grid-cols-2 gap-x-4 gap-y-2 p-2 sm:grid-cols-4"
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
							<span className="hw-cost">{formatCost(session.totalCost)}</span>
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
									<button
										type="button"
										className="hw-glow-text"
										onClick={() =>
											open(["traces"], { q: fieldQuery("user", userId) })
										}
									>
										<AliasText text={userId} />
									</button>
								</span>
							))
						: "–"}
				</Field>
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
	const back = (
		<PushButton onClick={() => go(["sessions"])}>◀ Sessions</PushButton>
	);
	if (state.error)
		return (
			<Module meta={back}>
				<SignalState state="error" title="No signal" onRetry={state.reload}>
					{errorMessage(state.error)}
				</SignalState>
			</Module>
		);
	const session = state.data;
	if (!session)
		return (
			<Module meta={back}>
				<SignalState state="loading" title="Loading" />
			</Module>
		);

	return (
		<AliasProvider aliases={session.aliases}>
			<div className="flex flex-col gap-2">
				<Module ears>
					<div className="flex flex-wrap items-center gap-x-5 gap-y-3">
						{back}
						<h1 className="hw-brand text-2xl">Session</h1>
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
				</Module>

				<Module title="Conversation">
					<ol className="flex flex-col gap-4">
						{session.traces.map((trace, index) => (
							<li key={trace.id}>
								<Screen
									title={
										<span className="flex items-center gap-3">
											<Lcd
												value={String(index + 1)}
												cells={2}
												size={12}
												label={`Turn ${index + 1}`}
											/>
											<button
												type="button"
												className="hw-glow-text text-sm font-medium normal-case"
												onClick={() => go(["traces", trace.id])}
											>
												{trace.name ? <AliasText text={trace.name} /> : "Trace"}
											</button>
										</span>
									}
									meta={
										<>
											<LevelLed level={trace.level} />
											<TagChips
												tags={trace.tags}
												onSelect={(tag) =>
													go(["traces"], { q: fieldQuery("tag", tag) })
												}
											/>
											<span className="hw-glass-dim text-xs whitespace-nowrap">
												{formatDateTime(trace.timestamp)}
											</span>
											<span className="text-xs whitespace-nowrap">
												{formatDuration(trace.latencyMs)}
											</span>
											<span className="hw-cost text-xs whitespace-nowrap">
												{formatCost(trace.totalCost)}
											</span>
											<PushButton onClick={() => go(["traces", trace.id])}>
												Open ▶
											</PushButton>
										</>
									}
									bodyClassName="grid grid-cols-1 gap-x-8 px-3 lg:grid-cols-2"
								>
									<IoView label="Input" value={trace.input} />
									<IoView label="Output" value={trace.output} />
								</Screen>
							</li>
						))}
					</ol>
				</Module>
			</div>
		</AliasProvider>
	);
}
