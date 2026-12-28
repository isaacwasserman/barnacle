import {
	LIVE_NO_GROUP,
	type LiveGroupBy,
	type LiveObservation,
	type LiveTrace,
	TRACE_SEARCH_FIELDS,
} from "@barnacle/core/client";
import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import {
	type CSSProperties,
	type MouseEvent as ReactMouseEvent,
	type ReactNode,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { AliasProvider, AliasText } from "../../components/alias.js";
import { IoView } from "../../components/io-view.js";
import { useStoredWidth } from "../../components/resize-handle.js";
import { errorMessage, statusOf, useAsync, useClient } from "../../lib/api.js";
import { formatCost, formatDuration, formatNumber } from "../../lib/format.js";
import {
	type Row,
	type RowPolicy,
	emptyLive,
	hueOf,
	isOpen,
	packLanes,
	rowsOf,
} from "../../lib/live.js";
import {
	type PortalProps,
	fieldQuery,
	useNav,
} from "../../lib/portal-state.js";
import type { PortalTheme } from "../../lib/theme.js";
import { type TreeNode, buildTree } from "../../lib/tree.js";
import {
	type LiveStatus,
	type TimeRange,
	useHistory,
	useLive,
} from "../../lib/use-live.js";
import { cn } from "../../lib/utils.js";
import { Fader } from "../fader.js";
import { TypeIcon } from "../icons.js";
import { Knob } from "../knob.js";
import { Led, type LedColor } from "../led.js";
import { Module } from "../module.js";
import {
	ColumnResizer,
	Counter,
	Field,
	LevelLed,
	NamePlate,
	Screen,
	SearchDisplay,
	SignalState,
	Strip,
} from "../parts.js";
import { HardwareLayer, HardwareRoot } from "../root.js";
import {
	observationIdOf,
	useSessionScores,
	useTraceScores,
} from "../scores.js";
import { PushButton, Toggle } from "../switch.js";
import { SessionSummary } from "./session-detail.js";
import {
	Arrangement,
	CLIP_KIND,
	ObservationInspector,
	ROOT,
	TraceInspector,
	TraceSummary,
} from "./trace-detail.js";

const SEARCH_FIELDS = Object.entries(TRACE_SEARCH_FIELDS).map(
	([field, spec]) => ({ field, help: spec.help }),
);

const GROUPS: { value: LiveGroupBy; label: string }[] = [
	{ value: "session", label: "Session" },
	{ value: "user", label: "User" },
	{ value: "name", label: "Name" },
];

const MIN_SPAN = 10_000;
const DEFAULT_SPAN = 5 * 60_000;
/** Ruler steps, in seconds; the ruler takes the first that gives at most six ticks. */
const TICK_STEPS = [
	1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200,
];

const clampSpan = (span: number, windowMs: number) =>
	Math.min(windowMs, Math.max(MIN_SPAN, span));

/** Room for one ruler label, in px. */
const TICK_ROOM = 56;

type Tick = { at: number; label: string };

/**
 * Ruler ticks as distances from the right edge, in ms. Following now, they
 * count back from now. Looking back, they sit on clock times, so they stay
 * still while the clips stay still.
 */
function ticksOf(span: number, edge: number, live: boolean, laneWidth: number) {
	const maxTicks = Math.min(6, Math.max(2, Math.floor(laneWidth / TICK_ROOM)));
	const step =
		(TICK_STEPS.find((s) => span / (s * 1000) <= maxTicks) ?? 7200) * 1000;
	const ticks: Tick[] = [];
	if (live) {
		for (let at = 0; at <= span; at += step)
			ticks.push({ at, label: at === 0 ? "Now" : `−${formatSpan(at)}` });
		return ticks;
	}
	for (
		let time = Math.floor(edge / step) * step;
		time >= edge - span;
		time -= step
	)
		ticks.push({ at: edge - time, label: clockTick(time) });
	return ticks;
}

/** A clock label: "16:05" on a whole minute, else the seconds, as ":30". */
function clockTick(ms: number) {
	if (ms % 60_000 === 0)
		return new Date(ms).toLocaleTimeString([], {
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		});
	return `:${String(new Date(ms).getSeconds()).padStart(2, "0")}`;
}

/** The span on the zoom LCD, for example "45S", "4.5M", or "1H". */
function spanReadout(ms: number) {
	if (ms < 60_000) return `${Math.round(ms / 1000)}S`;
	if (ms < 3_600_000) return `${Number((ms / 60_000).toFixed(1))}M`;
	return `${Number((ms / 3_600_000).toFixed(1))}H`;
}

const STATUS: Record<
	LiveStatus,
	{ label: string; color: LedColor; on: boolean }
> = {
	connecting: { label: "Tuning", color: "amber", on: true },
	streaming: { label: "Stream", color: "green", on: true },
	polling: { label: "Poll", color: "green", on: true },
	paused: { label: "Hold", color: "amber", on: false },
	error: { label: "No signal", color: "red", on: true },
};

/** How long a new error keeps a row's lamp and error count red. */
const ERROR_GLOW_MS = 5000;
const ROW_HEIGHT = 30;
/** How long one reel animation runs before the timeline starts a new one. */
const REEL_MS = 10 * 60_000;

/**
 * Where reels start: the server time at their left offset of zero, and the
 * document time the animation starts at, or null when the timeline stands.
 */
function reelAt(anchor: number | null, clockOffset: number) {
	if (anchor !== null) return { base: anchor, start: null };
	const start = document.timeline?.currentTime;
	return {
		base: Date.now() + clockOffset,
		start: typeof start === "number" ? start : null,
	};
}
/** The name column: the user can drag its edge, within these widths. */
const HEAD_MIN = 80;
const HEAD_KEY = "barnacle-timeline-head";
/** Pointer travel, in px, before a press on the timeline becomes a pan. */
const DRAG_SLOP = 4;
/** A zoom this close to the right edge, in px, zooms toward the edge. */
const EDGE_SNAP_PX = 24;

/** Places a span on a reel: CSS reads `--base`, `--reach` and `--span` from the timeline. */
function clipStyle(epoch: number, from: string, to: string | null) {
	return {
		"--t0": Date.parse(from) - epoch,
		...(to ? { "--t1": Date.parse(to) - epoch } : {}),
	} as CSSProperties;
}

/** The color of a trace name: CSS draws clips, bands and swatches in `--clip`. */
const hueStyle = (name: string | null) =>
	({ "--clip": `var(--hw-name-${hueOf(name)})` }) as CSSProperties;

/** The end of a trace, or null while it runs. */
const endOf = (t: LiveTrace, now: number) =>
	isOpen(t, now) ? null : t.endTime;

function spanOf(from: string, to: string | null, now: number) {
	return { from: Date.parse(from), to: to ? Date.parse(to) : now };
}

function rowLabel(groupBy: LiveGroupBy, key: string) {
	return key === LIVE_NO_GROUP ? `No ${groupBy}` : key;
}

/**
 * The range a history read asks for: the view and some time around it, so a
 * small pan needs no new read. It snaps to a grid, so near views share reads
 * and the server's cache. At most `windowMs` long, as the server allows.
 */
function readRange(edge: number, span: number, windowMs: number): TimeRange {
	const width = Math.min(windowMs, span * 3);
	const grid = width / 4;
	const from = Math.round((edge - span / 2 - width / 2) / grid) * grid;
	return { from, to: from + width };
}

/** Local date and time for a `datetime-local` input, to the minute. */
function localInput(ms: number) {
	const d = new Date(ms);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Goes to a point in time: the timeline centers on it and marks it. `onNow`,
 * set while the timeline does not follow now, goes back to now.
 */
function GoTo({
	at,
	onGo,
	onNow,
}: {
	/** The time to show: the one the user went to, else the middle of the view; null when live. */
	at: number | null;
	onGo: (at: number) => void;
	onNow: (() => void) | null;
}) {
	const field = useRef<HTMLInputElement>(null);
	// Safari shows an empty datetime field as blank, so a live view shows the current minute.
	const shown = localInput(at ?? Date.now());
	const [draft, setDraft] = useState(shown);
	useEffect(() => {
		if (document.activeElement !== field.current) setDraft(shown);
	}, [shown]);
	return (
		<form
			className="flex min-w-0 flex-1 basis-full items-center gap-2 sm:flex-none sm:basis-auto"
			onSubmit={(e) => {
				e.preventDefault();
				const at = new Date(draft).getTime();
				if (!Number.isNaN(at)) onGo(at);
			}}
		>
			<label className="hw-glass flex min-w-0 flex-1 items-center gap-2 px-3">
				<span className="hw-silk hw-glass-dim hidden sm:inline">Go to</span>
				<input
					ref={field}
					type="datetime-local"
					value={draft}
					max={localInput(Date.now())}
					onChange={(e) => setDraft(e.target.value)}
					aria-label="Go to a date and time"
					className="hw-input h-9 min-w-0 flex-1"
				/>
			</label>
			<PushButton type="submit" disabled={!draft}>
				Go
			</PushButton>
			{onNow ? (
				<PushButton className="whitespace-nowrap" onClick={onNow}>
					Now ▶
				</PushButton>
			) : null}
		</form>
	);
}

export function HwLiveView({ connection }: { connection: PortalProps }) {
	const { route, scope, go, href } = useNav();
	const params = route.params;
	const q = params.get("q") ?? "";
	const groupBy = (GROUPS.find((g) => g.value === params.get("group"))?.value ??
		"session") as LiveGroupBy;
	const policy: RowPolicy =
		params.get("rows") === "newest" ? "newest" : "sticky";
	const errorsFirst = params.get("errors") === "1";
	const [pins, setPins] = useState<string[]>([]);
	const [expanded, setExpanded] = useState<string[]>([]);
	const [zoom, setZoom] = useState(
		() => Number(params.get("zoom")) * 1000 || DEFAULT_SPAN,
	);
	/** The time the user went to, from the URL: the timeline centers on it. */
	const cue = Date.parse(params.get("at") ?? "") || null;
	/** The server time at the right edge while the user looks back; null follows now. */
	const [anchor, setAnchor] = useState<number | null>(() =>
		cue === null || cue + zoom / 2 >= Date.now() ? null : cue + zoom / 2,
	);
	/** The server's window and clock offset, from the last response. */
	const [server, setServer] = useState({ windowMs: 15 * 60_000, offset: 0 });
	const windowMs = server.windowMs;
	const span = clampSpan(zoom, windowMs);
	const now = Date.now() + server.offset;
	// Before the live window, the timeline reads history, and live reads stop.
	const inHistory = anchor !== null && anchor - span < now - windowMs;
	const [, setBeat] = useState(0);
	// Lamps go off with time, also when no event comes.
	useEffect(() => {
		const timer = setInterval(() => setBeat((b) => b + 1), 1000);
		return () => clearInterval(timer);
	}, []);
	const choice = useMemo(
		() => ({ policy, pins, errorsFirst }),
		[policy, pins, errorsFirst],
	);
	const filter = { env: scope.env, q, groupBy, errorsFirst };
	const live = useLive(connection, filter, choice, expanded, inHistory);
	const range =
		inHistory && anchor !== null ? readRange(anchor, span, windowMs) : null;
	const history = useHistory(connection, filter, pins, expanded, range);
	const state = inHistory ? (history.state ?? emptyLive(groupBy)) : live.state;
	const settingsWindow = state.settings?.windowMs;
	const offset = state.clockOffset;
	useEffect(() => {
		if (settingsWindow)
			setServer((s) =>
				s.windowMs === settingsWindow && Math.abs(s.offset - offset) < 250
					? s
					: { windowMs: settingsWindow, offset },
			);
	}, [settingsWindow, offset]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new grouping makes new row keys
	useEffect(() => {
		setPins([]);
		setExpanded([]);
	}, [groupBy]);

	const set = (next: Record<string, string | null>) =>
		go(["timeline"], { ...Object.fromEntries(params), ...next }, true);
	const zoomTo = (next: number) => {
		const clamped = clampSpan(next, windowMs);
		setZoom(clamped);
		return clamped;
	};
	/** Moves the right edge by `ms`; at now or later, the timeline follows now again. */
	const panBy = (ms: number) =>
		setAnchor((from) => {
			const now = Date.now() + server.offset;
			const edge = (from ?? now) + ms;
			return edge >= now ? null : edge;
		});
	/** Centers the timeline on `at`, or follows now when `at` is too recent. */
	const goTo = (at: number | null) => {
		set({ at: at === null ? null : new Date(at).toISOString() });
		setAnchor(at === null || at + span / 2 >= now ? null : at + span / 2);
	};
	const zoomParam = Math.round(span / 1000);
	// The URL keeps the zoom, written once the slider or the pinch stops.
	// biome-ignore lint/correctness/useExhaustiveDependencies: set reads the current route
	useEffect(() => {
		const timer = setTimeout(
			() =>
				set({
					zoom: zoomParam === DEFAULT_SPAN / 1000 ? null : String(zoomParam),
				}),
			400,
		);
		return () => clearTimeout(timer);
	}, [zoomParam]);
	const rows = rowsOf(state);
	const status = inHistory ? null : live.status;
	const signal = status
		? STATUS[status]
		: ({ label: "History", color: "amber", on: true } as const);
	const error = inHistory ? history.error : live.error;
	const failed = inHistory ? history.status === "error" : status === "error";

	const togglePin = (key: string) =>
		setPins((p) =>
			p.includes(key) ? p.filter((k) => k !== key) : [...p, key],
		);
	const toggleOpen = (key: string) =>
		setExpanded((e) =>
			e.includes(key) ? e.filter((k) => k !== key) : [...e, key],
		);
	const rowHref = (key: string) => {
		if (key === LIVE_NO_GROUP) return null;
		if (groupBy === "session") return href(["sessions", key]);
		return href(["traces"], {
			q: fieldQuery(groupBy === "user" ? "userId" : "name", key),
		});
	};

	return (
		<div className="flex flex-col gap-2">
			<Module
				ears
				title="Timeline"
				meta={
					<>
						<span className="flex items-center gap-2">
							<Led
								on={signal.on}
								blink={
									status === "connecting" ||
									(inHistory && history.status === "loading")
								}
								color={signal.color}
								label={signal.label}
								size={6}
							/>
							<span className="hw-silk hw-silk-dim">{signal.label}</span>
						</span>
						<Counter
							value={state.activeRows}
							caption={inHistory ? "Rows" : "Active"}
						/>
					</>
				}
			>
				<div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-4">
					<div className="flex min-w-0 flex-1 basis-full sm:basis-72">
						<SearchDisplay
							compact
							value={q}
							onSubmit={(next) => set({ q: next || null })}
							placeholder="Filter the traces"
							fields={SEARCH_FIELDS}
						/>
					</div>
					<GoTo
						at={cue ?? (anchor === null ? null : anchor - span / 2)}
						onGo={goTo}
						onNow={anchor === null ? null : () => goTo(null)}
					/>
					<div className="flex w-full items-center justify-around gap-5 sm:w-auto">
						<Knob
							label="Group"
							hideLabel
							size={30}
							options={GROUPS.map((g) => ({
								value: g.value,
								label: g.label.toUpperCase(),
							}))}
							value={groupBy}
							onChange={(group: string) =>
								set({ group: group === "session" ? null : group })
							}
							defaultValue="session"
						/>
						<Toggle
							label="Rows"
							on="Newest"
							off="Sticky"
							checked={policy === "newest"}
							onChange={(newest) => set({ rows: newest ? "newest" : null })}
						/>
						<Toggle
							label="Errors first"
							on="Errors"
							off="Recent"
							checked={errorsFirst}
							onChange={(on) => set({ errors: on ? "1" : null })}
						/>
					</div>
				</div>
				{failed && !state.settings ? (
					<SignalState state="error" title="No signal">
						{error}
					</SignalState>
				) : (
					<>
						{failed ? (
							<Strip className="hw-strip-block mb-3">{error}</Strip>
						) : null}
						{state.truncated ? (
							<Strip className="hw-strip-block mb-3">
								More traces changed than one update holds. The newest and the
								errors came first.
							</Strip>
						) : null}
						<AliasProvider aliases={[...state.aliases.values()]}>
							<Timeline
								rows={rows}
								groupBy={groupBy}
								span={span}
								windowMs={windowMs}
								onZoom={zoomTo}
								anchor={anchor}
								cue={cue}
								onPan={panBy}
								clockOffset={server.offset}
								pins={pins}
								expanded={expanded}
								pending={state.pending}
								onPin={togglePin}
								onToggle={toggleOpen}
								rowHref={rowHref}
								traceHref={(id, obs) => href(["traces", id], { obs })}
								empty={!!state.settings && !rows.length}
								loading={!state.settings}
							/>
						</AliasProvider>
					</>
				)}
			</Module>
		</div>
	);
}

function Timeline({
	rows,
	groupBy,
	span,
	windowMs,
	onZoom,
	anchor,
	cue,
	onPan,
	clockOffset,
	pins,
	expanded,
	pending,
	onPin,
	onToggle,
	rowHref,
	traceHref,
	empty,
	loading,
}: {
	rows: Row[];
	groupBy: LiveGroupBy;
	span: number;
	windowMs: number;
	/** Sets the span and returns it after the limits. */
	onZoom: (span: number) => number;
	anchor: number | null;
	/** A time to mark, the one the user went to. */
	cue: number | null;
	onPan: (ms: number) => void;
	clockOffset: number;
	pins: string[];
	expanded: string[];
	pending: string[];
	onPin: (key: string) => void;
	onToggle: (key: string) => void;
	rowHref: (key: string) => string | null;
	traceHref: (id: string, observation?: string) => string;
	empty: boolean;
	loading: boolean;
}) {
	const area = useRef<HTMLDivElement>(null);
	const [epoch] = useState(() => Date.now());
	// Width 0 keeps the name column at its CSS width.
	const head = useStoredWidth(HEAD_KEY, 0);
	const widths = useWidths(area, head.width);
	const laneWidth = widths.lane;
	const [preview, setPreview] = useState<PreviewAt | null>(null);
	const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
	const onPreview: OnPreview = (target, event) => {
		const box = event.currentTarget.getBoundingClientRect();
		// A key press clicks with no pointer position.
		const keyboard = event.detail === 0;
		setPreview({
			target,
			theme:
				event.currentTarget
					.closest(".barnacle-hw")
					?.getAttribute("data-theme") === "light"
					? "light"
					: "dark",
			x: keyboard ? box.left + box.width / 2 : event.clientX,
			y: keyboard ? box.bottom : event.clientY,
		});
	};
	const toggleUnfold = (id: string) =>
		setUnfolded((from) => {
			const next = new Set(from);
			if (!next.delete(id)) next.add(id);
			return next;
		});
	const live = useRef({ clockOffset, anchor, span, laneWidth });
	live.current = { clockOffset, anchor, span, laneWidth };

	// Clips sit on reels at fixed places from --base. When the timeline follows
	// now, an animation that the browser runs moves every reel to the left, so
	// the clips glide by fractions of a pixel without a script on each frame.
	const following = anchor === null;
	const [liveReel, setLiveReel] = useState(() => reelAt(null, clockOffset));
	const roundedOffset = Math.round(clockOffset / 250);
	// biome-ignore lint/correctness/useExhaustiveDependencies: these start a new reel
	useEffect(() => {
		if (!following) return;
		setLiveReel(reelAt(null, live.current.clockOffset));
		const timer = setInterval(
			() => setLiveReel(reelAt(null, live.current.clockOffset)),
			REEL_MS / 2,
		);
		return () => clearInterval(timer);
	}, [following, roundedOffset]);
	const reel = following ? liveReel : reelAt(anchor, clockOffset);
	// Reels mount with rows, so each render gives new ones the shared animation.
	useLayoutEffect(() => {
		const tag = `${reel.base}|${span}`;
		for (const el of area.current?.querySelectorAll<HTMLElement>(
			".hw-live-reel",
		) ?? []) {
			if (el.dataset.reel === tag) continue;
			el.dataset.reel = tag;
			for (const a of el.getAnimations()) a.cancel();
			if (reel.start === null || typeof el.animate !== "function") continue;
			const animation = el.animate(
				[
					{ transform: "translateX(0)" },
					{ transform: `translateX(${(-100 * REEL_MS) / span}%)` },
				],
				{ duration: REEL_MS, easing: "linear", fill: "forwards" },
			);
			animation.startTime = reel.start;
		}
	});

	// Labels stay at the visible start of their clips through --edge and --clock.
	// A write makes the browser restyle the whole timeline, so it writes only when
	// a label would move by half a device pixel or more.
	useEffect(() => {
		let frame = 0;
		let last = { now: Number.NaN, edge: Number.NaN };
		const draw = () => {
			frame = requestAnimationFrame(draw);
			const { clockOffset, anchor, span, laneWidth } = live.current;
			const now = Date.now() + clockOffset - epoch;
			const edge = anchor === null ? now : anchor - epoch;
			const pxPerMs = (laneWidth * devicePixelRatio) / span;
			const moved =
				Math.max(Math.abs(now - last.now), Math.abs(edge - last.edge)) *
				pxPerMs;
			if (moved < 0.5) return;
			last = { now, edge };
			area.current?.style.setProperty("--clock", String(now));
			area.current?.style.setProperty("--edge", String(edge));
		};
		draw();
		return () => cancelAnimationFrame(frame);
	}, [epoch]);

	usePanZoom(area, span, onZoom, onPan);

	const now = Date.now() + clockOffset;
	const edge = anchor ?? now;
	const ruler = ticksOf(span, edge, anchor === null, laneWidth);
	const ticks = ruler.map((t) => t.at);
	const view: View = { epoch, now, edge, ticks, span, laneWidth };

	return (
		<Screen bodyClassName="overflow-x-auto">
			<div
				ref={area}
				className="hw-live relative sm:min-w-[760px]"
				data-past={anchor !== null ? "" : undefined}
				style={
					{
						"--span": span,
						"--clock": now - epoch,
						"--edge": edge - epoch,
						"--base": reel.base - epoch,
						// While following now, open clips reach past the right edge.
						"--reach": following
							? `${reel.base + REEL_MS - epoch}`
							: "var(--clock)",
						...(head.width ? { "--hw-live-head": `${head.width}px` } : {}),
					} as CSSProperties
				}
			>
				<div className="hw-ruler grid" style={{ gridTemplateColumns: COLUMNS }}>
					<div className="hw-track-head flex items-center px-2">
						<ZoomFader span={span} windowMs={windowMs} onChange={onZoom} />
					</div>
					<div className="relative">
						{ruler.map((t) => (
							<span
								key={t.at}
								className={cn(
									"hw-ruler-tick absolute bottom-0 text-[10px] tabular-nums",
									t.at > 0 && "translate-x-1/2",
								)}
								data-edge={t.at === 0 ? "" : undefined}
								style={{ right: `${(t.at / span) * 100}%` }}
							>
								{/* A label at the left end would run into the head cell. */}
								{(span - t.at) / span < TICK_ROOM / 2 / Math.max(1, laneWidth)
									? null
									: t.label}
							</span>
						))}
					</div>
				</div>
				{loading ? (
					<SignalState state="loading" title="Tuning" />
				) : empty ? (
					<SignalState state="empty" title="Quiet">
						No traces in the window. New traces show here as they arrive.
					</SignalState>
				) : (
					<ul aria-label="Live rows">
						{rows.map((row) => (
							<LiveRow
								key={row.key}
								row={row}
								groupBy={groupBy}
								view={view}
								pinned={pins.includes(row.key)}
								open={expanded.includes(row.key)}
								loading={pending.includes(row.key)}
								unfolded={unfolded}
								onPin={() => onPin(row.key)}
								onToggle={() => onToggle(row.key)}
								onPreview={onPreview}
							/>
						))}
					</ul>
				)}
				<ColumnResizer
					label="Name column width"
					width={widths.head}
					min={HEAD_MIN}
					max={Math.max(HEAD_MIN, (widths.head + laneWidth) * 0.6)}
					onChange={head.setWidth}
					onCommit={head.commit}
					onReset={head.reset}
					style={{ left: "calc(var(--hw-live-head) - 4px)" }}
				/>
				{anchor === null ? (
					<span
						className="hw-live-now absolute right-0 bottom-0 top-[42px]"
						aria-hidden="true"
					/>
				) : null}
				{cue !== null && cue >= edge - span && cue <= edge ? (
					<span
						className="hw-live-cue absolute bottom-0 top-[42px]"
						style={{
							left: `calc(var(--hw-live-head) + (100% - var(--hw-live-head)) * ${1 - (edge - cue) / span})`,
						}}
						title={new Date(cue).toLocaleString()}
						aria-hidden="true"
					/>
				) : null}
			</div>
			<PreviewPopover
				preview={preview}
				rows={rows}
				groupBy={groupBy}
				now={now}
				unfolded={unfolded}
				rowHref={rowHref}
				traceHref={traceHref}
				onUnfold={toggleUnfold}
				onClose={() => setPreview(null)}
			/>
		</Screen>
	);
}

function formatSpan(ms: number) {
	if (ms % 3_600_000 === 0) return `${ms / 3_600_000}h`;
	if (ms % 60_000 === 0) return `${ms / 60_000}m`;
	return `${ms / 1000}s`;
}

/** A horizontal fader on a log scale that fills the width it gets. */
function ZoomFader({
	span,
	windowMs,
	onChange,
}: {
	span: number;
	windowMs: number;
	onChange: (span: number) => void;
}) {
	const box = useRef<HTMLDivElement>(null);
	const [width, setWidth] = useState(170);
	useEffect(() => {
		const el = box.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry) setWidth(Math.max(80, Math.floor(entry.contentRect.width)));
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, []);
	const min = Math.log(MIN_SPAN);
	const max = Math.log(windowMs);
	return (
		<div ref={box} className="min-w-0 flex-1">
			<Fader
				label="Zoom"
				hideLabel
				className="flex"
				orientation="horizontal"
				length={width}
				min={min}
				max={max}
				step={(max - min) / 100}
				value={Math.log(span)}
				format={(v) => spanReadout(Math.exp(v))}
				onChange={(v) => onChange(Math.exp(v))}
			/>
		</div>
	);
}

/** The widths of the name column and of the lanes, in px. */
function widthsOf(el: HTMLElement) {
	const head =
		Number.parseFloat(
			getComputedStyle(el).getPropertyValue("--hw-live-head"),
		) || 0;
	return { head, lane: Math.max(1, el.clientWidth - head) };
}

function useWidths(area: RefObject<HTMLDivElement | null>, head: number) {
	const [widths, setWidths] = useState({ head: HEAD_MIN, lane: 600 });
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new head width changes the lanes
	useEffect(() => {
		const el = area.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(() => setWidths(widthsOf(el)));
		observer.observe(el);
		return () => observer.disconnect();
	}, [area, head]);
	return widths;
}

/**
 * Pans and zooms the timeline. Pan: a horizontal scroll or shift+wheel, or a
 * drag with one finger or the mouse. Zoom: a pinch with two fingers, a
 * trackpad pinch (a wheel event with ctrlKey), or a Safari gesture event.
 */
function usePanZoom(
	area: RefObject<HTMLDivElement | null>,
	span: number,
	onZoom: (span: number) => number,
	onPan: (ms: number) => void,
) {
	const latest = useRef({ span, onZoom, onPan });
	latest.current = { span, onZoom, onPan };
	useEffect(() => {
		const el = area.current;
		if (!el) return;
		// Events can come faster than renders, so each one goes on from the last.
		const laneWidth = () => widthsOf(el).lane;
		const msPerPx = () => latest.current.span / laneWidth();
		/**
		 * Zooms so that the time under `x` (a client x) stays under it. Near the
		 * right edge it zooms toward the edge, so the timeline keeps following now.
		 */
		const zoom = (next: number, x: number) => {
			const from = latest.current.span;
			const to = latest.current.onZoom(next);
			latest.current.span = to;
			const width = laneWidth();
			const fromEdge = Math.min(
				width,
				Math.max(0, el.getBoundingClientRect().right - x),
			);
			if (fromEdge < EDGE_SNAP_PX || to === from) return;
			latest.current.onPan((-fromEdge * (from - to)) / width);
		};
		const pan = (px: number) => latest.current.onPan(px * msPerPx());
		const pointers = new Map<number, { x: number; y: number }>();
		let pinch: { distance: number; span: number } | null = null;
		let gesture = 0;
		const distance = () => {
			const [a, b] = [...pointers.values()];
			return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
		};
		const onWheel = (event: WheelEvent) => {
			if (event.ctrlKey) {
				event.preventDefault();
				zoom(
					latest.current.span * Math.exp(event.deltaY * 0.01),
					event.clientX,
				);
				return;
			}
			const dx = event.shiftKey ? event.deltaY : event.deltaX;
			if (!event.shiftKey && Math.abs(dx) <= Math.abs(event.deltaY)) return;
			event.preventDefault();
			pan(dx);
		};
		// A drag that starts on a clip pans; the click after it does not open the clip.
		let travel = 0;
		const onDown = (event: PointerEvent) => {
			if (event.pointerType === "mouse" && event.button !== 0) return;
			if ((event.target as Element).closest(".hw-track-head, .hw-col-resize"))
				return;
			pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
			travel = 0;
			if (pointers.size === 2)
				pinch = { distance: distance(), span: latest.current.span };
		};
		const onMove = (event: PointerEvent) => {
			const last = pointers.get(event.pointerId);
			if (!last) return;
			pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
			if (pinch) {
				const now = distance();
				const [a, b] = [...pointers.values()];
				if (now > 0 && a && b)
					zoom((pinch.span * pinch.distance) / now, (a.x + b.x) / 2);
				return;
			}
			const dx = last.x - event.clientX;
			travel += Math.abs(dx);
			if (travel < DRAG_SLOP) return;
			if (!el.hasPointerCapture(event.pointerId))
				el.setPointerCapture(event.pointerId);
			pan(dx);
		};
		const onUp = (event: PointerEvent) => {
			pointers.delete(event.pointerId);
			if (pointers.size < 2) pinch = null;
		};
		const onClick = (event: MouseEvent) => {
			if (travel < DRAG_SLOP) return;
			travel = 0;
			event.preventDefault();
			event.stopPropagation();
		};
		const onGestureStart = (event: Event) => {
			event.preventDefault();
			gesture = latest.current.span;
		};
		const onGestureChange = (event: Event) => {
			event.preventDefault();
			const scale = (event as Event & { scale?: number }).scale ?? 1;
			const x = (event as Event & { clientX?: number }).clientX ?? 0;
			if (gesture && scale > 0) zoom(gesture / scale, x);
		};
		el.addEventListener("wheel", onWheel, { passive: false });
		el.addEventListener("click", onClick, true);
		el.addEventListener("pointerdown", onDown);
		el.addEventListener("pointermove", onMove);
		el.addEventListener("pointerup", onUp);
		el.addEventListener("pointercancel", onUp);
		el.addEventListener("gesturestart", onGestureStart);
		el.addEventListener("gesturechange", onGestureChange);
		return () => {
			el.removeEventListener("wheel", onWheel);
			el.removeEventListener("click", onClick, true);
			el.removeEventListener("pointerdown", onDown);
			el.removeEventListener("pointermove", onMove);
			el.removeEventListener("pointerup", onUp);
			el.removeEventListener("pointercancel", onUp);
			el.removeEventListener("gesturestart", onGestureStart);
			el.removeEventListener("gesturechange", onGestureChange);
		};
	}, [area]);
}

function GridLines({ ticks, span }: { ticks: number[]; span: number }) {
	return (
		<>
			{ticks.map((t) => (
				<span
					key={t}
					className="hw-grid-line absolute inset-y-0"
					style={{ right: `${(t / span) * 100}%` }}
				/>
			))}
		</>
	);
}

function traceTitle(t: LiveTrace, now: number) {
	return [
		t.name ?? "Trace",
		isOpen(t, now) ? "Running" : formatDuration(t.latencyMs),
		`${formatNumber(t.observationCount)} observations`,
		t.totalCost !== null ? formatCost(t.totalCost) : null,
		t.level === "ERROR" ? "Error" : null,
	]
		.filter(Boolean)
		.join(" · ");
}

/** What a click on the timeline previews. */
type Preview =
	| { kind: "row"; row: string }
	| { kind: "trace"; row: string; trace: string }
	| { kind: "observation"; row: string; trace: string; id: string };
type PreviewAt = { target: Preview; theme: PortalTheme; x: number; y: number };
/** What the rows draw from: `epoch` is the zero of the clip offsets, `edge` the time at the right edge. */
type View = {
	epoch: number;
	now: number;
	edge: number;
	ticks: number[];
	span: number;
	laneWidth: number;
};
const COLUMNS = "var(--hw-live-head) minmax(0,1fr)";

type OnPreview = (target: Preview, event: ReactMouseEvent<HTMLElement>) => void;

function LiveRow({
	row,
	groupBy,
	view,
	pinned,
	open,
	loading,
	unfolded,
	onPin,
	onToggle,
	onPreview,
}: {
	row: Row;
	groupBy: LiveGroupBy;
	view: View;
	pinned: boolean;
	open: boolean;
	loading: boolean;
	unfolded: ReadonlySet<string>;
	onPin: () => void;
	onToggle: () => void;
	onPreview: OnPreview;
}) {
	const { epoch, now, edge, ticks, span } = view;
	const spans = row.traces.map((t) => spanOf(t.timestamp, endOf(t, now), now));
	const packed = packLanes(spans);
	const lane = ROW_HEIGHT - 4;
	const active = !!row.lastSeen && now - Date.parse(row.lastSeen) < 10_000;
	const recentError = row.traces.some(
		(t) => t.level === "ERROR" && now - Date.parse(t.updatedAt) < ERROR_GLOW_MS,
	);
	const label = rowLabel(groupBy, row.key);
	const visible = open
		? row.traces.filter((_, i) => {
				const at = spans[i];
				return !!at && at.from <= edge && at.to >= edge - span;
			})
		: [];
	return (
		<li className="hw-live-row">
			<div className="grid" style={{ gridTemplateColumns: COLUMNS }}>
				<div className="hw-track-head flex min-w-0 items-center gap-1.5 px-2 py-1">
					<button
						type="button"
						aria-label={`${open ? "Fold" : "Unfold"} ${label}`}
						aria-expanded={open}
						onClick={onToggle}
						className="hw-button hw-fold-key flex-none"
						data-gl="key"
						data-gl-pressed={open ? "" : undefined}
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
					<Led
						on={active || recentError}
						blink={active}
						color={recentError ? "red" : "green"}
						size={6}
					/>
					<button
						type="button"
						className={cn(
							"hw-track-name min-w-0 flex-1 truncate text-left text-sm",
							row.key === LIVE_NO_GROUP
								? "hw-glass-dim"
								: groupBy !== "name" && "font-mono text-xs",
						)}
						onClick={(e) => onPreview({ kind: "row", row: row.key }, e)}
						title={label}
					>
						<AliasText text={label} />
					</button>
					<button
						type="button"
						aria-label={`${pinned ? "Unpin" : "Pin"} ${label}`}
						aria-pressed={pinned}
						onClick={onPin}
						className="hw-button hw-fold-key hw-pin-key flex-none"
						data-gl="key"
						data-gl-pressed={pinned ? "" : undefined}
					>
						P
					</button>
				</div>
				<div
					className="hw-live-lane relative overflow-hidden"
					style={{ height: Math.max(ROW_HEIGHT, packed.count * lane + 4) }}
				>
					<GridLines ticks={ticks} span={span} />
					{loading && !row.traces.length ? (
						<span className="hw-glass-dim absolute inset-y-0 left-2 flex items-center text-xs">
							Loading
						</span>
					) : null}
					<div className="hw-live-reel absolute inset-0">
						{row.traces.map((t, i) => (
							<button
								key={t.id}
								type="button"
								className="hw-clip hw-live-clip absolute"
								data-level={t.level}
								data-running={isOpen(t, now) ? "" : undefined}
								style={{
									...clipStyle(epoch, t.timestamp, endOf(t, now)),
									...hueStyle(t.name),
									top: (packed.lanes[i] ?? 0) * lane + 2,
									height: lane - 2,
								}}
								title={traceTitle(t, now)}
								onClick={(e) =>
									onPreview({ kind: "trace", row: row.key, trace: t.id }, e)
								}
							>
								<span className="hw-live-label relative block truncate text-xs leading-[12px]">
									{t.name ? <AliasText text={t.name} /> : null}
								</span>
							</button>
						))}
					</div>
				</div>
			</div>
			{open ? (
				<RowDetail
					row={row.key}
					traces={visible}
					view={view}
					loading={loading}
					unfolded={unfolded}
					onPreview={onPreview}
				/>
			) : null}
		</li>
	);
}

type ObservationNode = TreeNode<LiveObservation>;

type DetailItem =
	| { kind: "band"; trace: LiveTrace; lane: number }
	| {
			kind: "observation";
			observation: LiveObservation;
			trace: string;
			children: number;
			lane: number;
	  };

/** A rectangle in time and lanes; its items have lanes from its top. */
type Block = { from: number; to: number; height: number; items: DetailItem[] };
type Span = { from: number; to: number };

/** Blocks off screen take no lanes. */
const inView = (blocks: Block[], view: Span) =>
	blocks.filter((b) => b.from < view.to && b.to > view.from);

/**
 * Packs blocks: each goes to the highest lane where it overlaps no block
 * before it, so a block stays as near the top as its time allows.
 */
function packBlocks(blocks: Block[]): Block {
	const placed: { from: number; to: number; top: number; height: number }[] =
		[];
	const items: DetailItem[] = [];
	for (const block of [...blocks].sort((a, b) => a.from - b.from)) {
		let top = 0;
		for (;;) {
			const hit = placed.find(
				(p) =>
					p.from < block.to &&
					block.from < p.to &&
					p.top < top + block.height &&
					top < p.top + p.height,
			);
			if (!hit) break;
			top = hit.top + hit.height;
		}
		placed.push({ ...block, top });
		for (const item of block.items)
			items.push({ ...item, lane: item.lane + top });
	}
	return {
		from: Math.min(...placed.map((p) => p.from)),
		to: Math.max(...placed.map((p) => p.to)),
		height: Math.max(0, ...placed.map((p) => p.top + p.height)),
		items,
	};
}

/** An observation on top, and, when unfolded, its children packed under it. */
function observationBlock(
	{ observation, children: kids }: ObservationNode,
	trace: string,
	unfolded: ReadonlySet<string>,
	now: number,
	gap: number,
	view: Span,
): Block {
	const at = spanOf(observation.startTime, observation.endTime, now);
	const self: DetailItem = {
		kind: "observation",
		observation,
		trace,
		children: kids.length,
		lane: 0,
	};
	const to = Math.max(at.to, at.from + gap);
	if (!kids.length || !unfolded.has(observation.id))
		return { from: at.from, to, height: 1, items: [self] };
	const below = packBlocks(
		inView(
			kids.map((k) => observationBlock(k, trace, unfolded, now, gap, view)),
			view,
		),
	);
	return {
		from: Math.min(at.from, below.from),
		to: Math.max(to, below.to),
		height: 1 + below.height,
		items: [self, ...below.items.map((i) => ({ ...i, lane: i.lane + 1 }))],
	};
}

function traceBlock(
	trace: LiveTrace,
	unfolded: ReadonlySet<string>,
	now: number,
	gap: number,
	view: Span,
): Block {
	// The root span repeats the trace, so a trace unfolds to its children.
	const top = buildTree(trace.observations);
	const first =
		top.length === 1 && top[0]?.children.length ? top[0].children : top;
	const inner = packBlocks(
		inView(
			first.map((o) => observationBlock(o, trace.id, unfolded, now, gap, view)),
			view,
		),
	);
	const at = spanOf(trace.timestamp, endOf(trace, now), now);
	return {
		from: Math.min(at.from, inner.from),
		to: Math.max(at.to, inner.to) + 4 * gap,
		// Half a lane under each trace keeps the traces apart.
		height: Math.max(1, inner.height) + 0.5,
		items: [{ kind: "band", trace, lane: 0 }, ...inner.items],
	};
}

const DETAIL_LANE = 16;
const DETAIL_CLIP = 12;
const DETAIL_TOP = 6;

/**
 * The observations of a row's traces, each trace under its own clip. A trace
 * shows its first observations; an unfolded observation shows its children
 * under it.
 */
function RowDetail({
	row,
	traces,
	view,
	loading,
	unfolded,
	onPreview,
}: {
	row: string;
	traces: LiveTrace[];
	view: View;
	loading: boolean;
	unfolded: ReadonlySet<string>;
	onPreview: OnPreview;
}) {
	const { epoch, now, edge, ticks, span, laneWidth } = view;
	// A clip is at least 3px wide. Blocks that only touch share a lane, so
	// steps that run one after the other do not look parallel.
	const gap = (span * 3) / Math.max(1, laneWidth);
	const layout = packBlocks(
		traces.map((t) =>
			traceBlock(t, unfolded, now, gap, { from: edge - span, to: edge }),
		),
	);
	return (
		<div
			className="hw-live-track grid"
			style={{ gridTemplateColumns: COLUMNS }}
		>
			<div className="hw-track-head" />
			<div
				className="hw-live-lane relative overflow-hidden"
				style={{
					height: Math.max(24, layout.height * DETAIL_LANE + DETAIL_TOP + 2),
				}}
			>
				<GridLines ticks={ticks} span={span} />
				{traces.length === 0 && !loading ? (
					<span className="hw-glass-dim absolute inset-y-0 left-2 flex items-center text-xs">
						No traces in view. Drag the timeline to see older traces.
					</span>
				) : null}
				<div className="hw-live-reel absolute inset-0">
					{layout.items.map((item) =>
						item.kind === "band" ? (
							<span
								key={`band-${item.trace.id}`}
								className="hw-live-band absolute"
								style={{
									...hueStyle(item.trace.name),
									...clipStyle(
										epoch,
										item.trace.timestamp,
										endOf(item.trace, now),
									),
									top: DETAIL_TOP + item.lane * DETAIL_LANE - 4,
									height: 2,
								}}
							/>
						) : (
							<button
								key={item.observation.id}
								type="button"
								className="hw-clip hw-live-clip absolute"
								data-kind={CLIP_KIND[item.observation.type] ?? "span"}
								data-level={item.observation.level}
								data-running={item.observation.endTime ? undefined : ""}
								style={{
									...clipStyle(
										epoch,
										item.observation.startTime,
										item.observation.endTime,
									),
									top: DETAIL_TOP + item.lane * DETAIL_LANE,
									height: DETAIL_CLIP,
								}}
								title={`${item.observation.name} · ${item.observation.type}`}
								aria-expanded={
									item.children ? unfolded.has(item.observation.id) : undefined
								}
								onClick={(e) =>
									onPreview(
										{
											kind: "observation",
											row,
											trace: item.trace,
											id: item.observation.id,
										},
										e,
									)
								}
							>
								<span className="hw-live-label relative block truncate text-[10px] leading-[12px]">
									{item.children ? (
										<span aria-hidden="true" className="mr-0.5">
											{unfolded.has(item.observation.id) ? "▾" : "▸"}
										</span>
									) : null}
									<TypeIcon
										type={item.observation.type}
										size={9}
										className="mr-0.5 align-[-1px]"
									/>
									{item.observation.name}
								</span>
							</button>
						),
					)}
				</div>
			</div>
		</div>
	);
}

/** The time; the date too when it is not today. */
function formatWhen(iso: string) {
	const at = new Date(iso);
	return at.toDateString() === new Date().toDateString()
		? at.toLocaleTimeString()
		: at.toLocaleString(undefined, { dateStyle: "short", timeStyle: "medium" });
}

type OpenInTab = (path: string[], params?: Record<string, string>) => void;

/**
 * The preview of the clip or row the user clicked, at the click point. It
 * shows the panels of the page it links to, read when it opens and again
 * when the trace changes.
 */
function PreviewPopover({
	preview,
	rows,
	groupBy,
	now,
	unfolded,
	rowHref,
	traceHref,
	onUnfold,
	onClose,
}: {
	preview: PreviewAt | null;
	rows: Row[];
	groupBy: LiveGroupBy;
	now: number;
	unfolded: ReadonlySet<string>;
	rowHref: (key: string) => string | null;
	traceHref: (id: string, observation?: string) => string;
	onUnfold: (id: string) => void;
	onClose: () => void;
}) {
	const { href } = useNav();
	const narrow = useNarrow();
	const openInTab: OpenInTab = (path, params) =>
		window.open(href(path, params), "_blank", "noopener");
	const x = preview?.x ?? 0;
	const y = preview?.y ?? 0;
	const anchor = useMemo(
		() => ({
			current: {
				getBoundingClientRect: () =>
					DOMRect.fromRect({ x, y, width: 0, height: 0 }),
			},
		}),
		[x, y],
	);
	const target = preview?.target;
	const row = target && rows.find((r) => r.key === target.row);
	const trace =
		target && target.kind !== "row"
			? row?.traces.find((t) => t.id === target.trace)
			: undefined;
	const observation =
		target?.kind === "observation"
			? trace?.observations.find((o) => o.id === target.id)
			: undefined;
	let body: ReactNode = null;
	if (target?.kind === "row" && row) {
		const link = rowHref(row.key);
		body = (
			<>
				<PreviewHead
					closable={narrow}
					title={rowLabel(groupBy, row.key)}
					mono={row.key !== LIVE_NO_GROUP && groupBy !== "name"}
					actions={link ? <OpenLink href={link}>Open</OpenLink> : null}
				/>
				{groupBy === "session" && row.key !== LIVE_NO_GROUP ? (
					<SessionPreview
						key={row.key}
						id={row.key}
						version={row.lastSeen}
						open={openInTab}
					/>
				) : (
					<Screen bodyClassName="grid grid-cols-2 gap-x-6 gap-y-3 p-3 sm:grid-cols-4">
						<Field label="Group">
							{GROUPS.find((g) => g.value === groupBy)?.label}
						</Field>
						<Field label="Traces">{formatNumber(row.count)}</Field>
						<Field label="Errors">{formatNumber(row.errors)}</Field>
						<Field label="Last seen">
							{row.lastSeen ? formatWhen(row.lastSeen) : "–"}
						</Field>
					</Screen>
				)}
			</>
		);
	} else if (target?.kind === "trace" && trace) {
		body = (
			<>
				<PreviewHead
					closable={narrow}
					icon={
						<span
							className="hw-live-swatch flex-none"
							style={hueStyle(trace.name)}
						/>
					}
					title={trace.name ?? "Trace"}
					error={trace.level === "ERROR"}
					note={isOpen(trace, now) ? "Running" : undefined}
					actions={<OpenLink href={traceHref(trace.id)}>Open</OpenLink>}
				/>
				<TracePreview
					key={trace.id}
					id={trace.id}
					version={trace.updatedAt}
					open={openInTab}
				/>
			</>
		);
	} else if (target?.kind === "observation" && trace && observation) {
		const kids = trace.observations.some(
			(o) => o.parentObservationId === observation.id,
		);
		body = (
			<>
				<PreviewHead
					closable={narrow}
					icon={
						<TypeIcon
							type={observation.type}
							size={14}
							className="hw-type-icon flex-none"
							data-kind={CLIP_KIND[observation.type] ?? "span"}
						/>
					}
					title={observation.name}
					error={observation.level === "ERROR"}
					note={observation.endTime ? undefined : "Running"}
					actions={
						<>
							{kids ? (
								<PushButton
									aria-expanded={unfolded.has(observation.id)}
									onClick={() => onUnfold(observation.id)}
								>
									{unfolded.has(observation.id) ? "Fold" : "Unfold"}
								</PushButton>
							) : null}
							<OpenLink href={traceHref(trace.id, observation.id)}>
								Open
							</OpenLink>
						</>
					}
				/>
				<TracePreview
					key={observation.id}
					id={trace.id}
					version={trace.updatedAt}
					observation={observation.id}
					open={openInTab}
				/>
			</>
		);
	}
	const onOpenChange = (open: boolean) => {
		if (!open) onClose();
	};
	// The preview shrinks to the room it gets, so it never flips by itself: it
	// opens on the side of the click with more room.
	// Its own hardware root lights its keys on its own canvas, so they scroll
	// and clip with the preview.
	const inner = (
		<HardwareRoot theme={preview?.theme ?? "dark"} className="hw-preview">
			<div className="flex flex-col gap-2 p-2">{body}</div>
		</HardwareRoot>
	);
	if (narrow)
		return (
			<Dialog.Root open={!!body} onOpenChange={onOpenChange}>
				<Dialog.Portal>
					<HardwareLayer>
						<Dialog.Overlay className="hw-drawer-overlay fixed inset-0 z-50" />
						<Dialog.Content
							className="hw-drawer fixed inset-x-0 bottom-0 z-50"
							aria-describedby={undefined}
						>
							<Dialog.Title className="sr-only">Preview</Dialog.Title>
							{inner}
						</Dialog.Content>
					</HardwareLayer>
				</Dialog.Portal>
			</Dialog.Root>
		);
	return (
		<Popover.Root open={!!body} onOpenChange={onOpenChange}>
			<Popover.Anchor virtualRef={anchor} />
			<Popover.Portal>
				<HardwareLayer>
					<Popover.Content
						className="hw-popover z-50 w-[min(34rem,calc(100vw-16px))]"
						side={y > window.innerHeight / 2 ? "top" : "bottom"}
						align="start"
						sideOffset={8}
						collisionPadding={8}
					>
						{inner}
					</Popover.Content>
				</HardwareLayer>
			</Popover.Portal>
		</Popover.Root>
	);
}

const NARROW = "(max-width: 639px)";

/** True on a narrow screen, where the preview is a drawer. */
function useNarrow() {
	return useSyncExternalStore(
		(onChange) => {
			const list = matchMedia(NARROW);
			list.addEventListener("change", onChange);
			return () => list.removeEventListener("change", onChange);
		},
		() => matchMedia(NARROW).matches,
		() => false,
	);
}

function PreviewHead({
	icon,
	title,
	mono,
	error,
	note,
	actions,
	closable,
}: {
	icon?: ReactNode;
	title: string;
	mono?: boolean;
	error?: boolean;
	note?: string;
	actions: ReactNode;
	/** A drawer has a key that closes it. */
	closable?: boolean;
}) {
	return (
		<div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
			<NamePlate
				level={error ? "ERROR" : undefined}
				className="min-w-0 flex-1 basis-56"
			>
				<span className="flex min-w-0 items-center gap-2">
					{icon}
					<span
						className={cn("min-w-0 truncate", mono && "font-mono")}
						title={title}
					>
						<AliasText text={title} />
					</span>
				</span>
			</NamePlate>
			{note ? <span className="hw-silk hw-silk-dim">{note}</span> : null}
			<div className="ml-auto flex flex-none items-center gap-2">
				{actions}
				{closable ? (
					<Dialog.Close asChild>
						<PushButton aria-label="Close the preview">✕</PushButton>
					</Dialog.Close>
				) : null}
			</div>
		</div>
	);
}

/**
 * The trace page in small: its summary, its tracks, and the inspector of the
 * selected track. `version` reads the trace again.
 */
function TracePreview({
	id,
	version,
	observation,
	open,
}: {
	id: string;
	version: string;
	observation?: string;
	open: OpenInTab;
}) {
	const client = useClient();
	const state = useAsync(
		() => client("/api/public/v2/traces/:id", { params: { id } }),
		`${id}@${version}`,
	);
	const scores = useTraceScores(id, version) ?? [];
	const [selected, setSelected] = useState(observation ?? ROOT);
	const trace = state.data?.id === id ? state.data : undefined;
	if (!trace) {
		if (!state.error) return <SignalState state="loading" title="Loading" />;
		const arriving = statusOf(state.error) === 404;
		return (
			<SignalState
				state={arriving ? "empty" : "error"}
				title={arriving ? "Arriving" : "No signal"}
				onRetry={state.reload}
			>
				{arriving
					? "Spans can take a few seconds to show."
					: errorMessage(state.error)}
			</SignalState>
		);
	}
	const picked = trace.observations.find((o) => o.id === selected);
	return (
		<AliasProvider aliases={trace.aliases}>
			<div className="hw-glass hw-preview-display flex flex-col">
				<TraceSummary trace={trace} scores={scores} open={open} compact />
				<Arrangement
					trace={trace}
					selected={picked ? picked.id : ROOT}
					onSelect={setSelected}
					compact
				/>
				{picked ? (
					<ObservationInspector
						observation={picked}
						scores={scores.filter(
							(score) => observationIdOf(score) === picked.id,
						)}
					/>
				) : (
					<TraceInspector trace={trace} />
				)}
			</div>
		</AliasProvider>
	);
}

/**
 * The session page in small: its summary and its traces; the selected trace
 * shows its input and output. `version` reads the session again.
 */
function SessionPreview({
	id,
	version,
	open,
}: {
	id: string;
	version: string;
	open: OpenInTab;
}) {
	const client = useClient();
	const state = useAsync(
		() => client("/api/public/v2/sessions/:id", { params: { id } }),
		`${id}@${version}`,
	);
	const scores = useSessionScores(id, version);
	const [selected, setSelected] = useState<string | null>(null);
	const session = state.data?.id === id ? state.data : undefined;
	if (!session)
		return state.error ? (
			<SignalState state="error" title="No signal" onRetry={state.reload}>
				{errorMessage(state.error)}
			</SignalState>
		) : (
			<SignalState state="loading" title="Loading" />
		);
	const shown = selected ?? session.traces.at(-1)?.id;
	return (
		<AliasProvider aliases={session.aliases}>
			<div className="hw-glass hw-preview-display flex flex-col">
				<SessionSummary session={session} scores={scores} open={open} compact />
				<Screen title="Conversation" bodyClassName="flex flex-col">
					<ol>
						{session.traces.map((t, index) => (
							<li key={t.id} className="hw-glass-line border-b last:border-b-0">
								<button
									type="button"
									aria-expanded={t.id === shown}
									onClick={() => setSelected(t.id)}
									className={cn(
										"flex w-full min-w-0 items-center gap-3 px-3 py-1.5 text-left text-sm",
										t.id === shown && "hw-glow-text",
									)}
								>
									<span className="hw-glass-dim w-5 flex-none text-right text-xs">
										{index + 1}
									</span>
									<LevelLed level={t.level} />
									<span className="min-w-0 flex-1 truncate">
										{t.name ? <AliasText text={t.name} /> : "Trace"}
									</span>
									<span className="hw-glass-dim flex-none text-xs">
										{formatWhen(t.timestamp)}
									</span>
									<span className="flex-none text-xs">
										{formatDuration(t.latencyMs)}
									</span>
								</button>
								{t.id === shown ? (
									<div className="hw-io grid grid-cols-1 gap-x-6 px-3 sm:grid-cols-2">
										<IoView label="Input" value={t.input} />
										<IoView label="Output" value={t.output} />
									</div>
								) : null}
							</li>
						))}
					</ol>
				</Screen>
			</div>
		</AliasProvider>
	);
}

/** A key that opens a portal page in a new tab. */
function OpenLink({ href, children }: { href: string; children: ReactNode }) {
	return (
		<a
			className="hw-button hw-silk inline-flex items-center gap-1"
			data-gl="key"
			href={href}
			target="_blank"
			rel="noreferrer"
		>
			{children}
			<span aria-hidden="true">↗</span>
			<span className="sr-only">(opens in a new tab)</span>
		</a>
	);
}
