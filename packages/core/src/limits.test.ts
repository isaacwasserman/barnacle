import { describe, expect, test } from "bun:test";
import { limitJson, limitString, limitsOf, withBodyLimits } from "./limits.js";
import {
	MOUNT,
	basicAuth,
	createTestService,
	exportRequest,
	span,
} from "./test-helpers.js";
import type { BarnacleConfig } from "./types.js";

type Service = ReturnType<typeof createTestService>;

const KIB = 1024;
const traceId = (n: number) => n.toString(16).padStart(32, "0");
const spanId = (n: number, i: number) =>
	`${n.toString(16).padStart(12, "0")}${i.toString(16).padStart(4, "0")}`;

function service(limits: BarnacleConfig["limits"]) {
	return createTestService({ limits });
}

async function ingest(
	{ handler }: Service,
	spans: ReturnType<typeof span>[],
): Promise<void> {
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

async function read({ handler }: Service, path: string) {
	const res = await handler.handle(
		new Request(`http://localhost${MOUNT}${path}`, {
			headers: { authorization: basicAuth() },
		}),
	);
	return { status: res.status, body: (await res.json()) as any };
}

describe("value limits", () => {
	const limits = limitsOf({
		limits: { maxValueBytes: 100, maxStringBytes: 10 },
	});

	test("a small value stays the same", () => {
		expect(limitJson({ a: 1 }, limits)).toBe('{"a":1}');
		expect(limitString("short", limits)).toBe("short");
	});

	test("a large value becomes a cut marker", () => {
		const text = "x".repeat(500);
		const cut = JSON.parse(limitJson(text, limits) as string);
		expect(cut["barnacle.cut"].bytes).toBe(502);
		expect(cut["barnacle.cut"].preview).toBe(`"${"x".repeat(49)}`);
	});

	test("a limit smaller than the cut marker keeps no head", () => {
		const tiny = limitsOf({ limits: { maxStringBytes: 2 } });
		expect(limitString("x".repeat(100), tiny)).toBe("…");
	});

	test("a long string is cut on a character boundary", () => {
		const cut = limitString("ééééééééé", limits);
		expect(Buffer.byteLength(cut)).toBeLessThanOrEqual(10);
		expect(cut.endsWith("…")).toBe(true);
	});

	test("ingest stores cut values", async () => {
		const svc = service({ maxValueBytes: 1 * KIB, maxStringBytes: 64 });
		await ingest(svc, [
			span({
				traceId: traceId(1),
				spanId: spanId(1, 1),
				name: "n".repeat(200),
				startMs: 0,
				endMs: 10,
				attributes: {
					"session.id": "s".repeat(200),
					"langfuse.observation.input": "i".repeat(4 * KIB),
					"langfuse.observation.output": "small",
				},
			}),
		]);
		const { body } = await read(svc, `/api/public/v2/traces/${traceId(1)}`);
		const observation = body.observations[0];
		expect(Buffer.byteLength(observation.name)).toBeLessThanOrEqual(64);
		expect(observation.input["barnacle.cut"].bytes).toBeGreaterThan(4 * KIB);
		expect(observation.output).toBe("small");
		expect(body.sessionId).toBe("s".repeat(200));
	});
});

describe("body limits", () => {
	test("a large request body gets 413", async () => {
		const svc = service({ maxRequestBytes: 100 });
		const res = await svc.handler.handle(
			new Request(`http://localhost${MOUNT}/api/public/v2/traces`, {
				method: "POST",
				body: "x".repeat(101),
				headers: { authorization: basicAuth() },
			}),
		);
		expect(res.status).toBe(413);
	});

	test("ingest has no request body limit here", async () => {
		const svc = service({ maxRequestBytes: 100 });
		await ingest(svc, [
			span({
				traceId: traceId(1),
				spanId: spanId(1, 1),
				name: "a",
				startMs: 0,
			}),
		]);
	});

	test("scores have the ingestion limit, not maxRequestBytes", async () => {
		const svc = service({ maxRequestBytes: 100 });
		const res = await svc.handler.handle(
			new Request(`http://localhost${MOUNT}/api/public/scores`, {
				method: "POST",
				body: JSON.stringify([
					{
						traceId: traceId(1),
						name: "rating",
						value: 1,
						comment: "x".repeat(500),
					},
				]),
				headers: {
					authorization: basicAuth(),
					"content-type": "application/json",
				},
			}),
		);
		expect(res.status).toBe(202);
	});

	test("a large JSON response gets 400", async () => {
		const handle = withBodyLimits(
			async () => Response.json({ data: "x".repeat(200) }),
			limitsOf({ limits: { maxResponseBytes: 100 } }),
		);
		const res = await handle(new Request("http://localhost/x"));
		expect(res.status).toBe(400);
		expect((await res.json()).message).toContain("limits.maxResponseBytes");
	});

	test("a JSON response in the limit is unchanged", async () => {
		const handle = withBodyLimits(
			async () => Response.json({ ok: true }, { status: 201 }),
			limitsOf({ limits: { maxResponseBytes: 100 } }),
		);
		const res = await handle(new Request("http://localhost/x"));
		expect(res.status).toBe(201);
		expect(await res.json()).toEqual({ ok: true });
	});
});

describe("list limits", () => {
	const big = "o".repeat(20 * KIB);

	test("trace observations stop at maxTraceObservations", async () => {
		const svc = service({ maxTraceObservations: 3 });
		await ingest(
			svc,
			[1, 2, 3, 4, 5].map((i) =>
				span({
					traceId: traceId(1),
					spanId: spanId(1, i),
					name: `s${i}`,
					startMs: i,
				}),
			),
		);
		const { body } = await read(svc, `/api/public/v2/traces/${traceId(1)}`);
		expect(body.observations.map((o: any) => o.name)).toEqual([
			"s1",
			"s2",
			"s3",
		]);
		expect(body.observationsTruncated).toBe(true);
	});

	test("trace observations stop at the response budget", async () => {
		const svc = service({ maxResponseBytes: 256 * KIB + 50 * KIB });
		await ingest(
			svc,
			[1, 2, 3, 4, 5].map((i) =>
				span({
					traceId: traceId(1),
					spanId: spanId(1, i),
					name: `s${i}`,
					startMs: i,
					attributes: { "langfuse.observation.output": big },
				}),
			),
		);
		const { status, body } = await read(
			svc,
			`/api/public/v2/traces/${traceId(1)}`,
		);
		expect(status).toBe(200);
		expect(body.observations.map((o: any) => o.name)).toEqual(["s1", "s2"]);
		expect(body.observationsTruncated).toBe(true);
	});

	test("session traces stop at maxSessionTraces, and stats count all", async () => {
		const svc = service({ maxSessionTraces: 2 });
		await ingest(
			svc,
			[1, 2, 3].map((n) =>
				span({
					traceId: traceId(n),
					spanId: spanId(n, 1),
					name: "chat",
					startMs: n,
					endMs: n + 10,
					attributes: { "session.id": "s", "user.id": `u${n}` },
				}),
			),
		);
		const { body } = await read(svc, "/api/public/v2/sessions/s");
		expect(body.traces.map((t: any) => t.id)).toEqual([traceId(1), traceId(2)]);
		expect(body.tracesTruncated).toBe(true);
		expect(body.traceCount).toBe(3);
		expect(body.userIds.sort()).toEqual(["u1", "u2", "u3"]);
	});

	test("observation pages stop at the response budget, with a cursor", async () => {
		const svc = service({ maxResponseBytes: 256 * KIB + 50 * KIB });
		await ingest(
			svc,
			[1, 2, 3, 4, 5].map((i) =>
				span({
					traceId: traceId(1),
					spanId: spanId(1, i),
					name: `s${i}`,
					startMs: i,
					attributes: { "langfuse.observation.output": big },
				}),
			),
		);
		const names: string[] = [];
		let cursor = "";
		for (let page = 0; page < 5; page++) {
			const { body } = await read(
				svc,
				`/api/public/v2/observations?fields=core,basic,io${cursor && `&cursor=${cursor}`}`,
			);
			expect(body.data.length).toBeLessThanOrEqual(2);
			names.push(...body.data.map((o: any) => o.name));
			cursor = body.meta.cursor;
			if (!cursor) break;
		}
		expect(names).toEqual(["s5", "s4", "s3", "s2", "s1"]);
	});
});
