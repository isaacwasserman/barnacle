import type { Observation, TraceDetail } from "@barnacle/core/client";
import {
	ArrowLeft,
	ChevronRight,
	Clock,
	Coins,
	Hash,
	MessagesSquare,
	User,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { AliasProvider, AliasText } from "../components/alias.js";
import {
	LevelBadge,
	Tags,
	TypeBadge,
	TypeIcon,
	typeStyle,
} from "../components/badges.js";
import { IoView } from "../components/io-view.js";
import { errorMessage, statusOf, useAsync, useClient } from "../lib/api.js";
import {
	formatCost,
	formatDateTime,
	formatDuration,
	formatNumber,
} from "../lib/format.js";
import { buildTree, flattenTree } from "../lib/tree.js";
import { cn } from "../lib/utils.js";
import { fieldQuery, useNav } from "../portal.js";
import { Badge } from "../ui/badge.js";
import { Button } from "../ui/button.js";
import { Card } from "../ui/card.js";
import { EmptyState, ErrorState, Skeleton } from "../ui/feedback.js";

function Meta({
	icon,
	label,
	children,
}: { icon?: ReactNode; label: string; children: ReactNode }) {
	return (
		<div className="flex min-w-0 items-center gap-1.5 text-sm">
			{icon}
			<span className="text-muted-foreground">{label}</span>
			<span className="min-w-0 truncate">{children}</span>
		</div>
	);
}

function UsageLine({
	item,
}: {
	item: {
		inputTokens: number;
		outputTokens: number;
		totalTokens: number;
		totalCost: number | null;
	};
}) {
	if (!item.totalTokens && item.totalCost === null) return null;
	return (
		<span className="text-xs text-muted-foreground tabular-nums">
			{item.totalTokens
				? `${formatNumber(item.inputTokens)} → ${formatNumber(item.outputTokens)} (Σ ${formatNumber(item.totalTokens)})`
				: null}
			{item.totalTokens && item.totalCost !== null ? " · " : null}
			{item.totalCost !== null ? formatCost(item.totalCost) : null}
		</span>
	);
}

const ROOT = "__trace__";

function TreePanel({
	trace,
	selected,
	onSelect,
}: {
	trace: TraceDetail;
	selected: string;
	onSelect: (id: string) => void;
}) {
	const roots = useMemo(
		() => buildTree(trace.observations),
		[trace.observations],
	);
	const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
	const rows = flattenTree(roots, collapsed);
	const start = Date.parse(trace.timestamp);
	const end = Math.max(
		start + 1,
		...trace.observations.map((o) => Date.parse(o.endTime ?? o.startTime)),
		trace.endTime ? Date.parse(trace.endTime) : start,
	);
	const span = end - start;
	const toggle = (id: string) =>
		setCollapsed((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});

	return (
		<ul className="flex flex-col text-sm" aria-label="Observations">
			<li>
				<button
					type="button"
					aria-current={selected === ROOT ? "true" : undefined}
					data-observation={ROOT}
					onClick={() => onSelect(ROOT)}
					className={cn(
						"flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted/60",
						selected === ROOT && "bg-muted",
					)}
				>
					<Hash className="size-3.5 text-muted-foreground" aria-hidden />
					<span className="flex-1 truncate font-medium">
						{trace.name ? <AliasText text={trace.name} /> : "Trace"}
					</span>
					<span className="text-xs text-muted-foreground tabular-nums">
						{formatDuration(trace.latencyMs)}
					</span>
				</button>
			</li>
			{rows.map(({ observation: o, children, depth }) => {
				const left = ((Date.parse(o.startTime) - start) / span) * 100;
				const width = o.endTime
					? ((Date.parse(o.endTime) - Date.parse(o.startTime)) / span) * 100
					: 0;
				return (
					<li
						key={o.id}
						className={cn(
							"relative flex items-start rounded-md hover:bg-muted/60",
							selected === o.id && "bg-muted",
						)}
					>
						<span
							className="flex shrink-0 py-1.5 pl-2"
							style={{ paddingLeft: depth * 14 + 8 }}
						>
							{children.length ? (
								<button
									type="button"
									aria-label={
										collapsed.has(o.id)
											? `Expand ${o.name}`
											: `Collapse ${o.name}`
									}
									aria-expanded={!collapsed.has(o.id)}
									onClick={() => toggle(o.id)}
									className="text-muted-foreground hover:text-foreground"
								>
									<ChevronRight
										className={cn(
											"size-3.5 transition-transform",
											!collapsed.has(o.id) && "rotate-90",
										)}
									/>
								</button>
							) : (
								<span className="w-3.5" />
							)}
						</span>
						<button
							type="button"
							aria-current={selected === o.id ? "true" : undefined}
							data-observation={o.id}
							onClick={() => onSelect(o.id)}
							className="flex min-w-0 flex-1 flex-col gap-1 rounded-md py-1.5 pr-2 pl-1.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
						>
							<span className="flex w-full items-center gap-1.5">
								<TypeIcon type={o.type} />
								<span className="min-w-0 flex-1 truncate">{o.name}</span>
								<LevelBadge level={o.level} />
								<span className="text-xs text-muted-foreground tabular-nums">
									{formatDuration(o.latencyMs)}
								</span>
							</span>
							<span
								className="relative block h-1.5 w-full rounded-full bg-muted"
								aria-hidden
							>
								<span
									className={cn(
										"absolute inset-y-0 rounded-full",
										typeStyle(o.type).bar,
									)}
									style={{
										left: `${Math.min(left, 99.5)}%`,
										width: `max(${width}%, 3px)`,
									}}
								/>
							</span>
						</button>
					</li>
				);
			})}
		</ul>
	);
}

function ObservationPanel({ observation: o }: { observation: Observation }) {
	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-col gap-2">
				<div className="flex flex-wrap items-center gap-2">
					<TypeBadge type={o.type} />
					<h3 className="text-base font-semibold break-all">{o.name}</h3>
					<LevelBadge level={o.level} />
				</div>
				<div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
					<Meta label="Start">{formatDateTime(o.startTime)}</Meta>
					<Meta label="Latency">{formatDuration(o.latencyMs)}</Meta>
					{o.timeToFirstTokenMs !== null ? (
						<Meta label="First token">
							{formatDuration(o.timeToFirstTokenMs)}
						</Meta>
					) : null}
					{o.model ? <Meta label="Model">{o.model}</Meta> : null}
					{o.promptName ? (
						<Meta label="Prompt">
							{o.promptName}
							{o.promptVersion !== null ? ` v${o.promptVersion}` : ""}
						</Meta>
					) : null}
					{o.version ? <Meta label="Version">{o.version}</Meta> : null}
					<Meta label="Id">
						<code className="text-xs">{o.id}</code>
					</Meta>
				</div>
				<UsageLine item={o} />
				{o.modelParameters ? (
					<div className="flex flex-wrap gap-1">
						{Object.entries(o.modelParameters).map(([key, value]) => (
							<Badge key={key} variant="outline" className="font-normal">
								{key}:{" "}
								{typeof value === "object"
									? JSON.stringify(value)
									: String(value)}
							</Badge>
						))}
					</div>
				) : null}
				{o.statusMessage ? (
					<div className="rounded-md bg-status-error-surface px-3 py-2 text-sm text-status-error">
						{o.statusMessage}
					</div>
				) : null}
			</div>
			<IoView label="Input" value={o.input} />
			<IoView label="Output" value={o.output} />
			{o.usageDetails || o.costDetails ? (
				<IoView
					label="Usage and cost"
					value={{ usage: o.usageDetails, cost: o.costDetails }}
				/>
			) : null}
			{o.metadata ? <IoView label="Metadata" value={o.metadata} /> : null}
		</div>
	);
}

function TracePanel({ trace }: { trace: TraceDetail }) {
	return (
		<div className="flex flex-col gap-4">
			<IoView label="Input" value={trace.input} />
			<IoView label="Output" value={trace.output} />
			{trace.metadata ? (
				<IoView label="Metadata" value={trace.metadata} />
			) : null}
		</div>
	);
}

export function TraceDetailView({ id }: { id: string }) {
	const client = useClient();
	const { route, go } = useNav();
	const state = useAsync(
		() => client("/api/public/v2/traces/:id", { params: { id } }),
		id,
	);
	const selected = route.params.get("obs") ?? ROOT;
	const select = (obs: string) =>
		go(["traces", id], { obs: obs === ROOT ? null : obs }, true);
	const back = (
		<Button
			variant="ghost"
			size="sm"
			className="-ml-2 w-fit"
			onClick={() => go(["traces"])}
		>
			<ArrowLeft />
			Traces
		</Button>
	);

	if (state.error) {
		return (
			<div className="flex flex-col gap-3">
				{back}
				{statusOf(state.error) === 404 ? (
					<Card>
						<EmptyState title="Trace not found">
							It may still be arriving. Spans can take a few seconds to show.
						</EmptyState>
					</Card>
				) : (
					<ErrorState
						message={errorMessage(state.error)}
						onRetry={state.reload}
					/>
				)}
			</div>
		);
	}
	const trace = state.data;
	if (!trace) {
		return (
			<div className="flex flex-col gap-3">
				{back}
				<Skeleton className="h-20" />
				<Skeleton className="h-96" />
			</div>
		);
	}
	const observation = trace.observations.find((o) => o.id === selected);

	return (
		<AliasProvider aliases={trace.aliases}>
			<div className="flex flex-col gap-3">
				{back}
				<Card className="gap-3 px-4">
					<div className="flex flex-wrap items-center gap-2">
						<h2 className="text-lg font-semibold break-all">
							{trace.name ? <AliasText text={trace.name} /> : "Trace"}
						</h2>
						<LevelBadge level={trace.level} />
						<Badge variant="outline" className="font-normal">
							{trace.environment}
						</Badge>
						<Tags
							tags={trace.tags}
							onSelect={(tag) => go(["traces"], { q: fieldQuery("tag", tag) })}
						/>
					</div>
					<div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
						<Meta
							icon={<Clock className="size-3.5 text-muted-foreground" />}
							label="Start"
						>
							{formatDateTime(trace.timestamp)}
						</Meta>
						<Meta label="Latency">{formatDuration(trace.latencyMs)}</Meta>
						<Meta
							icon={<Coins className="size-3.5 text-muted-foreground" />}
							label="Cost"
						>
							{formatCost(trace.totalCost)}
						</Meta>
						<Meta label="Tokens">
							{formatNumber(trace.inputTokens)} →{" "}
							{formatNumber(trace.outputTokens)}
						</Meta>
						{trace.userId ? (
							<Meta
								icon={<User className="size-3.5 text-muted-foreground" />}
								label="User"
							>
								<button
									type="button"
									className="hover:underline"
									onClick={() =>
										go(["traces"], {
											q: fieldQuery("user", trace.userId as string),
										})
									}
								>
									<AliasText text={trace.userId} />
								</button>
							</Meta>
						) : null}
						{trace.sessionId ? (
							<Meta
								icon={
									<MessagesSquare className="size-3.5 text-muted-foreground" />
								}
								label="Session"
							>
								<button
									type="button"
									className="hover:underline"
									onClick={() => go(["sessions", trace.sessionId as string])}
								>
									<AliasText text={trace.sessionId} />
								</button>
							</Meta>
						) : null}
						{trace.release ? (
							<Meta label="Release">{trace.release}</Meta>
						) : null}
						{trace.version ? (
							<Meta label="Version">{trace.version}</Meta>
						) : null}
						<Meta label="Id">
							<code className="text-xs">{trace.id}</code>
						</Meta>
					</div>
				</Card>
				<div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(280px,2fr)_3fr]">
					<Card className="max-h-[75vh] overflow-y-auto px-2 py-2">
						<TreePanel
							trace={trace}
							selected={observation ? observation.id : ROOT}
							onSelect={select}
						/>
					</Card>
					<Card className="max-h-[75vh] overflow-y-auto px-4">
						{observation ? (
							<ObservationPanel observation={observation} />
						) : (
							<TracePanel trace={trace} />
						)}
					</Card>
				</div>
			</div>
		</AliasProvider>
	);
}
