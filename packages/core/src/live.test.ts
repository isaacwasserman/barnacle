import { describe, expect, test } from "bun:test";
import type { LiveSnapshot } from "./live.js";
import {
	MOUNT,
	basicAuth,
	createTestService,
	exportRequest,
	span,
} from "./test-helpers.js";
import type { BarnacleConfig } from "./types.js";

type Service = ReturnType<typeof createTestService>;

const traceId = (n: number) => n.toString(16).padStart(32, "0");

function liveService(live: BarnacleConfig["live"] = { intervalMs: 500 }) {
	return createTestService({ live });
}

async function ingest(
	{ handler }: Service,
	traces: {
		n: number;
		session?: string;
		user?: string;
		name?: string;
		env?: string;
		error?: boolean;
	}[],
) {
	const spans = traces.flatMap((t) => [
		span({
			traceId: traceId(t.n),
			spanId: `${t.n.toString(16).padStart(14, "0")}01`,
			name: t.name ?? "chat",
			startMs: 0,
			endMs: 100,
			error: t.error ? "boom" : undefined,
			attributes: {
				"langfuse.trace.name": t.name ?? "chat",
				...(t.session ? { "session.id": t.session } : {}),
				...(t.user ? { "user.id": t.user } : {}),
				...(t.env ? { "langfuse.environment": t.env } : {}),
			},
		}),
		span({
			traceId: traceId(t.n),
			spanId: `${t.n.toString(16).padStart(14, "0")}02`,
			parentSpanId: `${t.n.toString(16).padStart(14, "0")}01`,
			name: "llm",
			startMs: 10,
			endMs: 90,
			attributes: { "langfuse.observation.type": "generation" },
		}),
	]);
	const res = await handler.handle(
		new Request(`http://localhost${MOUNT}/api/public/otel/v1/traces`, {
			method: "POST",
			body: JSON.stringify(exportRequest(spans)),
			headers: {
				authorization: basicAuth(),
				"content-type": "application/json",
			},
		}),
	);
	expect(res.status).toBe(200);
}

async function live(
	{ handler }: Service,
	params: Record<string, string | string[]> = {},
	headers: Record<string, string> = { "x-test-user": "alice" },
) {
	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(params))
		for (const v of [value].flat()) search.append(key, v);
	const res = await handler.handle(
		new Request(`http://localhost${MOUNT}/api/public/v2/live?${search}`, {
			headers,
		}),
	);
	return { status: res.status, body: (await res.json()) as LiveSnapshot };
}

/** Moves traces (and their observations) back in time, as if ingested `agoMs` before now. */
function age({ inner }: Service, agoMs: number, ids?: number[]) {
	const at = new Date(Date.now() - agoMs).toISOString();
	const where = ids
		? `where id in (${ids.map((n) => `'${traceId(n)}'`).join(",")})`
		: "";
	const obsWhere = ids
		? `where trace_id in (${ids.map((n) => `'${traceId(n)}'`).join(",")})`
		: "";
	inner.exec(`update barnacle_traces set updated_at = '${at}' ${where}`);
	inner.exec(
		`update barnacle_observations set updated_at = '${at}' ${obsWhere}`,
	);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rowOf = (t: LiveSnapshot["traces"][number]) => t.sessionId ?? "~none";

describe("live snapshot", () => {
	test("holds the traces of the busiest rows, and summaries of the others", async () => {
		const svc = liveService({ intervalMs: 500, maxRows: 2 });
		await ingest(svc, [
			{ n: 1, session: "s-old" },
			{ n: 2, session: "s-mid" },
			{ n: 3, session: "s-new" },
			{ n: 4, session: "s-new" },
			{ n: 5 },
		]);
		age(svc, 3000, [1]);
		age(svc, 2000, [2]);
		age(svc, 1000, [5]);
		const { status, body } = await live(svc);
		expect(status).toBe(200);
		expect(body.snapshot).toBe(true);
		expect(body.settings).toMatchObject({ intervalMs: 500, maxRows: 2 });
		expect(new Set(body.traces.map(rowOf))).toEqual(
			new Set(["s-new", "~none"]),
		);
		expect(new Set(body.keys)).toEqual(new Set(["s-new", "~none"]));
		expect(body.rows.map((r) => r.key)).toEqual(["s-mid", "s-old"]);
		expect(body.rows[0]).toMatchObject({ traces: 1, errors: 0 });
		expect(body.activeRows).toBe(4);
		expect(body.traces.every((t) => t.observations.length === 0)).toBe(true);
	});

	test("marks a trace ended only when its root span has arrived", async () => {
		const svc = liveService();
		const send = (spans: ReturnType<typeof span>[]) =>
			svc.handler.handle(
				new Request(`http://localhost${MOUNT}/api/public/otel/v1/traces`, {
					method: "POST",
					body: JSON.stringify(exportRequest(spans)),
					headers: {
						authorization: basicAuth(),
						"content-type": "application/json",
					},
				}),
			);
		const root = `${"1".padStart(14, "0")}01`;
		await send([
			span({
				traceId: traceId(1),
				spanId: `${"1".padStart(14, "0")}02`,
				parentSpanId: root,
				name: "llm",
				startMs: 10,
				endMs: 90,
			}),
		]);
		expect((await live(svc)).body.traces[0]?.ended).toBe(false);
		await send([
			span({
				traceId: traceId(1),
				spanId: root,
				name: "chat",
				startMs: 0,
				endMs: 100,
			}),
		]);
		// A snapshot within intervalMs comes from the cache.
		await sleep(600);
		expect((await live(svc)).body.traces[0]?.ended).toBe(true);
	});

	test("reads a time range in the past", async () => {
		const svc = liveService();
		await ingest(svc, [
			{ n: 1, session: "a" },
			{ n: 2, session: "b" },
		]);
		// The test spans run from 0 to 100 ms after this time.
		const base = Date.parse("2026-01-01T00:00:00.000Z");
		const at = (ms: number) => new Date(base + ms).toISOString();
		const around = await live(svc, {
			from: at(-60_000),
			to: at(60_000),
			expand: "*",
		});
		expect(around.status).toBe(200);
		expect(around.body.snapshot).toBe(true);
		expect(around.body.keys.sort()).toEqual(["a", "b"]);
		expect(around.body.traces).toHaveLength(2);
		expect(around.body.traces[0]?.observations.length).toBeGreaterThan(0);
		expect(around.body.activeRows).toBe(2);

		// A trace that ended before the range starts is not in it.
		const after = await live(svc, { from: at(200), to: at(60_000) });
		expect(after.body.traces).toHaveLength(0);

		const tooLong = await live(svc, { from: at(0), to: at(16 * 60_000) });
		expect(tooLong.status).toBe(400);
		const withSince = await live(svc, {
			from: at(0),
			to: at(1000),
			since: at(0),
		});
		expect(withSince.status).toBe(400);
	});

	test("gives observations only to the traces of expand rows", async () => {
		const svc = liveService();
		await ingest(svc, [
			{ n: 1, session: "open" },
			{ n: 2, session: "closed" },
		]);
		const { body } = await live(svc, { expand: "open" });
		const open = body.traces.find((t) => t.id === traceId(1));
		expect(open?.observations.map((o) => o.type).sort()).toEqual([
			"GENERATION",
			"SPAN",
		]);
		expect(open?.observations[0]).not.toHaveProperty("input");
		expect(body.traces.find((t) => t.id === traceId(2))?.observations).toEqual(
			[],
		);
	});

	test("keeps pinned rows and skips traces older than the window", async () => {
		const svc = liveService({ intervalMs: 500, maxRows: 2 });
		await ingest(svc, [
			{ n: 1, session: "pinned" },
			{ n: 2, session: "busy" },
			{ n: 3, session: "busier" },
			{ n: 4, session: "gone" },
		]);
		age(svc, 5000, [1]);
		age(svc, 3000, [2]);
		age(svc, 2 * 60 * 60_000, [4]);
		const { body } = await live(svc, { keys: "pinned" });
		expect(new Set(body.traces.map(rowOf))).toEqual(
			new Set(["pinned", "busier"]),
		);
		expect(body.activeRows).toBe(3);
	});

	test("puts rows with errors first when asked", async () => {
		const svc = liveService({ intervalMs: 500, maxRows: 1 });
		await ingest(svc, [
			{ n: 1, session: "failed", error: true },
			{ n: 2, session: "fine" },
		]);
		age(svc, 5000, [1]);
		expect((await live(svc)).body.traces.map(rowOf)).toEqual(["fine"]);
		expect(
			(await live(svc, { errorsFirst: "1" })).body.traces.map(rowOf),
		).toEqual(["failed"]);
	});

	test("groups by user or name", async () => {
		const svc = liveService();
		await ingest(svc, [
			{ n: 1, user: "u1", name: "checkout" },
			{ n: 2, user: "u1", name: "search" },
			{ n: 3, name: "search" },
		]);
		const byUser = (await live(svc, { groupBy: "user" })).body;
		expect(byUser.groupBy).toBe("user");
		expect(byUser.activeRows).toBe(2);
		const byName = (await live(svc, { groupBy: "name", keys: "checkout" }))
			.body;
		expect(byName.activeRows).toBe(2);
		expect(byName.traces).toHaveLength(3);
	});

	test("sends the aliases of its rows and traces; search stays on raw ids", async () => {
		const svc = liveService();
		await ingest(svc, [
			{ n: 1, session: "s1", user: "u1", name: "checkout" },
			{ n: 2, session: "s2", name: "search" },
		]);
		await svc.service.registerAlias({ target: "u1", alias: "Ada" });
		await svc.service.registerAlias({ target: "s2", alias: "Second" });
		await svc.service.registerAlias({ target: "other", alias: "Unused" });
		const { body } = await live(svc);
		expect(body.aliases.map((a) => [a.target, a.alias]).sort()).toEqual([
			["s2", "Second"],
			["u1", "Ada"],
		]);
		expect((await live(svc, { q: "Ada" })).body.traces).toHaveLength(0);
	});

	test("applies the search and environment filters", async () => {
		const svc = liveService();
		await ingest(svc, [
			{ n: 1, session: "a", name: "checkout", env: "prod" },
			{ n: 2, session: "b", name: "search", env: "prod" },
			{ n: 3, session: "c", name: "checkout", env: "dev" },
		]);
		const { body } = await live(svc, {
			q: "name:checkout",
			environment: "prod",
		});
		expect(body.traces.map((t) => t.id)).toEqual([traceId(1)]);
		expect(body.activeRows).toBe(1);
	});
});

describe("live delta", () => {
	test("returns the traces and observations that changed after the cursor", async () => {
		const svc = liveService();
		await ingest(svc, [
			{ n: 1, session: "a" },
			{ n: 2, session: "b" },
		]);
		age(svc, 30_000);
		const first = (await live(svc)).body;
		expect(first.traces).toHaveLength(2);
		age(svc, 30_000);
		await ingest(svc, [{ n: 3, session: "a" }]);
		const delta = (await live(svc, { since: first.cursor, expand: "*" })).body;
		expect(delta.snapshot).toBe(false);
		expect(delta.traces.map((t) => t.id)).toEqual([traceId(3)]);
		expect(delta.traces[0]?.observations).toHaveLength(2);
		const [at, start] = delta.cursor.split("~");
		const [firstAt, firstStart] = first.cursor.split("~");
		expect(Date.parse(at as string)).toBeGreaterThanOrEqual(
			Date.parse(firstAt as string),
		);
		expect(start).toBe(firstStart);
	});

	test("an added row brings all observations of its traces, changed or not", async () => {
		const svc = liveService();
		await ingest(svc, [{ n: 1, session: "a" }]);
		age(svc, 30_000);
		const now = new Date().toISOString();
		svc.inner.exec(
			`update barnacle_observations set updated_at = '${now}' where trace_id = '${traceId(1)}' and parent_observation_id is not null`,
		);
		svc.inner.exec(`update barnacle_traces set updated_at = '${now}'`);
		const since = new Date(Date.now() - 5000).toISOString();
		const { body } = await live(svc, {
			since,
			keys: "x",
			add: "a",
			expand: "*",
		});
		expect(body.traces[0]?.observations).toHaveLength(2);
	});

	test("caps observations per trace in the query, so one trace cannot use up the limit", async () => {
		const svc = liveService({
			intervalMs: 500,
			maxObservations: 2,
			maxObservationsPerTrace: 1,
		});
		await ingest(svc, [
			{ n: 1, session: "a" },
			{ n: 2, session: "b" },
			{ n: 3, session: "c" },
		]);
		age(svc, 30_000, [1]);
		age(svc, 20_000, [2]);
		const { body } = await live(svc, { expand: "*" });
		const count = (n: number) =>
			body.traces.find((t) => t.id === traceId(n))?.observations.length;
		// The oldest trace loses its observations first.
		expect([count(1), count(2), count(3)]).toEqual([0, 1, 1]);
		expect(body.truncated).toBe(true);
	});

	test("a trace over the per-trace cap keeps its newest observations and sets truncated", async () => {
		const svc = liveService({ intervalMs: 500, maxObservationsPerTrace: 1 });
		await ingest(svc, [{ n: 1, session: "a" }]);
		const { body } = await live(svc, { expand: "*" });
		expect(body.traces[0]?.observations.map((o) => o.type)).toEqual([
			"GENERATION",
		]);
		expect(body.truncated).toBe(true);
	});

	test("a capped trace in an added row keeps the delta a delta", async () => {
		const svc = liveService({ intervalMs: 500, maxObservationsPerTrace: 1 });
		await ingest(svc, [{ n: 1, session: "a" }]);
		const since = new Date(Date.now() - 5000).toISOString();
		const { body } = await live(svc, {
			since,
			keys: "x",
			add: "a",
			expand: "*",
		});
		expect(body.snapshot).toBe(false);
		expect(body.truncated).toBe(true);
		expect(body.traces[0]?.observations).toHaveLength(1);
	});

	test("rereads a few seconds before the cursor, for late commits", async () => {
		const svc = liveService();
		await ingest(svc, [{ n: 1, session: "a" }]);
		age(svc, 2000);
		const delta = (await live(svc, { since: new Date().toISOString() })).body;
		expect(delta.traces.map((t) => t.id)).toEqual([traceId(1)]);
	});

	test("serves polls faster than the interval from one read", async () => {
		const svc = liveService({ intervalMs: 500 });
		const since = new Date(Date.now() - 10_000).toISOString();
		expect((await live(svc, { since })).body.traces).toHaveLength(0);
		await ingest(svc, [{ n: 1, session: "a" }]);
		expect((await live(svc, { since })).body.traces).toHaveLength(0);
		await sleep(550);
		expect((await live(svc, { since })).body.traces).toHaveLength(1);
	});

	test("a truncated delta comes back as a snapshot; the rows on screen come first", async () => {
		const svc = liveService();
		await ingest(svc, [{ n: 1, session: "watched" }]);
		age(svc, 2000, [1]);
		await ingest(
			svc,
			Array.from({ length: 510 }, (_, i) => ({ n: 100 + i, session: `s${i}` })),
		);
		const since = new Date(Date.now() - 60_000).toISOString();
		const plain = (await live(svc, { since })).body;
		expect(plain.snapshot).toBe(true);
		expect(plain.truncated).toBe(false);
		const watched = (await live(svc, { since, keys: "watched" })).body;
		expect(watched.traces.map((t) => t.id)).toEqual([traceId(1)]);
		expect(watched.rows).toHaveLength(100);
	});

	test("sends other rows as summaries, and the window of added rows", async () => {
		const svc = liveService();
		await ingest(svc, [
			{ n: 1, session: "shown" },
			{ n: 2, session: "new" },
		]);
		age(svc, 30_000);
		await ingest(svc, [
			{ n: 3, session: "shown" },
			{ n: 4, session: "new", error: true },
			{ n: 5, session: "other" },
		]);
		const since = new Date(Date.now() - 1000).toISOString();
		const delta = (await live(svc, { since, keys: "shown" })).body;
		expect(delta.keys).toEqual(["shown"]);
		expect(delta.traces.map((t) => t.id)).toEqual([traceId(3)]);
		expect(delta.rows.map((r) => r.key).sort()).toEqual(["new", "other"]);
		expect(delta.rows.find((r) => r.key === "new")?.errors).toBe(1);
		const added = (await live(svc, { since, keys: "shown", add: "new" })).body;
		expect(new Set(added.keys)).toEqual(new Set(["new", "shown"]));
		expect(new Set(added.traces.map((t) => t.id))).toEqual(
			new Set([traceId(2), traceId(3), traceId(4)]),
		);
		expect(added.rows.map((r) => r.key)).toEqual(["other"]);
	});
});

describe("live access and config", () => {
	test("needs a reader", async () => {
		const svc = liveService();
		expect((await live(svc, {}, {})).status).toBe(401);
		expect((await live(svc, {}, { authorization: basicAuth() })).status).toBe(
			200,
		);
	});

	test("answers 404 when live is off", async () => {
		expect((await live(liveService(false))).status).toBe(404);
	});

	test("rejects a bad groupBy or since", async () => {
		const svc = liveService();
		expect((await live(svc, { groupBy: "team" })).status).toBe(400);
		expect((await live(svc, { since: "soon" })).status).toBe(400);
	});

	test("uses the configured limits", async () => {
		const svc = liveService({
			intervalMs: 500,
			maxRows: 1,
			maxKeys: 1,
			maxTraces: 2,
			maxRowSummaries: 1,
		});
		await ingest(svc, [
			{ n: 1, session: "a" },
			{ n: 2, session: "b" },
			{ n: 3, session: "c" },
			{ n: 4, session: "c" },
			{ n: 5, session: "c" },
		]);
		const since = new Date(Date.now() - 60_000).toISOString();
		const delta = (await live(svc, { since })).body;
		expect(delta.traces).toHaveLength(2);
		expect(delta.truncated).toBe(true);
		const shown = (await live(svc, { since, keys: "a" })).body;
		expect(shown.rows).toHaveLength(1);
		expect((await live(svc, { keys: ["a", "b"] })).status).toBe(400);
		expect((await live(svc)).body.settings).toEqual({
			intervalMs: 500,
			maxRows: 1,
			windowMs: 15 * 60_000,
			idleMs: 60_000,
			transport: "sse",
		});
	});

	test("ends a view after maxViewMs", async () => {
		const svc = liveService({ intervalMs: 500, maxViewMs: 60_000 });
		const now = new Date().toISOString();
		const old = new Date(Date.now() - 61_000).toISOString();
		expect((await live(svc, { since: `${now}~${now}` })).status).toBe(200);
		expect((await live(svc, { since: `${now}~${old}` })).status).toBe(410);
		const res = await stream(svc, { "last-event-id": `${now}~${old}` });
		const events = await readEvents(res, (e) => e.length > 0);
		expect(events.map((e) => e.event)).toEqual(["end"]);
	});

	test("rejects a bad live config", () => {
		expect(() => liveService({ maxTraces: 0 })).toThrow();
	});
});

type Event = { event: string; id?: string; data?: LiveSnapshot };

/** Reads SSE events until `until` returns true or `timeoutMs` passes. */
async function readEvents(
	res: Response,
	until: (events: Event[]) => boolean,
	timeoutMs = 4000,
): Promise<Event[]> {
	const reader = (res.body as ReadableStream<Uint8Array>).getReader();
	const decoder = new TextDecoder();
	const events: Event[] = [];
	let buffer = "";
	const deadline = Date.now() + timeoutMs;
	while (!until(events) && Date.now() < deadline) {
		const next = await Promise.race([
			reader.read(),
			sleep(deadline - Date.now()).then(() => null),
		]);
		if (!next || next.done) break;
		buffer += decoder.decode(next.value, { stream: true });
		let end = buffer.indexOf("\n\n");
		while (end >= 0) {
			const block = buffer.slice(0, end);
			buffer = buffer.slice(end + 2);
			const fields = Object.fromEntries(
				block
					.split("\n")
					.filter((l) => !l.startsWith(":") && l.includes(":"))
					.map((l) => [
						l.slice(0, l.indexOf(":")),
						l.slice(l.indexOf(":") + 2),
					]),
			);
			if (fields.event)
				events.push({
					event: fields.event,
					id: fields.id,
					data: fields.data ? JSON.parse(fields.data) : undefined,
				});
			end = buffer.indexOf("\n\n");
		}
	}
	await reader.cancel();
	return events;
}

function stream(
	{ handler }: Service,
	headers: Record<string, string> = {},
	controller = new AbortController(),
) {
	return handler.handle(
		new Request(`http://localhost${MOUNT}/api/public/v2/live/stream`, {
			headers: { "x-test-user": "alice", ...headers },
			signal: controller.signal,
		}),
	);
}

describe("live stream", () => {
	test("sends a snapshot, then deltas for its rows and summaries of others", async () => {
		const svc = liveService();
		await ingest(svc, [{ n: 1, session: "a" }]);
		const res = await stream(svc);
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toBe("text/event-stream");
		setTimeout(
			() =>
				void ingest(svc, [
					{ n: 2, session: "a" },
					{ n: 3, session: "b" },
				]),
			100,
		);
		const events = await readEvents(res, (e) =>
			e.some((x) => x.event === "delta"),
		);
		expect(events[0]?.event).toBe("snapshot");
		expect(events[0]?.data?.keys).toEqual(["a"]);
		expect(events[0]?.data?.traces.map((t) => t.id)).toEqual([traceId(1)]);
		const delta = events.find((e) => e.event === "delta");
		// Trace 1 can come again once: the first delta rereads the overlap.
		expect(delta?.data?.traces.map((t) => t.id)).toContain(traceId(2));
		expect(delta?.data?.traces.map((t) => t.id)).not.toContain(traceId(3));
		expect(delta?.data?.rows.map((r) => r.key)).toEqual(["b"]);
		expect(delta?.id).toBe(delta?.data?.cursor);
	});

	test("sends each trace version once, and a new version again", async () => {
		const svc = liveService();
		const res = await stream(svc);
		setTimeout(() => void ingest(svc, [{ n: 1, session: "a" }]), 100);
		setTimeout(
			() => void ingest(svc, [{ n: 1, session: "a", error: true }]),
			1800,
		);
		const events = await readEvents(res, () => false, 3500);
		const carrying = events.filter(
			(e) =>
				e.event === "delta" && e.data?.traces.some((t) => t.id === traceId(1)),
		);
		expect(carrying).toHaveLength(2);
		expect(carrying[1]?.data?.traces[0]?.level).toBe("ERROR");
	});

	test("holds at most one unread event, then catches up in one event", async () => {
		const svc = liveService();
		const res = await stream(svc);
		for (let i = 0; i < 4; i++) {
			await ingest(svc, [{ n: 10 + i, session: `s${i}` }]);
			await sleep(550);
		}
		const events = await readEvents(res, () => false, 800);
		expect(events.length).toBeLessThanOrEqual(2);
		const ids = events.flatMap((e) => e.data?.traces.map((t) => t.id) ?? []);
		expect(new Set(ids).size).toBe(4);
	});

	test("a client that leaves during the first read causes no error", async () => {
		const svc = liveService();
		await ingest(svc, [{ n: 1, session: "a" }]);
		const errors: unknown[] = [];
		const onError = (e: unknown) => errors.push(e);
		process.on("unhandledRejection", onError);
		try {
			const controller = new AbortController();
			const res = await stream(svc, {}, controller);
			controller.abort();
			await res.body?.cancel().catch(() => {});
			await sleep(300);
		} finally {
			process.off("unhandledRejection", onError);
		}
		expect(errors).toEqual([]);
	});

	test("resumes from Last-Event-ID with a delta", async () => {
		const svc = liveService();
		await ingest(svc, [{ n: 1, session: "a" }]);
		age(svc, 30_000);
		await ingest(svc, [{ n: 2, session: "b" }]);
		const res = await stream(svc, {
			"last-event-id": new Date(Date.now() - 10_000).toISOString(),
		});
		const [first] = await readEvents(res, (e) => e.length > 0);
		expect(first?.event).toBe("delta");
		expect(first?.data?.traces.map((t) => t.id)).toEqual([traceId(2)]);
	});

	test("needs a reader", async () => {
		const svc = liveService();
		const res = await svc.handler.handle(
			new Request(`http://localhost${MOUNT}/api/public/v2/live/stream`),
		);
		expect(res.status).toBe(401);
	});
});
