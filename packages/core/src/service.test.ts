import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { TableDefinition } from "futonic";
import { OAUTH_TABLES } from "futonic/oauth";
import {
	MAX_ALIASES_PER_DETAIL,
	MAX_TARGET_LENGTH,
	aliasCandidates,
} from "./aliases.js";
import { createBarnacle } from "./index.js";
import { barnacleSchema } from "./schema.js";

/** The schema's tables and the OAuth tables that futonic adds. */
const ALL_TABLES: Record<string, TableDefinition> = {
	...barnacleSchema.tables,
	...OAUTH_TABLES,
};
import {
	BASE_URL,
	KEYS,
	MCP_SECRET,
	MOUNT,
	SQLITE_DDL,
	basicAuth,
	createPostgresTestService,
	createTestService,
	exportRequest,
	fakeIdentity,
	span,
} from "./test-helpers.js";

type Handler = ReturnType<typeof createTestService>["handler"];

const T1 = "11111111111111111111111111111111";
const T2 = "22222222222222222222222222222222";
const T3 = "33333333333333333333333333333333";

function ingest(handler: Handler, body: unknown, init: RequestInit = {}) {
	return handler.handle(
		new Request(`http://localhost${MOUNT}/api/public/otel/v1/traces`, {
			method: "POST",
			body: JSON.stringify(body),
			...init,
			headers: {
				authorization: basicAuth(),
				"content-type": "application/json",
				...(init.headers as Record<string, string>),
			},
		}),
	);
}

/** A read API request as `as`: a signed-in user id, `"key"` for the key pair, or null. */
async function read<T = any>(
	handler: Handler,
	path: string,
	as: string | null = "alice",
) {
	const headers: Record<string, string> =
		as === "key"
			? { authorization: basicAuth() }
			: as
				? { "x-test-user": as }
				: {};
	const res = await handler.handle(
		new Request(`http://localhost${MOUNT}${path}`, { headers }),
	);
	return { status: res.status, body: (await res.json()) as T };
}

const DAY1 = "2026-01-01T00:00:00.000Z";
const DAY3 = "2026-01-03T00:00:00.000Z";

function metrics(handler: Handler, query: Record<string, unknown>) {
	return read(
		handler,
		`/api/public/v2/metrics?query=${encodeURIComponent(
			JSON.stringify({ fromTimestamp: DAY1, toTimestamp: DAY3, ...query }),
		)}`,
		"key",
	);
}

function seed() {
	return exportRequest([
		span({
			traceId: T1,
			spanId: "1000000000000001",
			name: "support-chat",
			startMs: 0,
			endMs: 2000,
			attributes: {
				"langfuse.trace.input": '"How do I reset my password?"',
				"user.id": "user-a",
				"session.id": "session-1",
				"langfuse.trace.tags": ["support"],
			},
		}),
		span({
			traceId: T1,
			spanId: "1000000000000002",
			parentSpanId: "1000000000000001",
			name: "llm",
			startMs: 100,
			endMs: 1500,
			attributes: {
				"langfuse.observation.type": "generation",
				"langfuse.observation.model.name": "gpt-4o",
				"langfuse.observation.usage_details": '{"input":100,"output":50}',
				"langfuse.observation.output": '"Click forgot password."',
			},
		}),
		span({
			traceId: T2,
			spanId: "2000000000000001",
			name: "summarize",
			startMs: 60_000,
			endMs: 60_500,
			error: "timeout",
			attributes: {
				"user.id": "user-b",
				"session.id": "session-1",
				"langfuse.observation.cost_details": '{"total":0.25}',
			},
		}),
		span({
			traceId: T3,
			spanId: "3000000000000001",
			name: "support-chat",
			startMs: 86_400_000,
			endMs: 86_400_300,
			attributes: { "user.id": "user-a", "langfuse.environment": "staging" },
		}),
	]);
}

async function seeded(config: Parameters<typeof createTestService>[0] = {}) {
	const ctx = createTestService({
		modelPrices: [
			{ match: /^gpt-4o/, inputPerToken: 0.0000025, outputPerToken: 0.00001 },
		],
		...config,
	});
	const res = await ingest(ctx.handler, seed());
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({});
	return ctx;
}

describe("ingestion", () => {
	test("rejects missing or wrong credentials", async () => {
		const { handler } = createTestService();
		const none = await ingest(handler, seed(), {
			headers: { authorization: "" },
		});
		expect(none.status).toBe(401);
		const wrong = await ingest(handler, seed(), {
			headers: { authorization: basicAuth({ ...KEYS, secretKey: "nope" }) },
		});
		expect(wrong.status).toBe(401);
	});

	test("refuses protobuf with 415", async () => {
		const { handler } = createTestService();
		const res = await ingest(handler, seed(), {
			headers: { "content-type": "application/x-protobuf" },
		});
		expect(res.status).toBe(415);
	});

	test("accepts gzip bodies", async () => {
		const { handler } = createTestService();
		const res = await handler.handle(
			new Request(`http://localhost${MOUNT}/api/public/otel/v1/traces`, {
				method: "POST",
				body: Bun.gzipSync(new TextEncoder().encode(JSON.stringify(seed()))),
				headers: {
					authorization: basicAuth(),
					"content-type": "application/json",
					"content-encoding": "gzip",
				},
			}),
		);
		expect(res.status).toBe(200);
		const { body } = await read(handler, "/api/public/v2/traces");
		expect(body.meta.totalItems).toBe(3);
	});

	test("reports rejected spans as a partial success", async () => {
		const { handler } = createTestService();
		const res = await ingest(
			handler,
			exportRequest([
				span({
					traceId: "bad",
					spanId: "1000000000000001",
					name: "x",
					startMs: 0,
				}),
			]),
		);
		expect(await res.json()).toMatchObject({
			partialSuccess: { rejectedSpans: 1 },
		});
	});

	test("refuses bodies above maxIngestionBytes", async () => {
		const { handler } = createTestService({ maxIngestionBytes: 100 });
		const res = await ingest(handler, seed());
		expect(res.status).toBe(413);
	});

	test("health probe", async () => {
		const { handler } = createTestService();
		const res = await handler.handle(
			new Request(`http://localhost${MOUNT}/api/public/health`),
		);
		expect(await res.json()).toEqual({ status: "OK", version: "barnacle" });
	});

	test("an update to the same span replaces it and keeps one row", async () => {
		const { handler } = await seeded();
		await ingest(
			handler,
			exportRequest([
				span({
					traceId: T1,
					spanId: "1000000000000002",
					parentSpanId: "1000000000000001",
					name: "llm-renamed",
					startMs: 100,
					endMs: 1500,
				}),
			]),
		);
		const { body } = await read(handler, `/api/public/v2/traces/${T1}`);
		expect(body.observations.map((o: any) => o.name)).toEqual([
			"support-chat",
			"llm-renamed",
		]);
		expect(body.observationCount).toBe(2);
		// The new version has no usage, so the trace drops the old version's tokens.
		expect(body.inputTokens).toBe(0);
		expect(body.outputTokens).toBe(0);
		expect(body.totalCost ?? 0).toBeCloseTo(0, 12);
	});
});

describe("ingestion modes", () => {
	const traceCount = async (handler: Handler) =>
		(await read(handler, "/api/public/v2/traces")).body.meta.totalItems;

	test("buffer mode answers before it writes, and drain writes", async () => {
		const { service, handler } = createTestService({
			ingestion: { mode: "buffer", flushIntervalMs: 60_000 },
		});
		expect((await ingest(handler, seed())).status).toBe(200);
		expect(await traceCount(handler)).toBe(0);
		expect(await service.ingestion.drain()).toEqual({ spans: 4 });
		expect(await traceCount(handler)).toBe(3);
	});

	test("a full buffer answers 503 with retry-after", async () => {
		const { handler } = createTestService({
			ingestion: { mode: "buffer", maxBufferedSpans: 2 },
		});
		const res = await ingest(handler, seed());
		expect(res.status).toBe(503);
		expect(res.headers.get("retry-after")).toBe("1");
	});

	test("queue mode stores requests until drain or a worker writes them", async () => {
		const { service, handler, inner } = createTestService({
			ingestion: { mode: "queue" },
		});
		await ingest(handler, seed());
		await ingest(handler, seed());
		expect(await traceCount(handler)).toBe(0);
		expect(await service.ingestion.drain()).toEqual({ queueRows: 2 });
		const detail = await read(handler, `/api/public/v2/traces/${T1}`);
		expect(detail.body.observationCount).toBe(2);

		await ingest(handler, seed());
		const worker = service.ingestion.startWorker({ pollIntervalMs: 5 });
		for (let i = 0; i < 100; i++) {
			const { n } = inner
				.query("select count(*) as n from barnacle_ingest_queue")
				.get() as { n: number };
			if (!n) break;
			await Bun.sleep(5);
		}
		await worker.stop();
		expect(
			inner.query("select count(*) as n from barnacle_ingest_queue").get(),
		).toEqual({ n: 0 });
	});

	test("a queued row that cannot be written is dropped, not retried forever", async () => {
		const { service, handler, inner } = createTestService({
			ingestion: { mode: "queue" },
		});
		await ingest(handler, seed());
		inner.run(
			"insert into barnacle_ingest_queue values ('bad', '0', 1, '[{\"observation\":null}]')",
		);
		expect(await service.ingestion.drain()).toEqual({ queueRows: 1 });
		expect(await traceCount(handler)).toBe(3);
		expect(
			inner.query("select count(*) as n from barnacle_ingest_queue").get(),
		).toEqual({ n: 0 });
	});

	test("startWorker needs queue mode", () => {
		const { service } = createTestService();
		expect(() => service.ingestion.startWorker()).toThrow(/queue/);
	});
});

describe("JSON keys on Postgres", () => {
	const usage = {
		input: 2,
		output: 170,
		input_cache_read: 40_000,
		input_cache_creation: 400,
	};
	const cost = {
		input: 0.000006,
		output: 0.00255,
		input_cache_read: 0.012,
		input_cache_creation: 0.0015,
		total: 0.016056,
	};
	const input = [{ role: "user", tool_calls: [{ call_id: "c1" }] }];
	const output = { finish_reason: "stop" };
	const generation = span({
		traceId: T1,
		spanId: "1000000000000001",
		name: "llm",
		startMs: 0,
		endMs: 1000,
		attributes: {
			"langfuse.observation.type": "generation",
			"langfuse.observation.model.name": "test-model",
			"langfuse.observation.model.parameters": '{"max_tokens":500}',
			"langfuse.observation.usage_details": JSON.stringify(usage),
			"langfuse.observation.input": JSON.stringify(input),
			"langfuse.observation.output": JSON.stringify(output),
			"langfuse.trace.input": JSON.stringify(input),
			"langfuse.trace.output": JSON.stringify(output),
			"langfuse.trace.metadata": '{"tenant_info":{"plan_name":"free"}}',
			"gen_ai.response.id": "response-1",
		},
	});
	const child = span({
		traceId: T1,
		spanId: "1000000000000002",
		parentSpanId: "1000000000000001",
		name: "tool",
		startMs: 100,
		endMs: 200,
		attributes: { "langfuse.trace.metadata": '{"second_batch":true}' },
	});

	const modes = [{ mode: "inline" }, { mode: "buffer" }, { mode: "queue" }];
	test.each(modes as { mode: "inline" | "buffer" | "queue" }[])(
		"$mode mode stores and returns the original keys, tokens and cost",
		async (ingestion) => {
			const { service, handler, inner } = await createPostgresTestService({
				ingestion,
				modelPrices: [
					{
						match: "test-model",
						prices: {
							input: 0.000003,
							output: 0.000015,
							input_cache_read: 0.0000003,
							input_cache_creation: 0.00000375,
						},
					},
				],
			});
			// The second batch merges into the stored trace row.
			for (const batch of [generation, child]) {
				expect((await ingest(handler, exportRequest([batch]))).status).toBe(
					200,
				);
				await service.ingestion.drain();
			}

			const observations = await inner.query(
				"select * from barnacle_observations where name = 'llm'",
			);
			expect(observations.rows[0]).toMatchObject({
				usage_details: usage,
				cost_details: cost,
				input_tokens: 40_402,
				output_tokens: 170,
				total_tokens: 40_572,
				total_cost: cost.total,
				model_parameters: { max_tokens: 500 },
				input,
				output,
				metadata: { attributes: { "gen_ai.response.id": "response-1" } },
			});
			const metadata = {
				tenant_info: { plan_name: "free" },
				second_batch: true,
			};
			const traces = await inner.query("select * from barnacle_traces");
			expect(traces.rows).toHaveLength(1);
			expect(traces.rows[0]).toMatchObject({
				metadata,
				input,
				output,
				total_tokens: 40_572,
				total_cost: cost.total,
			});

			const detail = await read(handler, `/api/public/v2/traces/${T1}`);
			expect(detail.body).toMatchObject({ metadata, input, output });
			const llm = detail.body.observations.find((o: any) => o.name === "llm");
			expect(llm).toMatchObject({
				usageDetails: usage,
				costDetails: cost,
				modelParameters: { max_tokens: 500 },
				input,
				output,
				metadata: { attributes: { "gen_ai.response.id": "response-1" } },
			});

			const v2 = await read(
				handler,
				"/api/public/v2/observations?type=GENERATION&fields=usage,metadata,io,model",
				"key",
			);
			expect(v2.body.data).toHaveLength(1);
			expect(v2.body.data[0]).toMatchObject({
				usageDetails: usage,
				costDetails: cost,
				modelParameters: { max_tokens: 500 },
				metadata: { attributes: { "gen_ai.response.id": "response-1" } },
			});
			expect(JSON.parse(v2.body.data[0].input)).toEqual(input);
			await inner.close();
		},
	);

	test("score metadata keeps its keys", async () => {
		const { handler, inner } = await createPostgresTestService();
		const metadata = { review_info: { reviewer_id: "r1" } };
		await handler.handle(
			new Request(`${BASE_URL}/api/public/scores`, {
				method: "POST",
				body: JSON.stringify({ traceId: T1, name: "ok", value: 1, metadata }),
				headers: { authorization: basicAuth() },
			}),
		);
		const { body } = await read(
			handler,
			"/api/public/v3/scores?fields=details",
			"key",
		);
		expect(body.data[0].metadata).toEqual(metadata);
		await inner.close();
	});
});

describe("read API", () => {
	test("accepts the key pair or a session that passes canAccess", async () => {
		const { handler } = await seeded({
			canAccess: ({ email }) => email === "alice@example.com",
		});
		const path = "/api/public/v2/traces";
		expect((await read(handler, path, null)).status).toBe(401);
		expect((await read(handler, path, "mallory")).status).toBe(403);
		expect((await read(handler, path, "alice")).status).toBe(200);
		expect((await read(handler, path, "key")).status).toBe(200);
		const wrong = await handler.handle(
			new Request(`http://localhost${MOUNT}${path}`, {
				headers: { authorization: basicAuth({ ...KEYS, secretKey: "nope" }) },
			}),
		);
		expect(wrong.status).toBe(401);
	});

	test("canAccess gets the identity from the identity provider", async () => {
		const calls: unknown[] = [];
		const { handler } = createTestService({
			canAccess: (identity) => {
				calls.push(identity);
				return identity.claims.emailVerified === true;
			},
		});
		const path = "/api/public/v2/traces";
		expect((await read(handler, path, "unverified-bob")).status).toBe(403);
		expect((await read(handler, path, "alice")).status).toBe(200);
		expect(calls[1]).toEqual({
			subject: "alice",
			email: "alice@example.com",
			name: "alice",
			claims: { emailVerified: true, role: "admin" },
		});
	});

	test("/signin sends the browser to the host's sign-in page", async () => {
		const { handler } = createTestService();
		const res = await handler.handle(
			new Request(
				`http://localhost${MOUNT}/signin?returnTo=${encodeURIComponent("/portal")}`,
			),
		);
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe(
			`http://localhost/login?returnTo=${encodeURIComponent("http://localhost/portal")}`,
		);
	});

	test("projects", async () => {
		const { handler } = createTestService();
		const { body } = await read(handler, "/api/public/projects", "key");
		expect(body.data[0]).toMatchObject({
			id: "barnacle",
			organization: { id: "barnacle" },
		});
	});

	test("v2 observations: field groups, prices, and order", async () => {
		const { handler } = await seeded();
		const { body } = await read(handler, "/api/public/v2/observations", "key");
		expect(body.data.map((o: any) => o.name)).toEqual([
			"support-chat",
			"summarize",
			"llm",
			"support-chat",
		]);
		const llm = body.data[2];
		expect(llm).toMatchObject({
			traceId: T1,
			projectId: "barnacle",
			type: "GENERATION",
			userId: "user-a",
			sessionId: "session-1",
			isRootObservation: false,
			inputPrice: "0.0000025",
			outputPrice: "0.00001",
		});
		expect(llm).not.toHaveProperty("input");
		expect(body.meta).toEqual({});

		const io = await read(
			handler,
			"/api/public/v2/observations?type=GENERATION&fields=core,io,usage,metrics,trace_context",
			"key",
		);
		expect(io.body.data).toHaveLength(1);
		expect(io.body.data[0]).toMatchObject({
			output: "Click forgot password.",
			usageDetails: { input: 100, output: 50 },
			latency: 1.4,
			tags: ["support"],
			traceName: "support-chat",
		});
		expect(io.body.data[0]).not.toHaveProperty("name");
	});

	test("v2 observations: filters and cursor", async () => {
		const { handler } = await seeded();
		const names = async (query: string) =>
			(
				await read(handler, `/api/public/v2/observations?${query}`, "key")
			).body.data.map((o: any) => o.name);
		expect(await names("userId=user-a")).toEqual([
			"support-chat",
			"llm",
			"support-chat",
		]);
		expect(await names("environment=staging")).toEqual(["support-chat"]);
		expect(await names("environment=staging&environment=default")).toHaveLength(
			4,
		);
		expect(await names("parentObservationId=")).toHaveLength(3);
		expect(await names("isRootObservation=false")).toEqual(["llm"]);
		expect(await names("level=ERROR")).toEqual(["summarize"]);
		const filter = (conditions: unknown) =>
			`filter=${encodeURIComponent(JSON.stringify(conditions))}`;
		expect(
			await names(
				filter([
					{ type: "number", column: "latency", operator: ">", value: 1 },
				]),
			),
		).toEqual(["llm", "support-chat"]);
		expect(
			await names(
				filter([
					{
						type: "arrayOptions",
						column: "tags",
						operator: "any of",
						value: ["support"],
					},
				]),
			),
		).toEqual(["llm", "support-chat"]);
		expect(
			await names(
				`userId=user-b&type=SPAN&${filter([
					{ type: "string", column: "userId", operator: "=", value: "user-a" },
				])}`,
			),
		).toEqual(["support-chat", "support-chat"]);
		expect(
			await names(
				`fromStartTime=2026-01-02T00:00:00Z&${filter([
					{
						type: "datetime",
						column: "startTime",
						operator: "<",
						value: "2026-01-01T00:00:01Z",
					},
				])}`,
			),
		).toEqual(["llm", "support-chat"]);
		const unknown = await read(
			handler,
			`/api/public/v2/observations?${filter([{ type: "string", column: "nope", operator: "=", value: "x" }])}`,
			"key",
		);
		expect(unknown.status).toBe(400);
		const parse = await read(
			handler,
			"/api/public/v2/observations?parseIoAsJson=true",
			"key",
		);
		expect(parse.status).toBe(400);

		const first = await read(
			handler,
			"/api/public/v2/observations?limit=3",
			"key",
		);
		expect(first.body.data).toHaveLength(3);
		const next = await read(
			handler,
			`/api/public/v2/observations?limit=3&cursor=${first.body.meta.cursor}`,
			"key",
		);
		expect(next.body.data.map((o: any) => o.name)).toEqual(["support-chat"]);
		expect(next.body.meta.cursor).toBeUndefined();
	});

	test("v2 metrics: cached tokens from the usage of each observation", async () => {
		const { handler } = createTestService();
		await ingest(
			handler,
			exportRequest([
				span({
					traceId: T1,
					spanId: "1000000000000001",
					name: "chat",
					startMs: 0,
					endMs: 10,
					attributes: {
						"gen_ai.usage.input_tokens": 1000,
						"gen_ai.usage.cache_read.input_tokens": 800,
						"gen_ai.usage.cache_creation.input_tokens": 100,
					},
				}),
				span({
					traceId: T1,
					spanId: "1000000000000002",
					name: "chat",
					startMs: 0,
					endMs: 10,
					attributes: {
						"langfuse.observation.usage_details":
							'{"input":5,"cache_read_input_tokens":20,"input_cache_creation_1h":3}',
					},
				}),
			]),
		);
		const { body } = await metrics(handler, {
			view: "observations",
			metrics: [
				{ measure: "cacheReadTokens", aggregation: "sum" },
				{ measure: "cacheWriteTokens", aggregation: "sum" },
			],
		});
		expect(body.data).toEqual([
			{ sum_cacheReadTokens: 820, sum_cacheWriteTokens: 103 },
		]);
	});

	test("v2 metrics: aggregations, dimensions, and time buckets", async () => {
		const { handler } = await seeded();
		const totals = await metrics(handler, {
			view: "traces",
			metrics: [
				{ measure: "count", aggregation: "count" },
				{ measure: "uniqueUsers", aggregation: "count" },
				{ measure: "latency", aggregation: "p50" },
				{ measure: "latency", aggregation: "max" },
				{ measure: "totalCost", aggregation: "sum" },
			],
		});
		expect(totals.body.data).toHaveLength(1);
		expect(totals.body.data[0]).toMatchObject({
			count_count: 3,
			count_uniqueUsers: 2,
			p50_latency: 500,
			max_latency: 2000,
		});

		const models = await metrics(handler, {
			view: "observations",
			dimensions: [{ field: "providedModelName" }],
			metrics: [
				{ measure: "count", aggregation: "count" },
				{ measure: "inputTokens", aggregation: "sum" },
			],
			filters: [
				{ type: "null", column: "providedModelName", operator: "is not null" },
			],
		});
		expect(models.body.data).toEqual([
			{ providedModelName: "gpt-4o", count_count: 1, sum_inputTokens: 100 },
		]);

		const daily = await metrics(handler, {
			view: "traces",
			metrics: [{ measure: "count", aggregation: "count" }],
			timeDimension: { granularity: "day" },
		});
		expect(daily.body.data).toEqual([
			{ time_dimension: "2026-01-01T00:00:00.000Z", count_count: 2 },
			{ time_dimension: "2026-01-02T00:00:00.000Z", count_count: 1 },
			{ time_dimension: "2026-01-03T00:00:00.000Z", count_count: 0 },
		]);

		const tags = await metrics(handler, {
			view: "observations",
			dimensions: [{ field: "tags" }, { field: "isRootObservation" }],
			metrics: [{ measure: "count", aggregation: "count" }],
			orderBy: [{ field: "isRootObservation", direction: "desc" }],
		});
		expect(tags.body.data).toEqual([
			{ tags: "support", isRootObservation: true, count_count: 1 },
			{ tags: "support", isRootObservation: false, count_count: 1 },
		]);

		const histogram = await metrics(handler, {
			view: "observations",
			metrics: [{ measure: "latency", aggregation: "histogram" }],
			config: { bins: 2 },
		});
		expect(histogram.body.data[0].histogram_latency).toEqual([
			[300, 1150, 2],
			[1150, 2000, 2],
		]);

		const highCardinality = await metrics(handler, {
			view: "observations",
			dimensions: [{ field: "traceId" }],
			metrics: [{ measure: "count", aggregation: "count" }],
		});
		expect(highCardinality.status).toBe(400);
	});

	test("trace detail aggregates observations, prices, and root fallbacks", async () => {
		const { handler } = await seeded();
		const { body } = await read(handler, `/api/public/v2/traces/${T1}`);
		expect(body).toMatchObject({
			id: T1,
			name: "support-chat",
			userId: "user-a",
			sessionId: "session-1",
			tags: ["support"],
			input: "How do I reset my password?",
			latencyMs: 2000,
			observationCount: 2,
			inputTokens: 100,
			outputTokens: 50,
			totalTokens: 150,
			level: "DEFAULT",
		});
		expect(body.totalCost).toBeCloseTo(100 * 0.0000025 + 50 * 0.00001, 10);
		const generation = body.observations.find(
			(o: any) => o.type === "GENERATION",
		);
		expect(generation).toMatchObject({
			model: "gpt-4o",
			output: "Click forgot password.",
		});
		expect((await read(handler, "/api/public/v2/traces/missing")).status).toBe(
			404,
		);
	});

	test("a failed child does not set the trace level", async () => {
		const { handler } = createTestService();
		await ingest(
			handler,
			exportRequest([
				span({
					traceId: T1,
					spanId: "1000000000000001",
					name: "agent",
					startMs: 0,
				}),
				span({
					traceId: T1,
					spanId: "1000000000000002",
					parentSpanId: "1000000000000001",
					name: "tool",
					startMs: 100,
					error: "query rejected",
				}),
			]),
		);
		const { body } = await read(handler, `/api/public/v2/traces/${T1}`);
		expect(body.level).toBe("DEFAULT");
		expect(body.observations.find((o: any) => o.name === "tool").level).toBe(
			"ERROR",
		);
	});

	test("lists and searches traces", async () => {
		const { handler } = await seeded();
		const all = await read(handler, "/api/public/v2/traces");
		expect(all.body.data.map((t: any) => t.id)).toEqual([T3, T2, T1]);
		expect(all.body.data[2].inputPreview).toBe("How do I reset my password?");

		const search = async (q: string) =>
			(
				await read(handler, `/api/public/v2/traces?q=${encodeURIComponent(q)}`)
			).body.data.map((t: any) => t.id);
		expect(await search("level:ERROR")).toEqual([T2]);
		expect(await search("user:user-a")).toEqual([T3, T1]);
		expect(await search("tag:support")).toEqual([T1]);
		expect(await search("model:gpt")).toEqual([T1]);
		expect(await search("latency:>1000")).toEqual([T1]);
		expect(await search("cost:>0.1")).toEqual([T2]);
		expect(await search("input:password")).toEqual([T1]);
		expect(await search("summ")).toEqual([T2]);
		expect(await search("env:staging OR level:ERROR")).toEqual([T3, T2]);
		expect(await search("NOT user:user-a")).toEqual([T2]);
		expect(await search("latency:[1000 TO 3000]")).toEqual([T1]);
		expect(await search("timestamp:>=2026-01-02")).toEqual([T3]);
		expect(
			await search('timestamp:>="2026-01-01T00:00:30Z" timestamp:<2026-01-02'),
		).toEqual([T2]);

		const bad = await read(handler, "/api/public/v2/traces?q=nope:1");
		expect(bad.status).toBe(400);

		const sorted = await read(
			handler,
			"/api/public/v2/traces?orderBy=totalCost.desc&limit=1",
		);
		expect(sorted.body.data[0].id).toBe(T2);
		expect(sorted.body.meta).toEqual({
			page: 1,
			limit: 1,
			totalItems: 3,
			totalPages: 3,
		});
		const page2 = await read(handler, "/api/public/v2/traces?limit=1&page=2");
		expect(page2.body.data[0].id).toBe(T2);

		const scoped = await read(
			handler,
			"/api/public/v2/traces?environment=staging",
		);
		expect(scoped.body.data.map((t: any) => t.id)).toEqual([T3]);
		const tagged = await read(
			handler,
			"/api/public/v2/traces?tags=support&userId=user-a",
		);
		expect(tagged.body.data.map((t: any) => t.id)).toEqual([T1]);
	});

	test("sessions and users", async () => {
		const { handler } = await seeded();
		const sessions = await read(handler, "/api/public/v2/sessions");
		expect(sessions.body.meta.totalItems).toBe(1);
		expect(sessions.body.data[0]).toMatchObject({
			id: "session-1",
			traceCount: 2,
			errorCount: 1,
		});
		expect(sessions.body.data[0].userIds.sort()).toEqual(["user-a", "user-b"]);

		const session = await read(handler, "/api/public/v2/sessions/session-1");
		expect(session.body.traces.map((t: any) => t.id)).toEqual([T1, T2]);
		expect(session.body.traces[0].output).toBeNull();

		const users = await read(handler, "/api/public/v2/users");
		expect(users.body.data.map((u: any) => [u.id, u.traceCount])).toEqual([
			["user-a", 2],
			["user-b", 1],
		]);
	});
});

test("deleteTracesBefore removes old traces and their observations", async () => {
	const { service, handler } = await seeded();
	const result = await service.serviceMethods.deleteTracesBefore({
		before: new Date("2026-01-01T12:00:00Z"),
	});
	expect(result.deletedTraces).toBe(2);
	const { body } = await read(handler, "/api/public/v2/traces");
	expect(body.data.map((t: any) => t.id)).toEqual([T3]);
});

test("a cost function prices ingested spans", async () => {
	const { handler } = await seeded({
		modelPrices: [
			{
				match: /^gpt-4o/,
				cost: ({ usage }) => ({ input: (usage.input ?? 0) * 1e-3, fee: 0.5 }),
			},
		],
	});
	const path = "/api/public/v2/observations?type=GENERATION&fields=core,usage";
	const { body } = await read(handler, path, "key");
	expect(body.data[0]).toMatchObject({
		costDetails: { input: 0.1, fee: 0.5, total: 0.6 },
		totalCost: 0.6,
		inputPrice: "0.001",
		outputPrice: null,
	});
});

test("the SQLite migration matches the schema", () => {
	const snake = (s: string) =>
		s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
	for (const table of Object.values(ALL_TABLES)) {
		const block =
			SQLITE_DDL.split(
				`CREATE TABLE IF NOT EXISTS barnacle_${table.name} (`,
			)[1]?.split(");")[0] ?? "";
		const columns = block
			.split("\n")
			.map((line) => line.trim().split(" ")[0])
			.filter(Boolean);
		expect(columns).toEqual(Object.keys(table.columns).map(snake));
	}
});

test("the SQL migrations have the schema's indexes", () => {
	const snake = (s: string) =>
		s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
	const postgres = readFileSync(
		new URL("../migrations/postgres.sql", import.meta.url),
		"utf8",
	);
	for (const ddl of [SQLITE_DDL, postgres]) {
		const declared = Object.values(ALL_TABLES).flatMap((table) =>
			(table.indexes ?? []).map(
				({
					columns,
					unique,
				}: { columns: readonly string[]; unique?: boolean }) => {
					const cols = columns.map(snake);
					const kind = unique ? "UNIQUE INDEX" : "INDEX";
					const suffix = unique ? "unique" : "idx";
					return `CREATE ${kind} IF NOT EXISTS barnacle_${table.name}_${cols.join("_")}_${suffix} ON barnacle_${table.name} (${cols.join(", ")});`;
				},
			),
		);
		const inFile = ddl
			.split("\n")
			.filter((l) => /^CREATE (UNIQUE )?INDEX/.test(l));
		expect(inFile.sort()).toEqual(declared.sort());
	}
});

describe("trace export", () => {
	const EXPORT = "/api/public/export/traces";

	test("exports the traces of each trace list filter, with observations", async () => {
		const { handler } = await seeded();
		const queries = [
			"",
			"?q=name:support-chat",
			"?q=level:ERROR",
			"?environment=staging",
			"?userId=user-a&tags=support",
			`?fromTimestamp=${encodeURIComponent("2026-01-01T00:01:00.000Z")}`,
		];
		for (const query of queries) {
			const list = await read(handler, `/api/public/v2/traces${query}`);
			const file = await read(handler, `${EXPORT}${query}`);
			expect(file.status).toBe(200);
			expect(file.body.truncated).toBe(false);
			const ids = file.body.data.map((t: { id: string }) => t.id);
			expect(ids.sort()).toEqual(
				list.body.data.map((t: { id: string }) => t.id).sort(),
			);
		}
		const { body } = await read(handler, EXPORT);
		expect(body.data.map((t: { id: string }) => t.id)).toEqual([T1, T2, T3]);
		const detail = await read(handler, `/api/public/v2/traces/${T1}`);
		expect(body.data[0].observations).toEqual(detail.body.observations);
		expect(body.data[0].input).toBe("How do I reset my password?");
	});

	test("needs a reader", async () => {
		const { handler } = await seeded();
		expect((await read(handler, EXPORT, null)).status).toBe(401);
	});

	test("stops before maxExportBytes as valid JSON", async () => {
		const { handler } = await seeded({ limits: { maxExportBytes: 2500 } });
		const res = await handler.handle(
			new Request(`http://localhost${MOUNT}${EXPORT}`, {
				headers: { "x-test-user": "alice" },
			}),
		);
		const text = await res.text();
		expect(Buffer.byteLength(text)).toBeLessThan(2600);
		const body = JSON.parse(text);
		expect(body.truncated).toBe(true);
		expect(body.data.length).toBeGreaterThan(0);
		expect(body.data.length).toBeLessThan(3);
	});

	test("streams large exports in batches of about 8 MiB", async () => {
		const { handler } = createTestService();
		const big = JSON.stringify("x".repeat(900_000));
		for (let request = 0; request < 4; request++) {
			const spans = [0, 1, 2].map((n) => {
				const i = request * 3 + n + 1;
				return span({
					traceId: i.toString(16).padStart(32, "a"),
					spanId: i.toString(16).padStart(16, "b"),
					name: "big",
					startMs: i * 1000,
					endMs: i * 1000 + 10,
					attributes: { "langfuse.observation.output": big },
				});
			});
			expect((await ingest(handler, exportRequest(spans))).status).toBe(200);
		}
		const res = await handler.handle(
			new Request(`http://localhost${MOUNT}${EXPORT}`, {
				headers: { "x-test-user": "alice" },
			}),
		);
		expect(res.headers.get("content-disposition")).toContain("attachment");
		const chunks: Uint8Array[] = [];
		const reader = (res.body as ReadableStream<Uint8Array>).getReader();
		for (let next = await reader.read(); !next.done; next = await reader.read())
			chunks.push(next.value);
		expect(chunks.length).toBeGreaterThan(1);
		for (const chunk of chunks)
			expect(chunk.byteLength).toBeLessThan(8 * 1024 * 1024 + 2_000_000);
		const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
		expect(body.data).toHaveLength(12);
		expect(body.truncated).toBe(false);
	});
});

describe("aliases", () => {
	test("registerAlias upserts on the target", async () => {
		const { service } = createTestService();
		const first = await service.registerAlias({
			target: "user-a",
			alias: "Ada",
		});
		const second = await service.registerAlias({
			target: "user-a",
			alias: "Ada Lovelace",
			url: "https://example.com/users/a",
			metadata: { plan: "pro" },
		});
		expect(second).toEqual({
			id: first.id,
			target: "user-a",
			alias: "Ada Lovelace",
			url: "https://example.com/users/a",
			metadata: { plan: "pro" },
		});
		await expect(
			service.registerAlias({ target: "", alias: "nobody" }),
		).rejects.toThrow();
		await expect(
			service.registerAlias({
				target: "x".repeat(MAX_TARGET_LENGTH + 1),
				alias: "too long",
			}),
		).rejects.toThrow();
	});

	test("lists return the aliases of their ids", async () => {
		const { service, handler } = await seeded();
		await service.registerAlias({ target: "user-a", alias: "Ada" });
		await service.registerAlias({ target: "session-1", alias: "Chat 1" });
		await service.registerAlias({ target: "unused", alias: "Nobody" });
		const targets = (body: { aliases: { target: string }[] }) =>
			body.aliases.map((a) => a.target).sort();
		const traces = await read(
			handler,
			"/api/public/v2/traces?environment=default",
		);
		expect(targets(traces.body)).toEqual(["session-1", "user-a"]);
		const users = await read(handler, "/api/public/v2/users");
		expect(targets(users.body)).toEqual(["user-a"]);
		const sessions = await read(handler, "/api/public/v2/sessions");
		expect(targets(sessions.body)).toEqual(["session-1", "user-a"]);
	});

	test("details return the aliases of text in their traces and observations", async () => {
		const { service, handler } = await seeded();
		await service.registerAlias({ target: "password", alias: "Secret" });
		await service.registerAlias({ target: "forgot", alias: "Forgot" });
		await service.registerAlias({ target: "user-b", alias: "Bob" });
		const trace = await read(handler, `/api/public/v2/traces/${T1}`);
		expect(trace.body.aliases.map((a: any) => a.alias).sort()).toEqual([
			"Forgot",
			"Secret",
		]);
		const session = await read(handler, "/api/public/v2/sessions/session-1");
		expect(session.body.aliases.map((a: any) => a.alias).sort()).toEqual([
			"Bob",
			"Secret",
		]);
	});

	test("a detail returns at most MAX_ALIASES_PER_DETAIL aliases, longest first", async () => {
		const { service, handler } = createTestService();
		const ids = Array.from(
			{ length: MAX_ALIASES_PER_DETAIL + 50 },
			(_, i) => `id-${String(i).padStart(i % 2 ? 4 : 6, "0")}`,
		);
		const res = await ingest(
			handler,
			exportRequest([
				span({
					traceId: T1,
					spanId: "1000000000000001",
					name: "many-ids",
					startMs: 0,
					endMs: 10,
					attributes: { "langfuse.trace.input": JSON.stringify(ids.join(" ")) },
				}),
			]),
		);
		expect(res.status).toBe(200);
		for (const target of ids)
			await service.registerAlias({ target, alias: target.toUpperCase() });
		const { body } = await read(handler, `/api/public/v2/traces/${T1}`);
		expect(body.aliases).toHaveLength(MAX_ALIASES_PER_DETAIL);
		expect(body.aliases[0].target).toHaveLength(9);
		expect(body.aliases.at(-1).target).toHaveLength(7);
	});

	test("alias candidates skip tokens longer than a target can be", () => {
		const long = "a".repeat(MAX_TARGET_LENGTH + 1);
		const candidates = aliasCandidates({ input: `${long} id-1`, [long]: 1 });
		expect(candidates.has("id-1")).toBe(true);
		expect([...candidates].some((c) => c.length > MAX_TARGET_LENGTH)).toBe(
			false,
		);
	});

	test("alias candidates skip blobs and the end of long strings", () => {
		const blob = `${"QUJD".repeat(400)}+id-1/${"QUJD".repeat(400)}`;
		const late = `${"word ".repeat(20_000)}id-2`;
		const candidates = aliasCandidates({ blob, late, short: "see id-3" });
		expect(candidates.has("id-1")).toBe(false);
		expect(candidates.has("id-2")).toBe(false);
		expect(candidates.has("id-3")).toBe(true);
	});

	test("a target matches a whole token, not part of one", async () => {
		const { service, handler } = await seeded();
		await service.registerAlias({ target: "user", alias: "Part" });
		await service.registerAlias({ target: "password?", alias: "Edge" });
		await service.registerAlias({
			target: "How do I reset my password?",
			alias: "Whole",
		});
		const { body } = await read(handler, `/api/public/v2/traces/${T1}`);
		expect(body.aliases.map((a: any) => a.alias)).toEqual(["Whole"]);
	});
});

function scoreRequest(
	handler: Handler,
	method: string,
	path: string,
	body?: unknown,
	auth: string | null = basicAuth(),
) {
	return handler.handle(
		new Request(`http://localhost${MOUNT}${path}`, {
			method,
			headers: {
				"content-type": "application/json",
				...(auth ? { authorization: auth } : {}),
			},
			body: body === undefined ? undefined : JSON.stringify(body),
		}),
	);
}

const postScores = (handler: Handler, body: unknown, auth?: string | null) =>
	scoreRequest(handler, "POST", "/api/public/scores", body, auth);

describe("scores", () => {
	test("a batch is stored and listed in the Langfuse v3 shape", async () => {
		const { handler } = createTestService();
		const res = await postScores(handler, [
			{
				id: "s1",
				traceId: T1,
				name: "user-feedback",
				value: 1,
				dataType: "BOOLEAN",
				comment: "Helpful",
				timestamp: "2026-01-01T00:00:01Z",
			},
			{
				id: "s2",
				traceId: T1,
				observationId: "1000000000000002",
				name: "rating",
				value: 4,
				timestamp: "2026-01-01T00:00:02Z",
			},
			{
				id: "s3",
				sessionId: "session-1",
				name: "mood",
				value: "happy",
				metadata: { channel: "web" },
				environment: "staging",
				timestamp: "2026-01-01T00:00:03Z",
			},
		]);
		expect(res.status).toBe(202);
		expect(await res.json()).toEqual({ message: "Accepted" });

		const { status, body } = await read(
			handler,
			"/api/public/v3/scores?fields=details,subject,annotation",
			"key",
		);
		expect(status).toBe(200);
		expect(body.meta).toEqual({ limit: 50 });
		expect(body.data).toHaveLength(3);
		const [mood, rating, feedback] = body.data;
		expect(feedback).toMatchObject({
			id: "s1",
			projectId: "barnacle",
			name: "user-feedback",
			value: true,
			dataType: "BOOLEAN",
			source: "API",
			environment: "default",
			timestamp: "2026-01-01T00:00:01.000Z",
			comment: "Helpful",
			configId: null,
			metadata: {},
			subject: { kind: "trace", id: T1 },
			authorUserId: null,
			queueId: null,
		});
		expect(rating).toMatchObject({
			value: 4,
			dataType: "NUMERIC",
			subject: { kind: "observation", id: "1000000000000002", traceId: T1 },
		});
		expect(mood).toMatchObject({
			value: "happy",
			dataType: "CATEGORICAL",
			environment: "staging",
			metadata: { channel: "web" },
			subject: { kind: "session", id: "session-1" },
		});

		const core = await read(handler, "/api/public/v3/scores?id=s1", "alice");
		expect(Object.keys(core.body.data[0]).sort()).toEqual(
			[
				"createdAt",
				"dataType",
				"environment",
				"id",
				"name",
				"projectId",
				"source",
				"timestamp",
				"updatedAt",
				"value",
			].sort(),
		);
	});

	test("a batch with invalid scores answers 207 and stores the valid ones", async () => {
		const { handler } = createTestService();
		const res = await postScores(handler, [
			{ traceId: T1, name: "ok", value: 1 },
			{ name: "no-subject", value: 1 },
			{ traceId: T1, sessionId: "s", name: "both", value: 1 },
			{ sessionId: "s", observationId: "o", name: "orphan", value: 1 },
			{ traceId: T1, name: "flag", value: 2, dataType: "BOOLEAN" },
			{ traceId: T1, name: "note", value: 3, dataType: "TEXT" },
			{ traceId: T1, name: "configured", value: 1, configId: "c1" },
			{ traceId: T1, name: "review", value: 1, source: "ANNOTATION" },
			{ traceId: T1, name: "env", value: 1, environment: "langfuse-x" },
		]);
		expect(res.status).toBe(207);
		const body = await res.json();
		expect(body).toMatchObject({ accepted: 1, rejected: 8 });
		expect(body.errors.map((e: any) => e.message)).toEqual([
			"scores[1]: A score needs traceId or sessionId, but not both",
			"scores[2]: A score needs traceId or sessionId, but not both",
			"scores[3]: observationId needs traceId",
			"scores[4]: A BOOLEAN value must be 0 or 1",
			"scores[5]: A TEXT value must be a string",
			"scores[6]: configId: Barnacle does not support score configs",
			"scores[7]: source: Barnacle supports only source API",
			expect.stringContaining("scores[8]: environment:"),
		]);
		const { body: listed } = await read(handler, "/api/public/v3/scores");
		expect(listed.data.map((s: any) => s.name)).toEqual(["ok"]);
	});

	test("one score object answers with its id, or 400", async () => {
		const { handler } = createTestService();
		const res = await postScores(handler, {
			traceId: T1,
			name: "user-feedback",
			value: 0,
		});
		expect(res.status).toBe(200);
		const { id } = await res.json();
		expect(id).toBeString();
		const bad = await postScores(handler, { name: "x", value: 1 });
		expect(bad.status).toBe(400);
		expect((await bad.json()).message).toBe(
			"A score needs traceId or sessionId, but not both",
		);
		expect((await postScores(handler, "text")).status).toBe(400);
	});

	test("a score sent again with its id replaces the stored score", async () => {
		const { handler } = createTestService();
		const score = { id: "s1", traceId: T1, name: "user-feedback" };
		await postScores(handler, [{ ...score, value: 1, comment: "Good" }]);
		await postScores(handler, [
			{ ...score, value: -1, comment: "Wrong answer" },
			{ ...score, value: 0 },
		]);
		const { body } = await read(
			handler,
			"/api/public/v3/scores?fields=details",
		);
		expect(body.data).toHaveLength(1);
		expect(body.data[0]).toMatchObject({ value: 0, comment: null });
	});

	test("list filters, pages and validates its query", async () => {
		const { handler } = createTestService();
		await postScores(
			handler,
			Array.from({ length: 5 }, (_, i) => ({
				id: `s${i}`,
				traceId: i < 3 ? T1 : T2,
				observationId: i === 0 ? "o1" : undefined,
				name: i % 2 ? "rating" : "user-feedback",
				value: i % 2 ? i : i % 4 ? 1 : 0,
				dataType: i % 2 ? "NUMERIC" : "BOOLEAN",
				timestamp: `2026-01-0${i + 1}T00:00:00Z`,
			})),
		);
		const ids = async (query: string) => {
			const { status, body } = await read(
				handler,
				`/api/public/v3/scores?${query}`,
			);
			expect(status).toBe(200);
			return body.data.map((s: any) => s.id);
		};
		expect(await ids(`traceId=${T1}`)).toEqual(["s2", "s1", "s0"]);
		expect(await ids(`traceId=${T1}&observationId=o1`)).toEqual(["s0"]);
		expect(await ids("name=rating")).toEqual(["s3", "s1"]);
		expect(await ids("dataType=boolean&value=true")).toEqual(["s2"]);
		expect(await ids("dataType=NUMERIC&valueMin=2")).toEqual(["s3"]);
		expect(
			await ids(
				"fromTimestamp=2026-01-02T00:00:00Z&toTimestamp=2026-01-04T00:00:00Z",
			),
		).toEqual(["s2", "s1"]);
		expect(await ids("configId=c1")).toEqual([]);

		const first = await read(handler, "/api/public/v3/scores?limit=2");
		expect(first.body.data.map((s: any) => s.id)).toEqual(["s4", "s3"]);
		const second = await read(
			handler,
			`/api/public/v3/scores?limit=2&cursor=${first.body.meta.cursor}`,
		);
		expect(second.body.data.map((s: any) => s.id)).toEqual(["s2", "s1"]);

		for (const query of [
			"limit=101",
			"fields=everything",
			"observationId=o1",
			`sessionId=x&traceId=${T1}`,
			"value=1",
			"dataType=CATEGORICAL&valueMin=1",
			"dataType=BOOLEAN&value=yes",
			"cursor=nope",
		]) {
			const { status } = await read(handler, `/api/public/v3/scores?${query}`);
			expect([query, status]).toEqual([query, 400]);
		}
	});

	test("writes need the key pair; reads take the key pair or a signed-in user", async () => {
		const { handler } = createTestService();
		const score = [{ traceId: T1, name: "x", value: 1 }];
		expect((await postScores(handler, score, null)).status).toBe(401);
		expect((await read(handler, "/api/public/v3/scores", null)).status).toBe(
			401,
		);
		expect((await read(handler, "/api/public/v3/scores", "bob")).status).toBe(
			200,
		);
		expect(
			(
				await scoreRequest(
					handler,
					"DELETE",
					"/api/public/scores/x",
					undefined,
					null,
				)
			).status,
		).toBe(401);
	});

	test("delete removes a score, and answers 404 for an unknown id", async () => {
		const { handler } = createTestService();
		await postScores(handler, [{ id: "s1", traceId: T1, name: "x", value: 1 }]);
		const del = () => scoreRequest(handler, "DELETE", "/api/public/scores/s1");
		expect((await del()).status).toBe(204);
		expect((await del()).status).toBe(404);
		const { body } = await read(handler, "/api/public/v3/scores");
		expect(body.data).toEqual([]);
	});

	test("deleteTracesBefore removes the scores of old traces and old session scores", async () => {
		const { service, handler } = await seeded();
		await postScores(handler, [
			{ id: "old-trace", traceId: T1, name: "x", value: 1 },
			{ id: "new-trace", traceId: T3, name: "x", value: 1 },
			{
				id: "old-session",
				sessionId: "session-1",
				name: "x",
				value: 1,
				timestamp: "2026-01-01T00:00:00Z",
			},
		]);
		await service.serviceMethods.deleteTracesBefore({
			before: new Date("2026-01-01T12:00:00Z"),
		});
		const { body } = await read(handler, "/api/public/v3/scores");
		expect(body.data.map((s: any) => s.id)).toEqual(["new-trace"]);
	});
});

describe("MCP", () => {
	const RESOURCE = `${BASE_URL}/mcp`;
	const METADATA = `${BASE_URL}/.well-known/oauth-protected-resource/mcp`;
	const REDIRECT = "http://127.0.0.1:7777/callback";

	type App = Awaited<ReturnType<typeof seeded>>;

	/** Follows redirects inside Barnacle like a browser signed in as `user`. */
	async function browse(
		{ handler }: App,
		user: string,
		jar: Map<string, string>,
		url: string,
		init: RequestInit = {},
	) {
		let current = url;
		let request = init;
		for (let hops = 0; hops < 10; hops++) {
			if (!current.startsWith(BASE_URL))
				return { url: current, response: null };
			const headers = new Headers(request.headers);
			headers.set("x-test-user", user);
			headers.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
			const response = await handler.handle(
				new Request(current, { ...request, headers }),
			);
			for (const cookie of response.headers.getSetCookie()) {
				const [pair = ""] = cookie.split(";");
				const index = pair.indexOf("=");
				jar.set(pair.slice(0, index), pair.slice(index + 1));
			}
			const location = response.headers.get("location");
			if (!location) return { url: current, response };
			current = new URL(location, current).href;
			request = {};
		}
		throw new Error("too many redirects");
	}

	async function token(app: App, params: Record<string, string>) {
		const res = await app.handler.handle(
			new Request(`${BASE_URL}/oauth/token`, {
				method: "POST",
				headers: { "content-type": "application/x-www-form-urlencoded" },
				body: new URLSearchParams(params),
			}),
		);
		return { status: res.status, body: await res.json() };
	}

	/** Registers a client, signs in as `user`, and allows on the consent page. */
	async function authorizeAs(app: App, user: string) {
		const registered = await app.handler.handle(
			new Request(`${BASE_URL}/oauth/reg`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					client_name: "Test client",
					redirect_uris: [REDIRECT],
					token_endpoint_auth_method: "none",
					grant_types: ["authorization_code", "refresh_token"],
					response_types: ["code"],
				}),
			}),
		);
		expect(registered.status).toBe(201);
		const clientId = (await registered.json()).client_id as string;

		const verifier = crypto.randomUUID() + crypto.randomUUID();
		const authorize = new URL(`${BASE_URL}/oauth/auth`);
		authorize.search = new URLSearchParams({
			client_id: clientId,
			response_type: "code",
			redirect_uri: REDIRECT,
			code_challenge: new Bun.CryptoHasher("sha256")
				.update(verifier)
				.digest("base64url"),
			code_challenge_method: "S256",
			scope: "read",
			resource: RESOURCE,
		}).toString();
		const jar = new Map<string, string>();
		let page = await browse(app, user, jar, authorize.href);
		if (page.response?.status === 200) {
			expect(await page.response.text()).toContain("Test client");
			page = await browse(app, user, jar, page.url, {
				method: "POST",
				headers: { "content-type": "application/x-www-form-urlencoded" },
				body: "decision=allow",
			});
		}
		return { clientId, verifier, callback: new URL(page.url).searchParams };
	}

	/** Signs in as `user` and gets tokens. */
	async function signIn(app: App, user = "alice") {
		const { clientId, verifier, callback } = await authorizeAs(app, user);
		const code = callback.get("code");
		if (!code) throw new Error(`no code: ${callback}`);
		const tokens = await token(app, {
			grant_type: "authorization_code",
			code,
			code_verifier: verifier,
			redirect_uri: REDIRECT,
			client_id: clientId,
			resource: RESOURCE,
		});
		expect(tokens.status).toBe(200);
		return {
			clientId,
			accessToken: tokens.body.access_token as string,
			refreshToken: tokens.body.refresh_token as string,
		};
	}

	async function withMcp(config: Parameters<typeof seeded>[0] = {}) {
		const app = await seeded({ mcp: { secret: MCP_SECRET }, ...config });
		return app;
	}

	async function mcp(
		handler: Handler,
		method: string,
		authorization: string,
		params: Record<string, unknown> = {},
	) {
		const res = await handler.handle(
			new Request(RESOURCE, {
				method: "POST",
				headers: {
					authorization,
					"content-type": "application/json",
					accept: "application/json, text/event-stream",
					"mcp-protocol-version": "2025-06-18",
				},
				body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
			}),
		);
		const text = await res.text();
		const data = text.startsWith("{")
			? text
			: (text.match(/^data: (.*)$/m)?.[1] ?? "null");
		return { status: res.status, headers: res.headers, body: JSON.parse(data) };
	}

	/** An app with MCP on, and a function that calls the query tool as alice. */
	async function withQuery() {
		const app = await withMcp();
		const { accessToken } = await signIn(app);
		const call = async (args: Record<string, unknown>) => {
			const { body } = await mcp(
				app.handler,
				"tools/call",
				`Bearer ${accessToken}`,
				{ name: "query", arguments: args },
			);
			return {
				isError: body.result.isError,
				data: JSON.parse(body.result.content[0].text),
			};
		};
		return { ...app, accessToken, call };
	}

	test("is off without mcp config", async () => {
		const { handler } = await seeded();
		expect((await mcp(handler, "tools/list", "Bearer x")).status).toBe(404);
		for (const url of [METADATA, `${BASE_URL}/oauth/reg`]) {
			expect((await handler.handle(new Request(url))).status).toBe(404);
		}
	});

	test("mcp needs baseUrl and an identity provider with refresh", () => {
		const database = { connection: {} as never, provider: "sqlite" as const };
		const config = { apiKey: KEYS, mcp: { secret: MCP_SECRET } };
		expect(() =>
			createBarnacle({ database, identity: fakeIdentity(), config }),
		).toThrow("Barnacle: mcp needs baseUrl.");
		expect(() =>
			createBarnacle({ database, baseUrl: BASE_URL, config }),
		).toThrow("Barnacle: mcp needs an identity provider with refresh()");
	});

	test("serves protected resource and authorization server metadata", async () => {
		const { handler } = await withMcp();
		for (const url of [
			METADATA,
			`http://localhost/.well-known/oauth-protected-resource${MOUNT}/mcp`,
		]) {
			const res = await handler.handle(new Request(url));
			expect(res.status).toBe(200);
			expect(res.headers.get("access-control-allow-origin")).toBe("*");
			expect(await res.json()).toMatchObject({
				resource: RESOURCE,
				resource_name: "Barnacle",
				authorization_servers: [`${BASE_URL}/oauth`],
				scopes_supported: ["read"],
			});
		}
		const server = await handler.handle(
			new Request(
				`http://localhost/.well-known/oauth-authorization-server${MOUNT}/oauth`,
			),
		);
		expect(await server.json()).toMatchObject({
			issuer: `${BASE_URL}/oauth`,
			registration_endpoint: `${BASE_URL}/oauth/reg`,
			code_challenge_methods_supported: ["S256"],
		});
	});

	test("needs a Barnacle access token; the key pair and a session are refused", async () => {
		const { handler } = await withMcp();
		const challenge = `Bearer resource_metadata="${METADATA}", scope="read"`;

		for (const authorization of ["", basicAuth()]) {
			const res = await mcp(handler, "tools/list", authorization);
			expect(res.status).toBe(401);
			expect(res.headers.get("www-authenticate")).toBe(challenge);
		}
		const session = await handler.handle(
			new Request(RESOURCE, {
				method: "POST",
				headers: { "x-test-user": "alice" },
			}),
		);
		expect(session.status).toBe(401);

		const wrong = await mcp(handler, "tools/list", "Bearer wrong");
		expect(wrong.status).toBe(401);
		expect(wrong.headers.get("www-authenticate")).toBe(
			`${challenge}, error="invalid_token"`,
		);
	});

	test("signs in through the host, asks for consent, and issues a token", async () => {
		const app = await withMcp();
		const { accessToken } = await signIn(app);
		const res = await mcp(app.handler, "tools/list", `Bearer ${accessToken}`);
		expect(res.status).toBe(200);
		const stored = app.inner
			.query("select key, payload from barnacle_oauth_records")
			.all() as { key: string; payload: string }[];
		expect(
			stored.some(
				(row) =>
					row.key.includes(accessToken) || row.payload.includes(accessToken),
			),
		).toBe(false);
	});

	test("canAccess refuses the user at authorization", async () => {
		const app = await withMcp({
			canAccess: (identity) => identity.subject === "alice",
		});
		const { callback } = await authorizeAs(app, "bob");
		expect(callback.get("error")).toBe("access_denied");
	});

	test("a user that the host removed cannot refresh", async () => {
		const app = await withMcp();
		const { clientId, refreshToken } = await signIn(app);
		const refresh = (refresh_token: string) =>
			token(app, {
				grant_type: "refresh_token",
				refresh_token,
				client_id: clientId,
				resource: RESOURCE,
			});
		const rotated = await refresh(refreshToken);
		expect(rotated.status).toBe(200);
		app.removedUsers.add("alice");
		const refused = await refresh(rotated.body.refresh_token);
		expect(refused.status).toBe(400);
		expect(refused.body.error).toBe("invalid_grant");
	});

	test("lists one read-only query tool", async () => {
		const { handler, accessToken } = await withQuery();
		const { status, body } = await mcp(
			handler,
			"tools/list",
			`Bearer ${accessToken}`,
		);
		expect(status).toBe(200);
		expect(body.result.tools.map((t: { name: string }) => t.name)).toEqual([
			"query",
		]);
		expect(body.result.tools[0].annotations.readOnlyHint).toBe(true);
	});

	test("query returns the read API output for each target", async () => {
		const { handler, call } = await withQuery();
		const filter = [
			{ type: "string", column: "name", operator: "contains", value: "chat" },
		];
		const observations = await call({
			target: "observations",
			params: { filter, fields: "core,basic", limit: 10 },
		});
		expect(observations.isError).toBe(false);
		expect(observations.data).toEqual(
			(
				await read(
					handler,
					`/api/public/v2/observations?fields=core,basic&limit=10&filter=${encodeURIComponent(JSON.stringify(filter))}`,
				)
			).body,
		);

		const metricsQuery = {
			view: "traces",
			metrics: [{ measure: "count", aggregation: "count" }],
			fromTimestamp: DAY1,
			toTimestamp: DAY3,
		};
		const viaMcp = await call({
			target: "metrics",
			params: metricsQuery,
		});
		expect(viaMcp.data).toEqual((await metrics(handler, metricsQuery)).body);

		const trace = await call({ target: "trace", id: T1 });
		expect(trace.data).toEqual(
			(await read(handler, `/api/public/v2/traces/${T1}`)).body,
		);

		const traces = await call({
			target: "traces",
			params: { environment: ["default", "staging"], limit: 2 },
		});
		expect(traces.data.meta.limit).toBe(2);
	});

	test("query reports read API errors as tool errors", async () => {
		const { call } = await withQuery();
		const missing = await call({ target: "trace", id: "nope" });
		expect(missing.isError).toBe(true);
		const bad = await call({
			target: "metrics",
			params: { view: "nope", metrics: [] },
		});
		expect(bad.isError).toBe(true);
	});
});
