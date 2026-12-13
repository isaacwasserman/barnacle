import { ArrowLeft, ExternalLink } from "lucide-react";
import { AliasProvider, AliasText } from "../components/alias.js";
import { LevelBadge, Tags } from "../components/badges.js";
import { Stat } from "../components/controls.js";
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
import { Card } from "../ui/card.js";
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
			className="-ml-2 w-fit"
			onClick={() => go(["sessions"])}
		>
			<ArrowLeft />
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
			<div className="flex flex-col gap-3">
				{back}
				<Skeleton className="h-24" />
				<Skeleton className="h-64" />
			</div>
		);
	}
	return (
		<AliasProvider aliases={session.aliases}>
			<div className="flex flex-col gap-3">
				{back}
				<div className="flex flex-col gap-1">
					<h2 className="text-lg font-semibold break-all">
						Session <AliasText text={session.id} />
					</h2>
					<div className="text-sm text-muted-foreground">
						{formatDateTime(session.firstSeen)} –{" "}
						{formatDateTime(session.lastSeen)}
						{session.userIds.map((userId, index) => (
							<span key={userId}>
								{index ? ", " : " · "}
								<AliasText text={userId} />
							</span>
						))}
					</div>
				</div>
				<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
					<Stat label="Traces" value={formatNumber(session.traceCount)} />
					<Stat label="Duration" value={formatDuration(session.durationMs)} />
					<Stat
						label="Tokens"
						value={formatNumber(session.totalTokens, true)}
					/>
					<Stat
						label="Cost"
						value={formatCost(session.totalCost)}
						hint={
							session.errorCount ? `${session.errorCount} errors` : undefined
						}
					/>
				</div>
				<ol className="flex flex-col gap-3">
					{session.traces.map((trace) => (
						<li key={trace.id}>
							<Card className="gap-3 px-4">
								<div className="flex flex-wrap items-center gap-2">
									<span className="font-medium">
										{trace.name ? <AliasText text={trace.name} /> : "Trace"}
									</span>
									<LevelBadge level={trace.level} />
									<Tags
										tags={trace.tags}
										onSelect={(tag) =>
											go(["traces"], { q: fieldQuery("tag", tag) })
										}
									/>
									<span className="ml-auto text-xs text-muted-foreground tabular-nums">
										{formatDateTime(trace.timestamp)} ·{" "}
										{formatDuration(trace.latencyMs)} ·{" "}
										{formatCost(trace.totalCost)}
									</span>
									<Button
										variant="outline"
										size="xs"
										onClick={() => go(["traces", trace.id])}
									>
										<ExternalLink />
										Open trace
									</Button>
								</div>
								<div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
									<IoView label="Input" value={trace.input} />
									<IoView label="Output" value={trace.output} />
								</div>
							</Card>
						</li>
					))}
				</ol>
			</div>
		</AliasProvider>
	);
}
