import { describe, expect, test } from "bun:test";
import type { LiveSnapshot, LiveTrace } from "@barnacle/core/client";
import {
	type RowChoice,
	applyEvent,
	chooseRows,
	emptyLive,
	huePicker,
	packLanes,
	parseSse,
	rowsOf,
} from "./live.js";

const NOW = Date.parse("2026-01-01T00:10:00.000Z");
const at = (secondsAgo: number) =>
	new Date(NOW - secondsAgo * 1000).toISOString();

function trace(
	id: string,
	session: string | null,
	secondsAgo: number,
	extra: Partial<LiveTrace> = {},
): LiveTrace {
	return {
		id,
		name: "chat",
		userId: null,
		sessionId: session,
		environment: "default",
		tags: [],
		timestamp: at(secondsAgo),
		endTime: at(secondsAgo - 1),
		latencyMs: 1000,
		level: "DEFAULT",
		observationCount: 0,
		totalTokens: 0,
		totalCost: null,
		updatedAt: at(secondsAgo - 1),
		ended: true,
		observations: [],
		...extra,
	};
}

function event(extra: Partial<LiveSnapshot>): LiveSnapshot {
	return {
		cursor: "c",
		serverTime: new Date(NOW).toISOString(),
		snapshot: true,
		settings: {
			intervalMs: 1000,
			windowMs: 15 * 60_000,
			maxRows: 2,
			idleMs: 60_000,
			transport: "poll",
		},
		groupBy: "session",
		keys: [],
		traces: [],
		rows: [],
		truncated: false,
		activeRows: 0,
		aliases: [],
		...extra,
	};
}

const sticky: RowChoice = { policy: "sticky", pins: [], errorsFirst: false };

describe("applyEvent", () => {
	test("a delta adds aliases, and a snapshot replaces them", () => {
		const alias = (target: string) => ({
			id: target,
			target,
			alias: target.toUpperCase(),
			url: null,
			metadata: null,
		});
		let state = applyEvent(
			emptyLive("session"),
			event({ aliases: [alias("a")] }),
			sticky,
			NOW,
		);
		state = applyEvent(
			state,
			event({ snapshot: false, aliases: [alias("b")] }),
			sticky,
			NOW,
		);
		expect([...state.aliases.keys()]).toEqual(["a", "b"]);
		state = applyEvent(state, event({ aliases: [alias("c")] }), sticky, NOW);
		expect([...state.aliases.keys()]).toEqual(["c"]);
	});

	test("a snapshot sets the rows, and a delta merges traces and observations by id", () => {
		const obs = (id: string, name: string) => ({
			id,
			traceId: "t1",
			parentObservationId: null,
			type: "SPAN" as const,
			name,
			startTime: at(5),
			endTime: null,
			completionStartTime: null,
			level: "DEFAULT" as const,
			updatedAt: at(5),
		});
		let state = applyEvent(
			emptyLive("session"),
			event({
				keys: ["a"],
				traces: [trace("t1", "a", 5, { observations: [obs("o1", "one")] })],
			}),
			sticky,
			NOW,
		);
		expect(state.keys).toEqual(["a"]);
		state = applyEvent(
			state,
			event({
				snapshot: false,
				keys: ["a"],
				traces: [
					trace("t1", "a", 4, {
						observations: [obs("o2", "two"), { ...obs("o1", "one!") }],
					}),
				],
			}),
			sticky,
			NOW,
		);
		const rows = rowsOf(state);
		expect(rows[0]?.traces).toHaveLength(1);
		expect(rows[0]?.traces[0]?.observations.map((o) => o.name).sort()).toEqual([
			"one!",
			"two",
		]);
	});

	test("traces older than the window drop out", () => {
		const state = applyEvent(
			emptyLive("session"),
			event({
				keys: ["a"],
				traces: [trace("old", "a", 20 * 60), trace("new", "a", 5)],
			}),
			sticky,
			NOW,
		);
		expect([...state.traces.keys()]).toEqual(["new"]);
	});

	test("rows in a delta's summaries fill free places and wait for the response to their add", () => {
		let state = applyEvent(
			emptyLive("session"),
			event({ keys: ["a"], traces: [trace("t1", "a", 5)] }),
			sticky,
			NOW,
		);
		state = applyEvent(
			state,
			event({
				snapshot: false,
				keys: ["a"],
				rows: [{ key: "b", lastSeen: at(1), traces: 3, errors: 0 }],
			}),
			sticky,
			NOW,
		);
		expect(state.keys).toEqual(["a", "b"]);
		expect(state.pending).toEqual(["b"]);
		expect(rowsOf(state)[1]?.count).toBe(3);
		state = applyEvent(
			state,
			event({
				snapshot: false,
				keys: ["a", "b"],
				traces: [trace("t2", "b", 1)],
			}),
			sticky,
			NOW,
		);
		expect(state.pending).toEqual(["b"]);
		state = applyEvent(
			state,
			event({ snapshot: false, keys: ["a", "b"] }),
			sticky,
			NOW,
			["b"],
		);
		expect(state.pending).toEqual([]);
	});
});

describe("chooseRows", () => {
	const base = (keys: string[], traces: LiveTrace[]) => ({
		...emptyLive("session"),
		settings: event({}).settings,
		keys,
		traces: new Map(traces.map((t) => [t.id, t])),
	});

	test("sticky keeps an active row in its place", () => {
		const state = base(
			["a", "b"],
			[trace("1", "a", 30), trace("2", "b", 20), trace("3", "c", 1)],
		);
		expect(chooseRows(state, sticky, NOW).keys).toEqual(["a", "b"]);
	});

	test("sticky gives the place of an idle row to a newer row", () => {
		const state = base(
			["a", "b"],
			[trace("1", "a", 120), trace("2", "b", 20), trace("3", "c", 1)],
		);
		expect(chooseRows(state, sticky, NOW).keys).toEqual(["c", "b"]);
	});

	test("newest shows the rows with the latest activity", () => {
		const state = base(
			["a", "b"],
			[trace("1", "a", 30), trace("2", "b", 20), trace("3", "c", 1)],
		);
		expect(
			chooseRows(state, { ...sticky, policy: "newest" }, NOW).keys,
		).toEqual(["c", "b"]);
	});

	test("pins come first and stay, and errors first puts rows with errors next", () => {
		const state = base(
			["a", "b"],
			[
				trace("1", "a", 30),
				trace("2", "b", 20, { level: "ERROR" }),
				trace("3", "c", 1),
			],
		);
		expect(
			chooseRows(
				state,
				{ policy: "newest", pins: ["z"], errorsFirst: true },
				NOW,
			).keys,
		).toEqual(["z", "b"]);
	});
});

test("packLanes puts overlapping spans in separate lanes", () => {
	const { lanes, count } = packLanes([
		{ from: 0, to: 10 },
		{ from: 5, to: 15 },
		{ from: 10, to: 20 },
		{ from: 6, to: 7 },
	]);
	expect(count).toBe(3);
	expect(lanes).toEqual([0, 1, 0, 2]);
});

test("huePicker gives new names free colors and keeps them after a reload", () => {
	const saved = new Map<string, string>();
	const store = {
		getItem: (k: string) => saved.get(k) ?? null,
		setItem: (k: string, v: string) => void saved.set(k, v),
	};
	const pick = huePicker(store, 3);
	expect(["a", "b", "c"].map(pick)).toEqual([0, 1, 2]);
	expect(pick("a")).toBe(0);
	expect(pick("d")).toBe(0);
	expect(huePicker(store, 3)("c")).toBe(2);
});

test("parseSse reads complete events and keeps the rest", () => {
	const { events, rest } = parseSse(
		'retry: 1000\n\n: heartbeat\n\nevent: delta\nid: c1\ndata: {"a":1}\n\nevent: snap',
	);
	expect(events).toEqual([{ event: "delta", id: "c1", data: '{"a":1}' }]);
	expect(rest).toBe("event: snap");
});

test("parseSse joins a CRLF that two chunks split", () => {
	const first = parseSse('event: delta\r\ndata: {"a":1}\r');
	expect(first.events).toEqual([]);
	const second = parseSse(`${first.rest}\n\r\n`);
	expect(second.events).toEqual([
		{ event: "delta", id: undefined, data: '{"a":1}' },
	]);
	expect(second.rest).toBe("");
});
