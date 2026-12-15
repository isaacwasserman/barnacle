import { describe, expect, test } from "bun:test";
import type { ModelPrice } from "./types.js";
import { costOf, splitCache, tokensOf } from "./usage.js";

const SONNET: ModelPrice = {
	match: /^claude-sonnet/,
	prices: {
		input: 3e-6,
		output: 1.5e-5,
		input_cache_read: 3e-7,
		input_cache_creation: 3.75e-6,
	},
};

describe("splitCache", () => {
	test("moves cached tokens out of an input count that includes them", () => {
		expect(
			splitCache({ input: 1000, output: 10 }, { read: 800, write: 100 }),
		).toEqual({
			input: 100,
			output: 10,
			input_cache_read: 800,
			input_cache_creation: 100,
		});
	});

	test("keeps a usage that already has cache keys", () => {
		const usage = { input: 100, cache_read_input_tokens: 800 };
		expect(splitCache(usage, { read: 800 })).toBe(usage);
	});
});

describe("tokensOf", () => {
	test("counts cached tokens as input", () => {
		expect(tokensOf({ input: 100, output: 10, input_cache_read: 800 })).toEqual(
			{ inputTokens: 900, outputTokens: 10, totalTokens: 910 },
		);
	});
});

describe("costOf", () => {
	test("prices each usage type, cache reads and writes included", () => {
		const usage = splitCache(
			{ input: 1000, output: 10 },
			{ read: 800, write: 100 },
		);
		const cost = costOf("claude-sonnet-5-5", null, usage, [SONNET]);
		expect(cost.details).toEqual({
			input: 0.0003,
			output: 0.00015,
			input_cache_read: 0.00024,
			input_cache_creation: 0.000375,
			total: 0.001065,
		});
		expect(cost.total).toBe(0.001065);
	});

	test("reads prices and usage under Langfuse's alias keys", () => {
		const cost = costOf(
			"claude-sonnet-5-5",
			null,
			{ input: 100, cache_read_input_tokens: 800 },
			[
				{
					match: "claude-sonnet-5-5",
					prices: { cache_read_input_tokens: 3e-7 },
				},
			],
		);
		expect(cost.details).toEqual({ input_cache_read: 0.00024, total: 0.00024 });
	});

	test("prices cache types without a price as uncached input", () => {
		const cost = costOf(
			"gpt-4o",
			null,
			{ input: 100, output: 10, input_cache_read: 50 },
			[{ match: "gpt-4o", inputPerToken: 1e-6, outputPerToken: 2e-6 }],
		);
		expect(cost.details).toEqual({
			input: 0.0001,
			output: 0.00002,
			input_cache_read: 0.00005,
			total: 0.00017,
		});
	});

	test("prices Anthropic's 5-minute and 1-hour cache writes", () => {
		const usage = splitCache(
			{ input: 1000, output: 0 },
			{ write: 300, write5m: 100, write1h: 200 },
		);
		expect(usage).toEqual({
			input: 700,
			output: 0,
			input_cache_creation_5m: 100,
			input_cache_creation_1h: 200,
		});
		const cost = costOf("claude-sonnet-5-5", null, usage, [
			{
				match: "claude-sonnet-5-5",
				prices: { ...SONNET.prices, input_cache_creation_1h: 6e-6 },
			},
		]);
		expect(cost.details).toEqual({
			input: 0.0021,
			output: 0,
			input_cache_creation_5m: 0.000375,
			input_cache_creation_1h: 0.0012,
			total: 0.003675,
		});
	});

	test("prices other usage keys that have a price", () => {
		const cost = costOf("m", null, { input: 5, audio_input: 10 }, [
			{ match: "m", prices: { audio_input: 1e-4 } },
		]);
		expect(cost.details).toEqual({ audio_input: 0.001, total: 0.001 });
	});

	test("keeps the cost that the SDK sent", () => {
		const sent = { input: 1, output: 2 };
		expect(costOf("m", sent, { input: 5 }, [SONNET])).toEqual({
			details: sent,
			total: 3,
		});
	});
});
