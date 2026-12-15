import type { Observation, TraceDetail } from "@barnacle/core/client";
import {
	type CSSProperties,
	type ReactNode,
	useMemo,
	useRef,
	useState,
} from "react";
import { AliasProvider, AliasText } from "../components/alias.js";
import { LevelMark, Tags, levelTone, typeLabel } from "../components/badges.js";
import { CopyButton } from "../components/copy-button.js";
import { Glyph } from "../components/glyph.js";
import { IoView } from "../components/io-view.js";
import { ResizeHandle, useStoredWidth } from "../components/resize-handle.js";
import { errorMessage, statusOf, useAsync, useClient } from "../lib/api.js";
import {
	formatCost,
	formatDateTime,
	formatDuration,
	formatNumber,
	formatTick,
	shortId,
} from "../lib/format.js";
import { type TreeNode, buildTree } from "../lib/tree.js";
import { cn } from "../lib/utils.js";
import { fieldQuery, useNav } from "../portal.js";
import { Button } from "../ui/button.js";
import { EmptyState, ErrorState, Skeleton } from "../ui/feedback.js";

const ROOT = "__trace__";
const COLUMNS =
	"grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_56px] gap-x-3 md:grid-cols-[minmax(150px,240px)_88px_minmax(0,1fr)_76px]";
const COMPACT_AFTER = 20;

const ROW_SIZES = {
	normal: {
		row: "h-12",
		bar: "top-[18px]",
		glyph: "top-[17px]",
		elbow: "top-[22px]",
		stem: "h-6",
	},
	compact: {
		row: "h-9",
		bar: "top-3",
		glyph: "top-[11px]",
		elbow: "top-4",
		stem: "h-[18px]",
	},
};
type RowSize = (typeof ROW_SIZES)["normal"];

function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex min-w-0 flex-col">
			<span className="text-xs text-dim">{label}</span>
			<span className="truncate text-sm">{children}</span>
		</div>
	);
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex flex-col gap-1.5 border-line py-3.5 sm:px-6 sm:first:pl-0 sm:not-last:border-r lg:border-r">
			<span className="text-[13px] text-dim">{label}</span>
			<span className="flex flex-wrap items-baseline text-2xl font-medium sm:flex-nowrap sm:whitespace-nowrap">
				{children}
			</span>
		</div>
	);
}

/** The time from the trace start to the first token of the first generation, or null without streamed generations. */
function traceTtft(trace: TraceDetail): number | null {
	const start = Date.parse(trace.timestamp);
	const firsts = trace.observations
		.filter((o) => o.type === "GENERATION" && o.timeToFirstTokenMs !== null)
		.map((o) => Date.parse(o.startTime) + (o.timeToFirstTokenMs as number));
	return firsts.length ? Math.max(0, Math.min(...firsts) - start) : null;
}

function KeyValue({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex min-w-0 flex-col gap-0.5">
			<span className="text-[13px] text-dim">{label}</span>
			<span className="text-[15px] break-words">{children}</span>
		</div>
	);
}

/** Picks a round tick step that gives about five ticks across `span` ms. */
function tickStep(span: number) {
	const raw = span / 5;
	const power = 10 ** Math.floor(Math.log10(raw));
	const step = [1, 2, 5, 10].find((m) => m * power >= raw) ?? 10;
	return step * power;
}

type Row = { node: TreeNode; rails: boolean[]; last: boolean };

/** Flattens the tree and records, for each depth, if a tree line passes the row. */
function treeRows(roots: TreeNode[], collapsed: Set<string>): Row[] {
	const rows: Row[] = [];
	const walk = (list: TreeNode[], rails: boolean[]) =>
		list.forEach((node, i) => {
			const last = i === list.length - 1;
			rows.push({ node, rails, last });
			if (!collapsed.has(node.observation.id))
				walk(node.children, [...rails, !last]);
		});
	walk(roots, []);
	return rows;
}

/** The tree lines left of a name: one 18px column for each depth. */
function Rails({
	rails,
	last,
	size,
}: { rails: boolean[]; last: boolean; size: RowSize }) {
	return (
		<>
			{rails.map((pass, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: one column per depth
				<span key={i} className="relative w-[18px] shrink-0 self-stretch">
					{pass ? (
						<span className="absolute inset-y-0 left-[7px] border-l-2 border-faint" />
					) : null}
				</span>
			))}
			<span className="relative w-[18px] shrink-0 self-stretch">
				<span
					className={cn(
						"absolute top-0 left-[7px] border-l-2 border-faint",
						last ? size.stem : "bottom-0",
					)}
				/>
				<span
					className={cn(
						"absolute left-[7px] w-[11px] border-t-2 border-faint",
						size.elbow,
					)}
				/>
			</span>
		</>
	);
}

function Waterfall({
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
	const rows = treeRows(roots, collapsed);
	const size =
		trace.observations.length > COMPACT_AFTER
			? ROW_SIZES.compact
			: ROW_SIZES.normal;
	const start = Date.parse(trace.timestamp);
	const end = Math.max(
		start + 1,
		...trace.observations.map((o) => Date.parse(o.endTime ?? o.startTime)),
		trace.endTime ? Date.parse(trace.endTime) : start,
	);
	const span = end - start;
	const step = tickStep(span);
	const ticks = Array.from(
		{ length: Math.floor(span / step) + 1 },
		(_, i) => i * step,
	);
	const pct = (ms: number) => `${Math.min(100, (ms / span) * 100)}%`;
	const toggle = (id: string) =>
		setCollapsed((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	const gridLines = (
		<span className="pointer-events-none absolute inset-0" aria-hidden>
			{ticks.map((t) => (
				<span
					key={t}
					className="absolute inset-y-0 border-l border-off"
					style={{ left: pct(t) }}
				/>
			))}
		</span>
	);

	return (
		<div className="flex flex-col text-sm">
			<div
				className={cn(
					COLUMNS,
					"h-8 items-end border-b-2 border-line px-2 pb-1.5 text-[13px] text-dim",
				)}
			>
				<span>Observation</span>
				<span className="hidden md:block">Type</span>
				<span className="relative h-4" aria-hidden>
					{ticks.map((t, i) => (
						<span
							key={t}
							className={cn(
								"absolute text-xs whitespace-nowrap",
								i > 0 && "-translate-x-1/2",
								i % 2 === 1 && "hidden md:block",
							)}
							style={{ left: pct(t) }}
						>
							{formatTick(t, step)}
						</span>
					))}
				</span>
				<span className="text-right">Duration</span>
			</div>
			<ul aria-label="Observations">
				<li
					className={cn(
						COLUMNS,
						"relative border-b border-line px-2",
						size.row,
						selected === ROOT && "frame frame-ink z-10 bg-raise",
					)}
				>
					<button
						type="button"
						aria-current={selected === ROOT ? "true" : undefined}
						data-observation={ROOT}
						onClick={() => onSelect(ROOT)}
						className="truncate text-left font-medium hover:text-volume"
					>
						{trace.name ? <AliasText text={trace.name} /> : "Trace"}
					</button>
					<span className="hidden self-center text-[13px] text-dim md:block">
						Trace
					</span>
					<span className="relative">
						{gridLines}
						<span
							className={cn(
								"blocks absolute left-0 h-3 w-full text-line-strong",
								size.bar,
							)}
						/>
					</span>
					<span className="self-center text-right text-ink-soft">
						{formatDuration(trace.latencyMs)}
					</span>
				</li>
				{rows.map(({ node, rails, last }) => {
					const o = node.observation;
					const from = Date.parse(o.startTime) - start;
					const to = o.endTime ? Date.parse(o.endTime) - start : from;
					const firstToken =
						o.timeToFirstTokenMs !== null && o.timeToFirstTokenMs > 0
							? Math.min(o.timeToFirstTokenMs, to - from)
							: 0;
					const isOn = selected === o.id;
					const instant = to <= from;
					const tone =
						levelTone(o.level) ?? (isOn ? "text-ink" : "text-ink-soft");
					const notice =
						o.statusMessage && (o.level === "ERROR" || o.level === "WARNING");
					return (
						<li
							key={o.id}
							className={cn(
								COLUMNS,
								"relative border-b border-line px-2",
								isOn && "frame frame-ink z-10 bg-raise",
							)}
						>
							<span className={cn("flex min-w-0 items-stretch", size.row)}>
								<Rails rails={rails} last={last} size={size} />
								{node.children.length ? (
									<button
										type="button"
										aria-label={
											collapsed.has(o.id)
												? `Expand ${o.name}`
												: `Collapse ${o.name}`
										}
										aria-expanded={!collapsed.has(o.id)}
										onClick={() => toggle(o.id)}
										className="flex w-4 shrink-0 items-center justify-center text-dim hover:text-ink"
									>
										<Glyph
											name={collapsed.has(o.id) ? "right" : "down"}
											size={1.5}
										/>
									</button>
								) : null}
								<button
									type="button"
									aria-current={isOn ? "true" : undefined}
									data-observation={o.id}
									onClick={() => onSelect(o.id)}
									className="flex min-w-0 flex-1 items-center gap-2 pl-1.5 text-left font-medium hover:text-volume"
								>
									<span className="truncate">{o.name ?? shortId(o.id)}</span>
									{o.level === "ERROR" || o.level === "WARNING" ? (
										<Glyph
											name={o.level === "ERROR" ? "error" : "warning"}
											className={levelTone(o.level) ?? undefined}
											label={o.level === "ERROR" ? "Error" : "Warning"}
										/>
									) : null}
								</button>
							</span>
							<span
								className={cn(
									"hidden items-center text-[13px] text-dim md:flex",
									size.row,
								)}
							>
								{typeLabel(o.type)}
							</span>
							<span className={cn("relative", size.row)}>
								{gridLines}
								{instant ? (
									<Glyph
										name="event"
										className={cn(
											"absolute -translate-x-[7px]",
											size.glyph,
											tone,
										)}
									/>
								) : (
									<>
										{firstToken ? (
											<span
												className={cn(
													"blocks absolute h-3 text-line-strong",
													size.bar,
												)}
												style={{ left: pct(from), width: pct(firstToken) }}
											/>
										) : null}
										<span
											className={cn("blocks absolute h-3", size.bar, tone)}
											style={{
												left: pct(from + firstToken),
												width: `max(${pct(to - from - firstToken)}, 4px)`,
											}}
										/>
									</>
								)}
							</span>
							<span
								className={cn(
									"flex items-center justify-end whitespace-nowrap text-ink-soft",
									size.row,
								)}
							>
								{instant
									? `at ${formatDuration(from)}`
									: formatDuration(o.latencyMs)}
							</span>
							{notice ? (
								<span
									className={cn(
										"col-span-full -mt-2 flex items-center gap-2 pb-2.5 text-[13px]",
										levelTone(o.level),
									)}
									style={{ paddingLeft: (rails.length + 1) * 18 + 6 }}
								>
									{o.statusMessage}
								</span>
							) : null}
						</li>
					);
				})}
			</ul>
		</div>
	);
}

function TimingBar({ observation: o }: { observation: Observation }) {
	if (!o.latencyMs || o.timeToFirstTokenMs === null) return null;
	const wait = Math.min(o.timeToFirstTokenMs, o.latencyMs);
	return (
		<div className="flex flex-col gap-1.5 py-3.5">
			<div className="flex h-3 gap-0.5" aria-hidden>
				<span
					className="blocks text-line-strong"
					style={{ width: `${(wait / o.latencyMs) * 100}%` }}
				/>
				<span className="blocks flex-1 text-ink-soft" />
			</div>
			<div className="flex justify-between text-xs text-dim">
				<span>Waiting {formatDuration(wait)}</span>
				<span>Streaming {formatDuration(o.latencyMs - wait)}</span>
			</div>
		</div>
	);
}

/** Usage keys of cache reads, as Langfuse SDKs and Barnacle ingestion name them. */
const CACHE_READ_KEYS = [
	"input_cache_read",
	"cache_read_input_tokens",
	"input_cached_tokens",
];

function cachedTokens(usage: Observation["usageDetails"]): number {
	const key = CACHE_READ_KEYS.find((k) => usage?.[k] !== undefined);
	return key ? (usage?.[key] ?? 0) : 0;
}

function ObservationPanel({ observation: o }: { observation: Observation }) {
	const params = o.modelParameters
		? Object.entries(o.modelParameters)
				.map(
					([key, value]) =>
						`${key} ${typeof value === "object" ? JSON.stringify(value) : String(value)}`,
				)
				.join(", ")
		: null;
	const cached = cachedTokens(o.usageDetails);
	const tokens = o.totalTokens
		? `${formatNumber(o.inputTokens)} in${cached ? ` (${formatNumber(cached)} cached)` : ""}, ${formatNumber(o.outputTokens)} out`
		: null;
	return (
		<div className="flex flex-col">
			<div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
				<h3 className="text-[22px] font-semibold break-all">{o.name}</h3>
				<span className="text-[13px] text-dim">{typeLabel(o.type)}</span>
				<LevelMark level={o.level} />
				<span className="ml-auto font-mono text-xs text-faint">
					{shortId(o.id)}
				</span>
				<CopyButton value={o} label="Copy JSON" />
			</div>
			<div className="grid grid-cols-2 gap-x-5 gap-y-3.5 border-b border-line py-4 sm:grid-cols-3">
				{o.model ? <KeyValue label="Model">{o.model}</KeyValue> : null}
				{params ? (
					<KeyValue label="Parameters">
						<span className="font-mono text-[13px]">{params}</span>
					</KeyValue>
				) : null}
				{o.totalCost !== null ? (
					<KeyValue label="Cost">
						<span className="text-cost">{formatCost(o.totalCost)}</span>
					</KeyValue>
				) : null}
				{tokens ? <KeyValue label="Tokens">{tokens}</KeyValue> : null}
				<KeyValue label="Duration">{formatDuration(o.latencyMs)}</KeyValue>
				{o.timeToFirstTokenMs !== null ? (
					<KeyValue label="TTFT">
						{formatDuration(o.timeToFirstTokenMs)}
					</KeyValue>
				) : null}
				<KeyValue label="Start">{formatDateTime(o.startTime)}</KeyValue>
				{o.promptName ? (
					<KeyValue label="Prompt">
						{o.promptName}
						{o.promptVersion !== null ? `, version ${o.promptVersion}` : ""}
					</KeyValue>
				) : null}
				{o.version ? <KeyValue label="Version">{o.version}</KeyValue> : null}
			</div>
			{o.statusMessage ? (
				<div
					className={cn(
						"flex items-start gap-2 border-b border-line py-3.5 text-sm",
						levelTone(o.level) ?? "text-ink-soft",
					)}
				>
					{o.statusMessage}
				</div>
			) : null}
			<div className="flex flex-col divide-y divide-line">
				<TimingBar observation={o} />
				{o.type === "GENERATION" ? (
					<>
						<IoView label="Output" value={o.output} />
						<IoView label="Input" value={o.input} />
					</>
				) : (
					<>
						<IoView label="Input" value={o.input} />
						<IoView label="Output" value={o.output} />
					</>
				)}
				{o.usageDetails || o.costDetails ? (
					<IoView
						label="Usage and cost"
						value={{ usage: o.usageDetails, cost: o.costDetails }}
					/>
				) : null}
				{o.metadata ? <IoView label="Metadata" value={o.metadata} /> : null}
			</div>
		</div>
	);
}

function TracePanel({ trace }: { trace: TraceDetail }) {
	return (
		<div className="flex flex-col">
			<div className="flex items-baseline gap-3 border-b border-line pb-3">
				<h3 className="text-[22px] font-semibold break-all">
					{trace.name ? <AliasText text={trace.name} /> : "Trace"}
				</h3>
				<span className="text-[13px] text-dim">Trace input and output</span>
				<span className="ml-auto">
					<CopyButton value={trace} label="Copy JSON" />
				</span>
			</div>
			<div className="flex flex-col divide-y divide-line">
				<IoView label="Input" value={trace.input} />
				<IoView label="Output" value={trace.output} />
				{trace.metadata ? (
					<IoView label="Metadata" value={trace.metadata} />
				) : null}
			</div>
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
	const split = useRef<HTMLDivElement>(null);
	const panel = useStoredWidth("barnacle-inspector-width", 420);
	const select = (obs: string) =>
		go(["traces", id], { obs: obs === ROOT ? null : obs }, true);
	const back = (
		<Button
			variant="ghost"
			size="sm"
			className="w-fit px-0"
			onClick={() => go(["traces"])}
		>
			<Glyph name="left" />
			Traces
		</Button>
	);

	if (state.error) {
		return (
			<div className="flex flex-col gap-3">
				{back}
				{statusOf(state.error) === 404 ? (
					<EmptyState title="Trace not found">
						It may still be arriving. Spans can take a few seconds to show.
					</EmptyState>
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
			<div className="flex flex-col gap-4">
				{back}
				<Skeleton className="h-24" />
				<Skeleton className="h-96" />
			</div>
		);
	}
	const observation = trace.observations.find((o) => o.id === selected);
	const ttft = traceTtft(trace);

	return (
		<AliasProvider aliases={trace.aliases}>
			<div className="flex flex-1 flex-col">
				<div className="flex flex-wrap items-center gap-x-4 gap-y-1">
					{back}
					<h1 className="text-[28px] leading-tight font-semibold break-all">
						{trace.name ? <AliasText text={trace.name} /> : "Trace"}
					</h1>
					<LevelMark level={trace.level} />
				</div>
				<section className="mt-3 flex flex-col border-y-2 border-line lg:flex-row">
					<div className="grid grid-cols-2 gap-x-6 sm:flex sm:gap-x-0">
						<Stat label="Duration">{formatDuration(trace.latencyMs)}</Stat>
						{ttft !== null ? (
							<Stat label="TTFT">{formatDuration(ttft)}</Stat>
						) : null}
						<Stat label="Cost">
							<span className="text-cost">{formatCost(trace.totalCost)}</span>
						</Stat>
						<Stat label="Tokens">
							{formatNumber(trace.inputTokens)}
							<span className="mx-1.5 text-sm font-normal text-dim">in</span>
							{formatNumber(trace.outputTokens)}
							<span className="ml-1.5 text-sm font-normal text-dim">out</span>
						</Stat>
					</div>
					<div className="grid min-w-0 flex-1 grid-cols-2 content-center gap-x-6 gap-y-2 border-t border-line py-3 md:grid-cols-4 lg:grid-cols-2 lg:border-t-0 lg:pl-7 xl:grid-cols-4">
						<Fact label="Start">{formatDateTime(trace.timestamp)}</Fact>
						<Fact label="Environment">{trace.environment}</Fact>
						<Fact label="User">
							{trace.userId ? (
								<button
									type="button"
									className="text-volume hover:underline"
									onClick={() =>
										go(["traces"], {
											q: fieldQuery("user", trace.userId as string),
										})
									}
								>
									<AliasText text={trace.userId} />
								</button>
							) : (
								"–"
							)}
						</Fact>
						<Fact label="Session">
							{trace.sessionId ? (
								<button
									type="button"
									className="text-volume hover:underline"
									onClick={() => go(["sessions", trace.sessionId as string])}
								>
									<AliasText text={trace.sessionId} />
								</button>
							) : (
								"–"
							)}
						</Fact>
						<Fact label="Trace id">
							<span className="font-mono text-[13px]">{trace.id}</span>
						</Fact>
						{trace.release ? (
							<Fact label="Release">{trace.release}</Fact>
						) : null}
						{trace.version ? (
							<Fact label="Version">{trace.version}</Fact>
						) : null}
						{trace.tags.length ? (
							<Fact label="Tags">
								<Tags
									tags={trace.tags}
									onSelect={(tag) =>
										go(["traces"], { q: fieldQuery("tag", tag) })
									}
								/>
							</Fact>
						) : null}
					</div>
				</section>
				<div
					ref={split}
					className="grid flex-1 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_16px_var(--inspector-width)]"
					style={
						{
							"--inspector-width": `max(320px, min(${panel.width}px, calc(100% - 576px)))`,
						} as CSSProperties
					}
				>
					<div className="overflow-x-auto px-0.5 pt-4 xl:max-h-screen xl:overflow-y-auto xl:pr-3">
						<Waterfall
							trace={trace}
							selected={observation ? observation.id : ROOT}
							onSelect={select}
						/>
					</div>
					<ResizeHandle
						container={split}
						width={panel.width}
						min={320}
						minRest={560}
						onChange={panel.setWidth}
						onCommit={panel.commit}
						onReset={panel.reset}
						label="Resize the details panel"
					/>
					<div className="min-w-0 pt-5 xl:max-h-screen xl:overflow-y-auto xl:pr-0.5 xl:pl-4">
						{observation ? (
							<ObservationPanel observation={observation} />
						) : (
							<TracePanel trace={trace} />
						)}
					</div>
				</div>
			</div>
		</AliasProvider>
	);
}
