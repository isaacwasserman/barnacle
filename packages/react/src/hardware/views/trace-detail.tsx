import type { Observation, TraceDetail } from "@barnacle/core/client";
import {
	type CSSProperties,
	type PointerEvent,
	type ReactNode,
	useMemo,
	useRef,
	useState,
} from "react";
import { AliasProvider, AliasText } from "../../components/alias.js";
import { typeLabel } from "../../components/badges.js";
import { CopyButton } from "../../components/copy-button.js";
import { IoView } from "../../components/io-view.js";
import {
	ResizeHandle,
	useStoredWidth,
} from "../../components/resize-handle.js";
import { errorMessage, statusOf, useAsync, useClient } from "../../lib/api.js";
import {
	formatCost,
	formatDateTime,
	formatDuration,
	formatNumber,
	formatTick,
	shortId,
} from "../../lib/format.js";
import { fieldQuery, useNav } from "../../lib/portal-state.js";
import { cachedTokens, tickStep, traceTtft } from "../../lib/trace.js";
import { type TreeNode, buildTree, flattenTree } from "../../lib/tree.js";
import { cn } from "../../lib/utils.js";
import { Lcd } from "../lcd.js";
import { Module } from "../module.js";
import {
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

const ROOT = "__trace__";
const TRACK = 30;
const HEADER = 260;
const HEADER_MIN = 160;
const HEADER_MAX = 520;

/** A DAW-style clock: minutes, seconds, and milliseconds. */
function clock(ms: number) {
	const total = Math.max(0, Math.round(ms));
	const minutes = Math.floor(total / 60_000);
	const seconds = Math.floor((total % 60_000) / 1000);
	const millis = total % 1000;
	return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

/**
 * The last fold or unfold, for its drawer motion. `beat` alternates, so the
 * same CSS animation starts again on the next toggle.
 */
type Motion = {
	id: string;
	closing: boolean;
	beat: "a" | "b";
	opening: Set<string>;
};

function hiddenRows(roots: TreeNode[], collapsed: Set<string>) {
	const out = new Set<string>();
	const hide = (nodes: TreeNode[]) => {
		for (const n of nodes) {
			out.add(n.observation.id);
			hide(n.children);
		}
	};
	const walk = (nodes: TreeNode[]) => {
		for (const n of nodes) {
			if (collapsed.has(n.observation.id)) hide(n.children);
			else walk(n.children);
		}
	};
	walk(roots);
	return out;
}

const CLIP_KIND: Record<string, string> = {
	GENERATION: "gen",
	TOOL: "tool",
	EVENT: "event",
	AGENT: "agent",
	RETRIEVER: "tool",
	EMBEDDING: "gen",
};

/**
 * The trace as an arrangement: one track per observation, each span a clip on
 * a shared timeline. Point at the timeline to move the playhead and read the
 * time at the cursor.
 */
function Arrangement({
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
	const [cursor, setCursor] = useState<number | null>(null);
	const nodes = flattenTree(roots, new Set());
	const hidden = useMemo(
		() => hiddenRows(roots, collapsed),
		[roots, collapsed],
	);
	const [motion, setMotion] = useState<Motion | null>(null);
	const header = useStoredWidth("barnacle-track-header", HEADER);
	const headerWidth = Math.min(HEADER_MAX, Math.max(HEADER_MIN, header.width));
	const columns = `${headerWidth}px minmax(0,1fr) 72px`;
	const area = useRef<HTMLDivElement>(null);
	const [resizing, setResizing] = useState(false);
	const headerFrom = (clientX: number) => {
		const left = area.current?.getBoundingClientRect().left ?? 0;
		return Math.round(
			Math.min(HEADER_MAX, Math.max(HEADER_MIN, clientX - left)),
		);
	};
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
	const toggle = (id: string) => {
		const next = new Set(collapsed);
		const closing = !next.has(id);
		if (closing) next.add(id);
		else next.delete(id);
		const after = hiddenRows(roots, next);
		setCollapsed(next);
		setMotion((prev) => ({
			id,
			closing,
			beat: prev?.beat === "a" ? "b" : "a",
			opening: closing
				? new Set()
				: new Set([...hidden].filter((row) => !after.has(row))),
		}));
	};
	const lane = useRef<HTMLDivElement>(null);
	const onPointerMove = (event: PointerEvent) => {
		const rect = lane.current?.getBoundingClientRect();
		if (!rect || event.clientX < rect.left) return setCursor(null);
		setCursor(
			Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * span,
		);
	};

	const tracks: {
		id: string;
		name: ReactNode;
		kind: string;
		type: string;
		level: Observation["level"];
		from: number;
		to: number;
		firstToken: number;
		depth: number;
		toggle?: { open: boolean; label: string };
		note?: string | null;
	}[] = [
		{
			id: ROOT,
			name: trace.name ? <AliasText text={trace.name} /> : "Trace",
			kind: "master",
			type: "Trace",
			level: trace.level,
			from: 0,
			to: span,
			firstToken: 0,
			depth: 0,
		},
		...nodes.map((node) => {
			const o = node.observation;
			const from = Date.parse(o.startTime) - start;
			const to = o.endTime ? Date.parse(o.endTime) - start : from;
			return {
				id: o.id,
				name: o.name ?? shortId(o.id),
				kind: CLIP_KIND[o.type] ?? "span",
				type: typeLabel(o.type),
				level: o.level,
				from,
				to,
				firstToken:
					o.timeToFirstTokenMs !== null && o.timeToFirstTokenMs > 0
						? Math.min(o.timeToFirstTokenMs, to - from)
						: 0,
				depth: node.depth + 1,
				toggle: node.children.length
					? {
							open: !collapsed.has(o.id),
							label: `${collapsed.has(o.id) ? "Expand" : "Collapse"} ${o.name ?? ""}`,
						}
					: undefined,
				note:
					o.level === "ERROR" || o.level === "WARNING" ? o.statusMessage : null,
			};
		}),
	];

	let shown = 0;
	let pulled = 0;
	return (
		<Screen
			title="Arrangement"
			meta={
				<span className="flex items-center gap-2">
					<span className="hw-silk hw-glass-dim">Cursor</span>
					<Lcd
						value={clock(cursor ?? 0)}
						size={13}
						tint="blue"
						label="Time at cursor"
					/>
				</span>
			}
			bodyClassName="overflow-x-auto"
		>
			<div
				ref={area}
				className="relative min-w-[760px]"
				onPointerMove={onPointerMove}
				onPointerLeave={() => setCursor(null)}
			>
				<div className="hw-ruler grid" style={{ gridTemplateColumns: columns }}>
					<span className="hw-th px-3 py-1.5">Track</span>
					<div ref={lane} className="relative h-7">
						{ticks.map((t, i) => (
							<span
								key={t}
								className={cn(
									"hw-ruler-tick absolute bottom-0 font-mono text-[10px]",
									i > 0 && "-translate-x-1/2",
								)}
								style={{ left: pct(t) }}
							>
								{formatTick(t, step)}
							</span>
						))}
					</div>
					<span className="hw-th px-3 py-1.5 text-right">Length</span>
				</div>
				<ul
					aria-label="Observations"
					data-slam={motion?.closing ? motion.beat : undefined}
				>
					{tracks.map((t) => {
						const isOn = selected === t.id;
						const instant = t.to <= t.from;
						const folded = hidden.has(t.id);
						const opening = motion?.opening.has(t.id);
						if (opening) pulled++;
						if (!folded) shown++;
						return (
							<li
								key={t.id}
								className="hw-track grid"
								data-kind={t.kind}
								data-level={t.level}
								data-selected={isOn ? "" : undefined}
								data-odd={!folded && shown % 2 === 0 ? "" : undefined}
								data-folded={folded ? "" : undefined}
								data-gl-clip=""
								data-opening={opening ? motion?.beat : undefined}
								data-impact={motion?.id === t.id ? motion.beat : undefined}
								aria-hidden={folded || undefined}
								inert={folded}
								style={
									{
										gridTemplateColumns: columns,
										"--order": opening ? pulled : 0,
									} as CSSProperties
								}
							>
								<div
									className="hw-track-head flex min-w-0 items-center gap-1.5 pr-2"
									style={
										{
											height: TRACK,
											paddingLeft: 8 + t.depth * 12,
											"--depth": t.depth,
										} as CSSProperties
									}
								>
									{t.toggle ? (
										<button
											type="button"
											aria-label={t.toggle.label}
											aria-expanded={t.toggle.open}
											onClick={() => toggle(t.id)}
											className="hw-button hw-fold-key flex-none"
											data-gl="key"
											data-gl-pressed={t.toggle.open ? "" : undefined}
										>
											<svg
												viewBox="0 0 8 8"
												width={8}
												height={8}
												className="hw-caret"
												aria-hidden="true"
											>
												<path d="M2 1L6 4L2 7Z" fill="currentColor" />
											</svg>
										</button>
									) : (
										<span className="w-4 flex-none" />
									)}
									<button
										type="button"
										aria-current={isOn ? "true" : undefined}
										data-observation={t.id}
										onClick={() => onSelect(t.id)}
										className="hw-track-name min-w-0 flex-1 truncate text-left font-medium"
									>
										{t.name}
									</button>
									<span className="hw-silk hw-glass-dim flex-none text-[8px]">
										{t.type}
									</span>
								</div>
								<div className="relative" style={{ height: TRACK }}>
									{ticks.map((tick) => (
										<span
											key={tick}
											className="hw-grid-line absolute inset-y-0"
											style={{ left: pct(tick) }}
										/>
									))}
									{t.note ? (
										<span
											className={cn(
												"hw-clip-note absolute inset-y-0 right-0 flex items-center truncate text-[11px]",
												t.level === "ERROR" ? "hw-error" : "hw-warning",
											)}
											style={{
												left: `calc(${pct(Math.max(t.to, t.from))} + 8px)`,
											}}
											title={t.note}
										>
											{t.note}
										</span>
									) : null}
									{instant ? (
										<button
											type="button"
											aria-label={`Select ${typeof t.name === "string" ? t.name : "event"}`}
											className="hw-marker absolute top-1/2"
											data-kind={t.kind}
											data-level={t.level}
											style={{ left: pct(t.from) }}
											onClick={() => onSelect(t.id)}
										/>
									) : (
										<button
											type="button"
											tabIndex={-1}
											className="hw-clip absolute inset-y-1 overflow-hidden text-left"
											data-kind={t.kind}
											data-level={t.level}
											data-selected={isOn ? "" : undefined}
											style={{
												left: pct(t.from),
												width: `max(${pct(t.to - t.from)}, 4px)`,
											}}
											onClick={() => onSelect(t.id)}
										>
											{t.kind === "gen" ? (
												<span
													className="hw-clip-wave absolute inset-y-1 right-0"
													style={{
														left: `${(t.firstToken / (t.to - t.from)) * 100}%`,
													}}
												/>
											) : null}
											{t.firstToken ? (
												<span
													className="hw-clip-wait absolute inset-y-0 left-0"
													style={{
														width: `${(t.firstToken / (t.to - t.from)) * 100}%`,
													}}
												/>
											) : null}
											<span className="relative block truncate px-1.5 text-[11px] leading-[24px]">
												{t.name}
											</span>
										</button>
									)}
								</div>
								<span
									className="hw-glass-dim flex items-center justify-end px-3 text-xs whitespace-nowrap"
									data-length=""
									style={{ height: TRACK }}
								>
									{instant
										? `@${formatDuration(t.from)}`
										: formatDuration(t.to - t.from)}
								</span>
							</li>
						);
					})}
				</ul>
				{cursor !== null ? (
					<span
						className="hw-playhead pointer-events-none absolute inset-y-0"
						style={{
							left: `calc(${headerWidth}px + (100% - ${headerWidth + 72}px) * ${cursor / span})`,
						}}
					/>
				) : null}
				<div
					role="separator"
					aria-orientation="vertical"
					aria-label="Resize the track names"
					aria-valuenow={headerWidth}
					aria-valuemin={HEADER_MIN}
					aria-valuemax={HEADER_MAX}
					tabIndex={0}
					className="hw-col-resize absolute inset-y-0"
					data-active={resizing ? "" : undefined}
					style={{ left: headerWidth - 4 }}
					onPointerDown={(e) => {
						e.currentTarget.setPointerCapture(e.pointerId);
						setResizing(true);
					}}
					onPointerMove={(e) => {
						if (resizing) header.setWidth(headerFrom(e.clientX));
					}}
					onPointerUp={(e) => {
						if (!resizing) return;
						setResizing(false);
						header.commit(headerFrom(e.clientX));
					}}
					onDoubleClick={header.reset}
					onKeyDown={(e) => {
						if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
						e.preventDefault();
						header.commit(
							Math.min(
								HEADER_MAX,
								Math.max(
									HEADER_MIN,
									headerWidth + (e.key === "ArrowRight" ? 24 : -24),
								),
							),
						);
					}}
				/>
			</div>
		</Screen>
	);
}

/** A labelled value: label above it, or beside it on narrow screens. */
function Field({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex min-w-0 flex-col gap-0.5 max-sm:flex-row max-sm:items-baseline max-sm:gap-2">
			<span className="hw-silk hw-glass-dim max-sm:w-[5.75rem] max-sm:flex-none">
				{label}
			</span>
			<span className="min-w-0 text-sm break-words">{children}</span>
		</div>
	);
}

function ObservationInspector({
	observation: o,
}: { observation: Observation }) {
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
	const wait =
		o.latencyMs && o.timeToFirstTokenMs !== null
			? Math.min(o.timeToFirstTokenMs, o.latencyMs)
			: null;
	return (
		<Screen
			title={typeLabel(o.type)}
			meta={
				<>
					<span className="font-mono text-xs">{shortId(o.id)}</span>
					<CopyButton value={o} label="Copy JSON" />
				</>
			}
			bodyClassName="flex flex-col"
		>
			<div className="flex flex-wrap items-center gap-3 px-3 pt-3">
				<h3 className="hw-glow-text text-xl font-semibold break-all">
					{o.name}
				</h3>
				<LevelLed level={o.level} />
			</div>
			<div className="hw-glass-line grid grid-cols-1 gap-x-5 gap-y-2 border-b p-3 sm:grid-cols-3 sm:gap-y-3">
				{o.model ? <Field label="Model">{o.model}</Field> : null}
				{params ? (
					<Field label="Parameters">
						<span className="font-mono text-xs">{params}</span>
					</Field>
				) : null}
				{o.totalCost !== null ? (
					<Field label="Cost">
						<span className="hw-cost">{formatCost(o.totalCost)}</span>
					</Field>
				) : null}
				{tokens ? <Field label="Tokens">{tokens}</Field> : null}
				<Field label="Duration">{formatDuration(o.latencyMs)}</Field>
				{o.timeToFirstTokenMs !== null ? (
					<Field label="TTFT">{formatDuration(o.timeToFirstTokenMs)}</Field>
				) : null}
				<Field label="Start">{formatDateTime(o.startTime)}</Field>
				{o.promptName ? (
					<Field label="Prompt">
						{o.promptName}
						{o.promptVersion !== null ? `, version ${o.promptVersion}` : ""}
					</Field>
				) : null}
				{o.version ? <Field label="Version">{o.version}</Field> : null}
			</div>
			{o.statusMessage ? (
				<div
					className={cn(
						"hw-glass-line border-b p-3 text-sm",
						o.level === "ERROR"
							? "hw-error"
							: o.level === "WARNING"
								? "hw-warning"
								: undefined,
					)}
				>
					{o.statusMessage}
				</div>
			) : null}
			{wait !== null && o.latencyMs ? (
				<div className="hw-glass-line flex flex-col gap-1.5 border-b p-3">
					<div className="flex h-2.5 gap-[2px]" aria-hidden="true">
						<span
							className="hw-spectrum-bar hw-glass-dim h-full"
							style={{ width: `${(wait / o.latencyMs) * 100}%` }}
						/>
						<span className="hw-spectrum-bar hw-volume h-full flex-1" />
					</div>
					<div className="hw-glass-dim flex justify-between text-xs">
						<span>Waiting {formatDuration(wait)}</span>
						<span>Streaming {formatDuration(o.latencyMs - wait)}</span>
					</div>
				</div>
			) : null}
			<div className="hw-io flex flex-col px-3">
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
		</Screen>
	);
}

function TraceInspector({ trace }: { trace: TraceDetail }) {
	return (
		<Screen
			title="Trace input and output"
			meta={<CopyButton value={trace} label="Copy JSON" />}
		>
			<div className="hw-io flex flex-col px-3">
				<IoView label="Input" value={trace.input} />
				<IoView label="Output" value={trace.output} />
				{trace.metadata ? (
					<IoView label="Metadata" value={trace.metadata} />
				) : null}
			</div>
		</Screen>
	);
}

export function HwTraceDetailView({ id }: { id: string }) {
	const client = useClient();
	const { route, go } = useNav();
	const state = useAsync(
		() => client("/api/public/v2/traces/:id", { params: { id } }),
		id,
	);
	const selected = route.params.get("obs") ?? ROOT;
	const split = useRef<HTMLDivElement>(null);
	const panel = useStoredWidth("barnacle-inspector-width", 460);
	const select = (obs: string) =>
		go(["traces", id], { obs: obs === ROOT ? null : obs }, true);

	if (state.error)
		return (
			<Module>
				{statusOf(state.error) === 404 ? (
					<SignalState state="empty" title="Not found">
						It may still be arriving. Spans can take a few seconds to show.
					</SignalState>
				) : (
					<SignalState state="error" title="No signal" onRetry={state.reload}>
						{errorMessage(state.error)}
					</SignalState>
				)}
			</Module>
		);
	const trace = state.data;
	if (!trace)
		return (
			<Module>
				<SignalState state="loading" title="Loading" />
			</Module>
		);
	const observation = trace.observations.find((o) => o.id === selected);
	const ttft = traceTtft(trace);

	return (
		<AliasProvider aliases={trace.aliases}>
			<div className="flex flex-col gap-2">
				<Module ears>
					<div className="flex flex-wrap items-center gap-x-5 gap-y-3">
						<NamePlate level={trace.level} className="min-w-48 flex-1">
							<h1 className="inline">
								{trace.name ? <AliasText text={trace.name} /> : "Trace"}
							</h1>
						</NamePlate>
						<div className="ml-auto flex items-center gap-2 max-sm:ml-0">
							<span className="hw-silk hw-silk-dim">Length</span>
							<Lcd
								value={clock(trace.latencyMs ?? 0)}
								size={26}
								label="Trace duration"
							/>
						</div>
					</div>
					<div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-4">
						<Readout
							label="TTFT"
							reading={segDuration(ttft)}
							size={22}
							tint="green"
						/>
						<Readout
							label="Cost"
							reading={segCost(trace.totalCost)}
							size={22}
							tint="blue"
						/>
						<Readout
							label="Tokens in"
							reading={segCount(trace.inputTokens)}
							size={22}
						/>
						<Readout
							label="Tokens out"
							reading={segCount(trace.outputTokens)}
							size={22}
						/>
					</div>
					<Screen
						className="mt-5"
						bodyClassName="grid grid-cols-1 gap-x-6 gap-y-2 p-3 sm:grid-cols-2 sm:gap-y-3 md:grid-cols-4"
					>
						<Field label="Start">{formatDateTime(trace.timestamp)}</Field>
						<Field label="Environment">{trace.environment}</Field>
						<Field label="User">
							{trace.userId ? (
								<button
									type="button"
									className="hw-glow-text"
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
						</Field>
						<Field label="Session">
							{trace.sessionId ? (
								<button
									type="button"
									className="hw-glow-text"
									onClick={() => go(["sessions", trace.sessionId as string])}
								>
									<AliasText text={trace.sessionId} />
								</button>
							) : (
								"–"
							)}
						</Field>
						<Field label="Trace id">
							<span className="font-mono text-xs">{trace.id}</span>
						</Field>
						{trace.release ? (
							<Field label="Release">{trace.release}</Field>
						) : null}
						{trace.version ? (
							<Field label="Version">{trace.version}</Field>
						) : null}
						{trace.tags.length ? (
							<Field label="Tags">
								<TagChips
									tags={trace.tags}
									onSelect={(tag) =>
										go(["traces"], { q: fieldQuery("tag", tag) })
									}
								/>
							</Field>
						) : null}
					</Screen>
				</Module>
				<div
					ref={split}
					className="grid grid-cols-1 gap-y-2 xl:grid-cols-[minmax(0,1fr)_16px_var(--inspector-width)]"
					style={
						{
							"--inspector-width": `max(340px, min(${panel.width}px, calc(100% - 640px)))`,
						} as CSSProperties
					}
				>
					<Module title="Timeline" className="min-w-0">
						<Arrangement
							trace={trace}
							selected={observation ? observation.id : ROOT}
							onSelect={select}
						/>
					</Module>
					<ResizeHandle
						container={split}
						width={panel.width}
						min={340}
						minRest={640}
						onChange={panel.setWidth}
						onCommit={panel.commit}
						onReset={panel.reset}
						label="Resize the details panel"
					/>
					<Module title="Inspector" className="min-w-0">
						{observation ? (
							<ObservationInspector observation={observation} />
						) : (
							<TraceInspector trace={trace} />
						)}
					</Module>
				</div>
			</div>
		</AliasProvider>
	);
}
