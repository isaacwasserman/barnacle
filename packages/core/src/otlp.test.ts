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

	test("splits cached tokens out of the input, for each SDK's cache attributes", () => {
		const usageOf = (attributes: Record<string, number>) =>
			parseOtlpExport(
				exportRequest([
					span({
						traceId: TRACE,
						spanId: "00f067aa0ba902b7",
						name: "chat",
						startMs: 0,
						endMs: 10,
						attributes,
					}),
				]),
			).spans[0]?.observation.usageDetails;
		const split = {
			input: 100,
			output: 10,
			input_cache_read: 800,
			input_cache_creation: 100,
		};
		expect(
			usageOf({
				"gen_ai.usage.input_tokens": 1000,
				"gen_ai.usage.output_tokens": 10,
				"gen_ai.usage.cache_read.input_tokens": 800,
				"gen_ai.usage.cache_creation.input_tokens": 100,
			}),
		).toEqual(split);
		expect(
			usageOf({
				"ai.usage.inputTokens": 1000,
				"ai.usage.outputTokens": 10,
				"ai.usage.inputTokenDetails.cacheReadTokens": 800,
				"ai.usage.inputTokenDetails.cacheWriteTokens": 100,
			}),
		).toEqual(split);
		expect(
			usageOf({
				"llm.token_count.prompt": 1000,
				"llm.token_count.completion": 10,
				"llm.token_count.prompt_details.cache_read": 800,
				"llm.token_count.prompt_details.cache_write": 100,
			}),
		).toEqual(split);
	});

	test("reads Anthropic's cache-write TTL split from AI SDK provider metadata", () => {
		const providerMetadata = JSON.stringify({
			anthropic: {
				usage: {
					cache_creation: {
						ephemeral_5m_input_tokens: 100,
						ephemeral_1h_input_tokens: 200,
					},
				},
			},
		});
		const { spans } = parseOtlpExport(
			exportRequest([
				span({
					traceId: TRACE,
					spanId: "00f067aa0ba902b7",
					name: "chat",
					startMs: 0,
					endMs: 10,
					attributes: {
						"gen_ai.usage.input_tokens": 1000,
						"gen_ai.usage.cache_creation.input_tokens": 300,
						"ai.response.providerMetadata": providerMetadata,
					},
				}),
			]),
		);
		const observation = spans[0]?.observation;
		expect(observation?.usageDetails).toEqual({
			input: 700,
			input_cache_creation_5m: 100,
			input_cache_creation_1h: 200,
		});
		expect(observation?.metadata?.attributes).toEqual({
			"ai.response.providerMetadata": providerMetadata,
		});
	});

	test("keeps Langfuse usage that already has cache keys", () => {
		const { spans } = parseOtlpExport(
			exportRequest([
				span({
					traceId: TRACE,
					spanId: "00f067aa0ba902b7",
					name: "chat",
					startMs: 0,
					endMs: 10,
					attributes: {
						"langfuse.observation.usage_details":
							'{"input":100,"output":10,"cache_read_input_tokens":800}',
						"gen_ai.usage.cache_read.input_tokens": 800,
					},
				}),
			]),
		);
		expect(spans[0]?.observation.usageDetails).toEqual({
			input: 100,
			output: 10,
			cache_read_input_tokens: 800,
		});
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

	test("reads AI SDK system instructions, tool calls, and time to first chunk", () => {
		const { spans } = parseOtlpExport(
			exportRequest([
				span({
					traceId: TRACE,
					spanId: "00f067aa0ba902b7",
					parentSpanId: "b7ad6b7169203331",
					name: "chat gpt-4o",
					startMs: 0,
					endMs: 900,
					attributes: {
						"gen_ai.operation.name": "chat",
						"gen_ai.request.model": "gpt-4o",
						"gen_ai.system_instructions": JSON.stringify([
							{ type: "text", content: "Be brief." },
						]),
						"gen_ai.input.messages": JSON.stringify([
							{ role: "user", parts: [{ type: "text", content: "Hi" }] },
						]),
						"gen_ai.client.operation.time_to_first_chunk": 0.25,
					},
				}),
				span({
					traceId: TRACE,
					spanId: "a3ce929d0e0e4736",
					parentSpanId: "b7ad6b7169203331",
					name: "execute_tool getWeather",
					startMs: 900,
					endMs: 950,
					attributes: {
						"gen_ai.operation.name": "execute_tool",
						"gen_ai.tool.call.arguments": '{"city":"Oslo"}',
						"gen_ai.tool.call.result": '{"tempC":4}',
					},
				}),
			]),
		);
		const chat = spans[0]?.observation;
		expect(chat?.input).toEqual([
			{ role: "system", parts: [{ type: "text", content: "Be brief." }] },
			{ role: "user", parts: [{ type: "text", content: "Hi" }] },
		]);
		expect(chat?.metadata?.attributes).toBeUndefined();
		expect(
			Date.parse(chat?.completionStartTime ?? "") -
				Date.parse(chat?.startTime ?? ""),
		).toBe(250);
		expect(spans[1]?.observation).toMatchObject({
			type: "TOOL",
			input: { city: "Oslo" },
			output: { tempC: 4 },
		});
	});

	test("adds tool definitions to the input", () => {
		const weather = {
			type: "function",
			name: "getWeather",
			parameters: { type: "object" },
		};
		const { spans } = parseOtlpExport(
			exportRequest([
				span({
					traceId: TRACE,
					spanId: "00f067aa0ba902b7",
					name: "chat",
					startMs: 0,
					attributes: {
						"gen_ai.input.messages": '[{"role":"user","content":"Hi"}]',
						"gen_ai.tool.definitions": JSON.stringify([weather]),
					},
				}),
				span({
					traceId: TRACE,
					spanId: "a3ce929d0e0e4736",
					name: "ai.streamText.doStream",
					startMs: 0,
					attributes: {
						"ai.prompt.messages": '[{"role":"user","content":"Hi"}]',
						"ai.prompt.tools": [JSON.stringify(weather)],
					},
				}),
				span({
					traceId: TRACE,
					spanId: "b7ad6b7169203331",
					name: "llm",
					startMs: 0,
					attributes: {
						"input.value": '{"query":"Hi"}',
						"llm.tools.0.tool.json_schema": JSON.stringify(weather),
					},
				}),
			]),
		);
		const messages = [{ role: "user", content: "Hi" }];
		expect(spans[0]?.observation.input).toEqual({ messages, tools: [weather] });
		expect(spans[1]?.observation.input).toEqual({ messages, tools: [weather] });
		expect(spans[2]?.observation.input).toEqual({
			query: "Hi",
			tools: [weather],
		});
		for (const { observation } of spans)
			expect(observation.metadata?.attributes).toBeUndefined();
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
