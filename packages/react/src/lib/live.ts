import {
	type Alias,
	type LiveGroupBy,
	type LiveObservation,
	type LiveSnapshot,
	type LiveTrace,
	rowKeyOf,
} from "@barnacle/core/client";

export type RowPolicy = "sticky" | "newest";
export type RowSummary = LiveSnapshot["rows"][number];
export type LiveSettings = LiveSnapshot["settings"];

export type LiveState = {
	groupBy: LiveGroupBy;
	settings: LiveSettings | null;
	cursor: string | null;
	/** Server clock minus the local clock, in ms. */
	clockOffset: number;
	traces: Map<string, LiveTrace>;
	/** Rows off screen with new traces, from the server's summaries. */
	summaries: Map<string, RowSummary>;
	/** The rows on screen, in screen order. */
	keys: string[];
	/** Rows new on screen whose window traces have not come yet. */
	pending: string[];
	activeRows: number;
	truncated: boolean;
	/** The aliases the server sent, by target. */
	aliases: Map<string, Alias>;
};

export type RowChoice = {
	policy: RowPolicy;
	pins: string[];
	errorsFirst: boolean;
};

export function emptyLive(groupBy: LiveGroupBy): LiveState {
	return {
		groupBy,
		settings: null,
		cursor: null,
		clockOffset: 0,
		traces: new Map(),
		summaries: new Map(),
		keys: [],
		pending: [],
		activeRows: 0,
		truncated: false,
		aliases: new Map(),
	};
}

function mergeObservations(
	old: LiveObservation[],
	next: LiveObservation[],
): LiveObservation[] {
	if (!old.length) return next;
	if (!next.length) return old;
	const byId = new Map(old.map((o) => [o.id, o]));
	for (const o of next) byId.set(o.id, o);
	return [...byId.values()];
}

/**
 * Merges a snapshot or delta into the state, then picks the rows on screen.
 * `added` is the `add` list of the request that the event answers.
 */
export function applyEvent(
	state: LiveState,
	event: LiveSnapshot,
	choice: RowChoice,
	localNow = Date.now(),
	added: readonly string[] = [],
): LiveState {
	const clockOffset = Date.parse(event.serverTime) - localNow;
	const traces = event.snapshot
		? new Map<string, LiveTrace>()
		: new Map(state.traces);
	for (const t of event.traces) {
		const old = traces.get(t.id);
		traces.set(
			t.id,
			old
				? {
						...t,
						observations: mergeObservations(old.observations, t.observations),
					}
				: t,
		);
	}
	const summaries = event.snapshot
		? new Map<string, RowSummary>()
		: new Map(state.summaries);
	for (const row of event.rows) {
		const old = summaries.get(row.key);
		if (!old || old.lastSeen <= row.lastSeen) summaries.set(row.key, row);
	}
	const received = new Set(event.keys);
	const keys = event.snapshot
		? [
				...state.keys.filter((k) => received.has(k)),
				...event.keys.filter((k) => !state.keys.includes(k)),
			]
		: state.keys;
	const next: LiveState = {
		groupBy: event.groupBy,
		settings: event.settings,
		cursor: event.cursor,
		clockOffset,
		traces,
		summaries,
		keys,
		pending: event.snapshot
			? []
			: state.pending.filter((k) => !added.includes(k)),
		activeRows: event.activeRows,
		truncated: event.truncated,
		aliases: new Map([
			...(event.snapshot ? [] : state.aliases),
			...event.aliases.map((a) => [a.target, a] as const),
		]),
	};
	return chooseRows(
		prune(next, localNow + clockOffset),
		choice,
		localNow + clockOffset,
	);
}

/** The state of a range read: a still picture, so nothing is pruned. */
export function historyState(
	event: LiveSnapshot,
	localNow = Date.now(),
): LiveState {
	return {
		groupBy: event.groupBy,
		settings: event.settings,
		cursor: null,
		clockOffset: Date.parse(event.serverTime) - localNow,
		traces: new Map(event.traces.map((t) => [t.id, t])),
		summaries: new Map(event.rows.map((r) => [r.key, r])),
		keys: event.keys,
		pending: [],
		activeRows: event.activeRows,
		truncated: event.truncated,
		aliases: new Map(event.aliases.map((a) => [a.target, a])),
	};
}

/** Drops traces and summaries older than the window. */
export function prune(state: LiveState, now: number): LiveState {
	if (!state.settings) return state;
	const edge = new Date(now - state.settings.windowMs).toISOString();
	let changed = false;
	const traces = new Map(state.traces);
	for (const [id, t] of traces)
		if (t.updatedAt < edge) {
			traces.delete(id);
			changed = true;
		}
	const summaries = new Map(state.summaries);
	for (const [key, row] of summaries)
		if (row.lastSeen < edge) {
			summaries.delete(key);
			changed = true;
		}
	return changed ? { ...state, traces, summaries } : state;
}

export type Row = {
	key: string;
	traces: LiveTrace[];
	/** The latest `updatedAt` of the row's traces, or of its summary. */
	lastSeen: string;
	errors: number;
	/** Traces the server counted for the row; more than `traces` before they load. */
	count: number;
};

/** The rows on screen with their traces, newest trace first. */
export function rowsOf(state: LiveState): Row[] {
	const byKey = new Map<string, LiveTrace[]>();
	for (const t of state.traces.values()) {
		const key = rowKeyOf(state.groupBy, t);
		const list = byKey.get(key);
		if (list) list.push(t);
		else byKey.set(key, [t]);
	}
	return state.keys.map((key) => {
		const traces = (byKey.get(key) ?? []).sort((a, b) =>
			b.timestamp.localeCompare(a.timestamp),
		);
		const summary = state.summaries.get(key);
		const lastSeen = traces.reduce(
			(max, t) => (t.updatedAt > max ? t.updatedAt : max),
			summary?.lastSeen ?? "",
		);
		return {
			key,
			traces,
			lastSeen,
			errors: traces.length
				? traces.filter((t) => t.level === "ERROR").length
				: (summary?.errors ?? 0),
			count: Math.max(traces.length, summary?.traces ?? 0),
		};
	});
}

function activityOf(
	state: LiveState,
): Map<string, { at: string; errors: number }> {
	const out = new Map<string, { at: string; errors: number }>();
	for (const [key, row] of state.summaries)
		out.set(key, { at: row.lastSeen, errors: row.errors });
	for (const t of state.traces.values()) {
		const key = rowKeyOf(state.groupBy, t);
		const old = out.get(key);
		const errors = t.level === "ERROR" ? 1 : 0;
		if (!old) out.set(key, { at: t.updatedAt, errors });
		else
			out.set(key, {
				at: t.updatedAt > old.at ? t.updatedAt : old.at,
				errors: old.errors + errors,
			});
	}
	return out;
}

/**
 * Picks the rows on screen. Pins come first and always stay. `newest` shows
 * the rows with the latest activity. `sticky` keeps each row in its place
 * until it is idle for `idleMs` and a row with newer activity waits.
 * `errorsFirst` puts rows with errors before the others.
 */
export function chooseRows(
	state: LiveState,
	choice: RowChoice,
	now: number,
): LiveState {
	if (!state.settings) return state;
	const { maxRows, idleMs } = state.settings;
	const activity = activityOf(state);
	const pins = choice.pins.slice(0, maxRows);
	const pinned = new Set(pins);
	const rank = (a: string, b: string) => {
		const x = activity.get(a);
		const y = activity.get(b);
		if (choice.errorsFirst) {
			const e = Number(!!y?.errors) - Number(!!x?.errors);
			if (e) return e;
		}
		return (y?.at ?? "").localeCompare(x?.at ?? "");
	};
	const alive = (key: string) => activity.has(key);
	const candidates = [...activity.keys()]
		.filter((k) => !pinned.has(k))
		.sort(rank);
	const free = maxRows - pins.length;

	let rest: string[];
	if (choice.policy === "newest") {
		rest = candidates.slice(0, free);
	} else {
		const idleEdge = new Date(now - idleMs).toISOString();
		const shown = state.keys
			.filter((k) => !pinned.has(k) && alive(k))
			.slice(0, free);
		const onScreen = new Set(shown);
		const waiting = candidates.filter(
			(k) => !onScreen.has(k) && (activity.get(k)?.at ?? "") >= idleEdge,
		);
		rest = shown.map((key) => {
			const at = activity.get(key)?.at ?? "";
			return at < idleEdge && waiting.length
				? (waiting.shift() as string)
				: key;
		});
		for (const k of candidates) {
			if (rest.length >= free) break;
			if (!rest.includes(k)) rest.push(k);
		}
		if (choice.errorsFirst)
			rest = [
				...rest.filter((k) => activity.get(k)?.errors),
				...rest.filter((k) => !activity.get(k)?.errors),
			];
	}
	const keys = [...pins, ...rest];
	if (
		keys.length === state.keys.length &&
		keys.every((k, i) => k === state.keys[i])
	)
		return state;
	const before = new Set(state.keys);
	const loaded = new Set(
		[...state.traces.values()].map((t) => rowKeyOf(state.groupBy, t)),
	);
	const added = keys.filter((k) => !before.has(k) && !loaded.has(k));
	return {
		...state,
		keys,
		pending: [
			...new Set([...state.pending.filter((k) => keys.includes(k)), ...added]),
		],
	};
}

/**
 * Packs spans into lanes so spans that overlap in time get separate lanes.
 * Returns the lane of each span, in input order, and the lane count.
 */
export function packLanes(spans: { from: number; to: number }[]): {
	lanes: number[];
	count: number;
} {
	const ends: number[] = [];
	const order = spans
		.map((_, i) => i)
		.sort((a, b) => (spans[a]?.from ?? 0) - (spans[b]?.from ?? 0));
	const lanes = new Array<number>(spans.length).fill(0);
	for (const i of order) {
		const span = spans[i] as { from: number; to: number };
		let lane = ends.findIndex((end) => end <= span.from);
		if (lane < 0) {
			lane = ends.length;
			ends.push(span.to);
		} else ends[lane] = span.to;
		lanes[i] = lane;
	}
	return { lanes, count: Math.max(1, ends.length) };
}

const HUES = 8;
const HUE_KEY = "barnacle-live-hues";
const MAX_NAMED = 200;

type HueStore = Pick<Storage, "getItem" | "setItem">;

/**
 * Gives each new trace name the least used color, so names do not share a
 * color until there are more names than colors. It saves the choices, so a
 * name keeps its color after a reload.
 */
export function huePicker(store: HueStore | null, hues = HUES) {
	let named: Record<string, number> = {};
	try {
		named = JSON.parse(store?.getItem(HUE_KEY) ?? "{}") ?? {};
	} catch {}
	return (name: string | null): number => {
		const key = name ?? "";
		const known = named[key];
		if (known !== undefined && known < hues) return known;
		const uses = new Array<number>(hues).fill(0);
		for (const hue of Object.values(named))
			if (hue < hues) uses[hue] = (uses[hue] ?? 0) + 1;
		const hue = uses.indexOf(Math.min(...uses));
		const keys = Object.keys(named);
		if (keys.length >= MAX_NAMED)
			named = Object.fromEntries(
				keys
					.slice(keys.length - MAX_NAMED + 1)
					.map((k) => [k, named[k] as number]),
			);
		named[key] = hue;
		try {
			store?.setItem(HUE_KEY, JSON.stringify(named));
		} catch {}
		return hue;
	};
}

export const hueOf = huePicker(
	typeof localStorage === "undefined" ? null : localStorage,
);

type SseEvent = { event: string; id?: string; data: string };

/** Splits a text/event-stream buffer into complete events and the rest. */
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
	const events: SseEvent[] = [];
	// A trailing \r can be the first half of a \r\n in the next chunk.
	const whole = buffer.endsWith("\r") ? buffer.slice(0, -1) : buffer;
	const blocks = whole.replace(/\r\n?/g, "\n").split("\n\n");
	const rest = (blocks.pop() ?? "") + buffer.slice(whole.length);
	for (const block of blocks) {
		let event = "message";
		let id: string | undefined;
		const data: string[] = [];
		for (const line of block.split("\n")) {
			if (!line || line.startsWith(":")) continue;
			const colon = line.indexOf(":");
			const field = colon < 0 ? line : line.slice(0, colon);
			const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
			if (field === "event") event = value;
			else if (field === "id") id = value;
			else if (field === "data") data.push(value);
		}
		if (data.length) events.push({ event, id, data: data.join("\n") });
	}
	return { events, rest };
}

/** A trace with no root span and no update for this long counts as over. */
const STALE_MS = 5 * 60_000;

/**
 * True while a trace can still grow: its root span has not arrived, and it
 * changed recently. A trace whose process died stops counting as open.
 */
export function isOpen(trace: LiveTrace, now: number): boolean {
	return !trace.ended && now - Date.parse(trace.updatedAt) < STALE_MS;
}
