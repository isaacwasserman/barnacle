import { describe, expect, test } from "bun:test";
import { normalizeId, parseOtlpExport } from "./otlp.js";
import { exportRequest, span } from "./test-helpers.js";

const TRACE = "0af7651916cd43dd8448eb211c80319c";

describe("parseOtlpExport", () => {
	test("maps Langfuse SDK attributes to a generation and trace fields", () => {
		const { spans, rejected } = parseOtlpExport(
			exportRequest(
				[
					span({
						traceId: TRACE,
						spanId: "b7ad6b7169203331",
						name: "chat",
						startMs: 0,
						endMs: 1200,
						attributes: {
							"langfuse.observation.type": "generation",
							"langfuse.observation.model.name": "gpt-4o",
							"langfuse.observation.model.parameters": '{"temperature":0.2}',
							"langfuse.observation.input": '[{"role":"user","content":"hi"}]',
							"langfuse.observation.output":
								'{"role":"assistant","content":"hello"}',
							"langfuse.observation.usage_details": '{"input":10,"output":5}',
							"langfuse.observation.cost_details":
								'{"input":0.0001,"output":0.0002}',
							"langfuse.observation.metadata.step": "1",
							"langfuse.trace.name": "support-chat",
							"langfuse.trace.tags": ["prod", "chat"],
							"langfuse.trace.metadata": '{"tenant":"acme"}',
							"user.id": "user-1",
							"session.id": "session-1",
							"langfuse.environment": "production",
							"http.method": "POST",
						},
					}),
				],
				{ "langfuse.release": "v1.2.3" },
			),
		);
		expect(rejected).toEqual([]);
		const [parsed] = spans;
		expect(parsed?.observation).toMatchObject({
			id: "b7ad6b7169203331",
			traceId: TRACE,
			type: "GENERATION",
			model: "gpt-4o",
			modelParameters: { temperature: 0.2 },
			input: [{ role: "user", content: "hi" }],
			output: { role: "assistant", content: "hello" },
			usageDetails: { input: 10, output: 5 },
			costDetails: { input: 0.0001, output: 0.0002 },
			environment: "production",
			level: "DEFAULT",
		});
		expect(parsed?.observation.metadata).toMatchObject({
			step: 1,
			attributes: { "http.method": "POST" },
			scope: { name: "langfuse-sdk", version: "6.2.0" },
		});
		expect(parsed?.trace.explicit).toEqual({
			name: "support-chat",
			userId: "user-1",
			sessionId: "session-1",
			tags: ["prod", "chat"],
			metadata: { tenant: "acme" },
			release: "v1.2.3",
		});
		expect(parsed?.trace.fallback.name).toBe("chat");
	});

	test("reads gen_ai semantic conventions and error status", () => {
		const { spans } = parseOtlpExport(
			exportRequest([
				span({
					traceId: TRACE,
					spanId: "00f067aa0ba902b7",
					parentSpanId: "b7ad6b7169203331",
					name: "openai.chat",
					startMs: 0,
					endMs: 10,
					error: "rate limited",
					attributes: {
						"gen_ai.request.model": "gpt-4o-mini",
						"gen_ai.request.temperature": 0.5,
						"gen_ai.usage.input_tokens": 7,
						"gen_ai.usage.output_tokens": 3,
						"gen_ai.prompt.0.role": "user",
						"gen_ai.prompt.0.content": "question",
					},
				}),
			]),
		);
		const observation = spans[0]?.observation;
		expect(observation).toMatchObject({
			type: "GENERATION",
			model: "gpt-4o-mini",
			modelParameters: { temperature: 0.5 },
			usageDetails: { input: 7, output: 3 },
			input: [{ role: "user", content: "question" }],
			level: "ERROR",
			statusMessage: "rate limited",
			parentObservationId: "b7ad6b7169203331",
		});
		expect(spans[0]?.trace.fallback).toEqual({});
	});

	test("gives agent spans no usage, so model-call usage is not counted twice", () => {
		const { spans } = parseOtlpExport(
			exportRequest([
				span({
					traceId: TRACE,
					spanId: "b7ad6b7169203331",
					name: "invoke_agent mock-gpt",
					startMs: 0,
					endMs: 10,
					attributes: {
						"gen_ai.operation.name": "invoke_agent",
						"gen_ai.request.model": "gpt-4o",
						"gen_ai.usage.input_tokens": 700,
					},
				}),
				span({
					traceId: TRACE,
					spanId: "00f067aa0ba902b7",
					parentSpanId: "b7ad6b7169203331",
					name: "execute_tool search",
					startMs: 1,
					endMs: 2,
					attributes: { "gen_ai.operation.name": "execute_tool" },
				}),
			]),
		);
		expect(spans[0]?.observation).toMatchObject({
			type: "AGENT",
			model: null,
			usageDetails: null,
		});
		expect(spans[1]?.observation.type).toBe("TOOL");
	});

	test("rejects spans without ids and accepts base64 ids", () => {
		const base64Trace = Buffer.from(TRACE, "hex").toString("base64");
		const base64Span = Buffer.from("b7ad6b7169203331", "hex").toString(
			"base64",
		);
		const { spans, rejected } = parseOtlpExport(
			exportRequest([
				span({
					traceId: base64Trace,
					spanId: base64Span,
					name: "ok",
					startMs: 0,
				}),
				span({
					traceId: "nope",
					spanId: "b7ad6b7169203331",
					name: "bad",
					startMs: 0,
				}),
			]),
		);
		expect(spans[0]?.observation.traceId).toBe(TRACE);
		expect(rejected).toEqual([
			{ spanId: "b7ad6b7169203331", reason: "missing or invalid traceId" },
		]);
	});

	test("normalizeId", () => {
		expect(normalizeId("ABCDEF0123456789", 8)).toBe("abcdef0123456789");
		expect(normalizeId("", 8)).toBeNull();
	});
});
