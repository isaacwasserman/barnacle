import { expect, test } from "bun:test";
import { extractMessages, extractTools, pairToolResults } from "./messages.js";

test("reads OpenTelemetry GenAI parts and pairs tool results", () => {
	const messages = extractMessages([
		{ role: "user", parts: [{ type: "text", content: "Why did it fail?" }] },
		{
			role: "assistant",
			parts: [
				{
					type: "tool_call",
					id: "c1",
					name: "getRuns",
					arguments: '{"id":"exp_1"}',
				},
			],
			finish_reason: "tool_call",
		},
		{
			role: "tool",
			parts: [{ type: "tool_call_response", id: "c1", response: "Error: 429" }],
		},
	]);
	expect(messages?.[0]?.parts).toEqual([
		{ kind: "text", text: "Why did it fail?" },
	]);
	expect(messages?.[1]?.parts[0]).toEqual({
		kind: "call",
		id: "c1",
		name: "getRuns",
		args: { id: "exp_1" },
	});
	expect(messages?.[1]?.extra).toBeNull();
	const { results, visible } = pairToolResults(messages ?? []);
	expect(visible.map((m) => m.role)).toEqual(["user", "assistant"]);
	expect(results.get("c1")).toMatchObject({ value: "Error: 429", error: true });
});

test("reads OpenAI, AI SDK, and Anthropic tool shapes", () => {
	const messages = extractMessages([
		{
			role: "assistant",
			content: null,
			tool_calls: [
				{ id: "a", function: { name: "search", arguments: '{"q":"x"}' } },
			],
		},
		{ role: "tool", tool_call_id: "a", content: '{"hits":2}' },
		{
			role: "assistant",
			content: [
				{ type: "tool-call", toolCallId: "b", toolName: "f", input: {} },
			],
		},
		{
			role: "tool",
			content: [
				{
					type: "tool-result",
					toolCallId: "b",
					toolName: "f",
					output: { type: "error-text", value: "boom" },
				},
			],
		},
		{
			role: "user",
			content: [
				{
					type: "tool_result",
					tool_use_id: "c",
					content: [{ type: "text", text: "ok" }],
				},
			],
		},
	]);
	expect(messages?.[0]?.parts).toEqual([
		{ kind: "call", id: "a", name: "search", args: { q: "x" } },
	]);
	expect(messages?.[1]?.parts).toEqual([
		{
			kind: "result",
			id: "a",
			name: undefined,
			value: { hits: 2 },
			error: false,
		},
	]);
	expect(messages?.[3]?.parts[0]).toMatchObject({ value: "boom", error: true });
	expect(messages?.[4]?.parts[0]).toMatchObject({ id: "c", value: "ok" });
});

test("returns null for values that are not messages", () => {
	expect(extractMessages({ query: "x" })).toBeNull();
	expect(extractMessages([])).toBeNull();
});

test("reads OpenTelemetry, OpenAI, Anthropic, and AI SDK tool definitions", () => {
	const schema = { type: "object" };
	expect(
		extractTools({
			messages: [],
			tools: [
				{ type: "function", name: "a", description: "A", parameters: schema },
				{ type: "function", function: { name: "b", parameters: schema } },
				{ name: "c", input_schema: schema },
				{ type: "function", name: "d", inputSchema: schema },
			],
		}),
	).toEqual([
		{ name: "a", description: "A", schema },
		{ name: "b", description: undefined, schema },
		{ name: "c", description: undefined, schema },
		{ name: "d", description: undefined, schema },
	]);
	expect(extractTools([{ role: "user", content: "x" }])).toBeNull();
});

test("reads reasoning in each shape, with empty text when it is hidden", () => {
	const messages = extractMessages([
		{
			role: "assistant",
			parts: [
				{ type: "reasoning", content: "" },
				{ type: "reasoning", content: "Check the log first." },
			],
		},
		{
			role: "assistant",
			content: [
				{ type: "thinking", thinking: "Two callers.", signature: "s" },
				{ type: "redacted_thinking", data: "x" },
				{ type: "reasoning", text: "", providerOptions: {} },
				{ type: "reasoning", summary: [{ type: "summary_text", text: "Sum" }] },
			],
		},
		{ role: "assistant", content: "Done.", reasoning_content: "Short." },
	]);
	const reasoning = (text: string) => ({ kind: "reasoning" as const, text });
	expect(messages?.[0]?.parts).toEqual([
		reasoning(""),
		reasoning("Check the log first."),
	]);
	expect(messages?.[1]?.parts).toEqual([
		reasoning("Two callers."),
		reasoning(""),
		reasoning(""),
		reasoning("Sum"),
	]);
	expect(messages?.[2]?.parts).toEqual([
		reasoning("Short."),
		{ kind: "text", text: "Done." },
	]);
	expect(messages?.[2]?.extra).toBeNull();
});
