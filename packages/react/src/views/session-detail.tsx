import { AliasProvider, AliasText } from "../components/alias.js";
import { LevelMark, Tags } from "../components/badges.js";
import { Figure, FigureStrip } from "../components/controls.js";
import { CopyButton } from "../components/copy-button.js";
import { Glyph } from "../components/glyph.js";
import { IoView } from "../components/io-view.js";
import { errorMessage, useAsync, useClient } from "../lib/api.js";
import {
	formatCost,
	formatDateTime,
	formatDuration,
	formatNumber,
} from "../lib/format.js";
import { fieldQuery, useNav } from "../portal.js";
import { Button } from "../ui/button.js";
import { ErrorState, Skeleton } from "../ui/feedback.js";

export function SessionDetailView({ id }: { id: string }) {
	const client = useClient();
	const { go } = useNav();
	const state = useAsync(
		() => client("/api/public/v2/sessions/:id", { params: { id } }),
		id,
	);
	const back = (
		<Button
			variant="ghost"
			size="sm"
			className="w-fit px-0"
			onClick={() => go(["sessions"])}
		>
			<Glyph name="left" />
			Sessions
		</Button>
	);
	if (state.error) {
		return (
			<div className="flex flex-col gap-3">
				{back}
				<ErrorState
					message={errorMessage(state.error)}
					onRetry={state.reload}
				/>
			</div>
		);
	}
	const session = state.data;
	if (!session) {
		return (
			<div className="flex flex-col gap-4">
				{back}
				<Skeleton className="h-24" />
				<Skeleton className="h-64" />
			</div>
		);
	}
	return (
		<AliasProvider aliases={session.aliases}>
			<div className="flex flex-col gap-4">
				<div className="flex flex-col gap-2">
					{back}
					<div className="flex flex-wrap items-center justify-between gap-3">
						<h1 className="text-[28px] leading-none font-semibold break-all">
							Session{" "}
							<span className="font-mono text-2xl">
								<AliasText text={session.id} />
							</span>
						</h1>
						<CopyButton value={session} label="Copy JSON" />
					</div>
				</div>
				<FigureStrip>
					<Figure
						label="Traces"
						size="hero"
						tone="text-volume"
						value={formatNumber(session.traceCount)}
					/>
					<Figure
						label="Errors"
						size="hero"
						tone={session.errorCount ? "text-error" : undefined}
						value={formatNumber(session.errorCount)}
					/>
					<Figure label="Duration" value={formatDuration(session.durationMs)} />
					<Figure
						label="Tokens"
						value={formatNumber(session.totalTokens, true)}
					/>
					<Figure
						label="Cost"
						tone="text-cost"
						value={formatCost(session.totalCost)}
					/>
					<Figure
						label="Active"
						size="medium"
						value={formatDateTime(session.firstSeen)}
						hint={`to ${formatDateTime(session.lastSeen)}`}
					/>
					{session.userIds.length ? (
						<Figure
							label={session.userIds.length === 1 ? "User" : "Users"}
							size="medium"
							value={session.userIds.map((userId, index) => (
								<span key={userId}>
									{index ? ", " : null}
									<AliasText text={userId} />
								</span>
							))}
						/>
					) : null}
				</FigureStrip>
				<ol className="flex flex-col">
					{session.traces.map((trace) => (
						<li key={trace.id} className="border-b border-line py-4">
							<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
								<button
									type="button"
									className="text-lg font-medium hover:text-volume"
									onClick={() => go(["traces", trace.id])}
								>
									{trace.name ? <AliasText text={trace.name} /> : "Trace"}
								</button>
								<LevelMark level={trace.level} />
								<Tags
									tags={trace.tags}
									onSelect={(tag) =>
										go(["traces"], { q: fieldQuery("tag", tag) })
									}
								/>
								<span className="ml-auto flex gap-5 text-sm text-ink-soft">
									<span>{formatDateTime(trace.timestamp)}</span>
									<span>{formatDuration(trace.latencyMs)}</span>
									<span className="text-cost">
										{formatCost(trace.totalCost)}
									</span>
								</span>
								<Button size="xs" onClick={() => go(["traces", trace.id])}>
									Open trace
									<Glyph name="right" />
								</Button>
							</div>
							<div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
								<IoView label="Input" value={trace.input} />
								<IoView label="Output" value={trace.output} />
							</div>
						</li>
					))}
				</ol>
			</div>
		</AliasProvider>
	);
}
