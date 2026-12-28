import { describe, expect, test } from "bun:test";
import type { ModelPrice, SvcCtx } from "./types.js";
import {
	type PricedObservation,
	type UsageDetails,
	costOf as costOfObservation,
	priceUsage,
	splitCache,
	tokensOf,
	unitPriceText,
} from "./usage.js";

const silent: Pick<SvcCtx["logger"], "error"> = { error: () => {} };

const costOf = (
	model: string,
	costDetails: UsageDetails | null,
	usageDetails: UsageDetails,
	prices: ModelPrice[],
	rest: Partial<PricedObservation> = {},
	logger = silent,
) =>
	costOfObservation(
		{
			model,
			costDetails,
			usageDetails,
			modelParameters: null,
			metadata: null,
			startTime: "2026-12-01T00:00:00.000Z",
			endTime: null,
			...rest,
		},
		prices,
		logger,
	);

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

	test("counts cache writes with any TTL as input", () => {
		expect(
			tokensOf({ input: 100, output: 10, input_cache_creation_330s: 40 }),
		).toEqual({ inputTokens: 140, outputTokens: 10, totalTokens: 150 });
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

describe("cost functions", () => {
	const HAIKU: ModelPrice = {
		match: /^claude-haiku-5-5/,
		cost: ({ usage, inputTokens }) => {
			const input = inputTokens > 100_000 ? 5e-7 : 1e-7;
			return priceUsage(usage, {
				input,
				output: input * 5,
				input_cache_read: input * 0.1,
				input_cache_creation: input * 1.25,
				input_cache_creation_1h: input * 2,
			});
		},
	};

	test("price by prompt length, cached tokens included", () => {
		const usage = (input: number) => ({
			input,
			output: 2000,
			input_cache_read: 85_000,
			input_cache_creation_1h: 5000,
		});
		expect(
			costOf("claude-haiku-5-5", null, usage(10_000), [HAIKU]).details,
		).toEqual({
			input: 0.001,
			output: 0.001,
			input_cache_read: 0.00085,
			input_cache_creation_1h: 0.001,
			total: 0.00385,
		});
		expect(
			costOf("claude-haiku-5-5", null, usage(10_001), [HAIKU]).details,
		).toEqual({
			input: 0.0050005,
			output: 0.005,
			input_cache_read: 0.00425,
			input_cache_creation_1h: 0.005,
			total: 0.0192505,
		});
	});

	test("get canonical usage, cache TTLs and the observation", () => {
		let call: unknown;
		const price: ModelPrice = {
			match: "m",
			cost: (c) => {
				call = c;
				return { input: 0.1, request_fee: 0.2 };
			},
		};
		const cost = costOf(
			"m",
			null,
			{
				prompt_tokens: 10,
				completion_tokens: 5,
				total_tokens: 100,
				cache_creation_input_tokens: 15,
				input_ephemeral_5m_input_tokens: 20,
				input_cache_creation_330s: 30,
				input_cache_creation_1h: 20,
				searches: 2,
			},
			[price],
			{ modelParameters: { speed: "fast" }, metadata: { region: "us" } },
		);
		expect(call).toEqual({
			model: "m",
			usage: {
				input: 10,
				output: 5,
				input_cache_creation: 15,
				input_cache_creation_5m: 20,
				input_cache_creation_330s: 30,
				input_cache_creation_1h: 20,
				searches: 2,
			},
			inputTokens: 95,
			outputTokens: 5,
			cacheWrites: [
				{ tokens: 15, ttlSeconds: null },
				{ tokens: 20, ttlSeconds: 300 },
				{ tokens: 30, ttlSeconds: 330 },
				{ tokens: 20, ttlSeconds: 3600 },
			],
			modelParameters: { speed: "fast" },
			metadata: { region: "us" },
			startTime: "2026-12-01T00:00:00.000Z",
			endTime: null,
		});
		expect(cost).toEqual({
			details: { input: 0.1, request_fee: 0.2, total: 0.3 },
			total: 0.3,
		});
	});

	test("can return only a total, or no cost", () => {
		const cost = (result: Record<string, number> | null) =>
			costOf("m", null, { images: 1 }, [{ match: "m", cost: () => result }]);
		expect(cost({ total: 0.5 })).toEqual({
			details: { total: 0.5 },
			total: 0.5,
		});
		expect(cost(null)).toEqual({ details: null, total: null });
	});

	test.each([
		[
			"throws",
			() => {
				throw new Error("no");
			},
		],
		["returns NaN", () => ({ input: Number.NaN })],
		["is async", (async () => ({ input: 1 })) as never],
	])("that %s gives no cost and logs an error", (_, cost) => {
		const errors: string[] = [];
		expect(
			costOf(
				"m",
				null,
				{ input: 1 },
				[{ match: "m", cost }],
				{},
				{
					error: (message) => errors.push(String(message)),
				},
			),
		).toEqual({ details: null, total: null });
		expect(errors).toEqual(["the cost function for model m failed"]);
	});

	test("have the stored cost per token as their unit price", () => {
		const usage = { prompt_tokens: 1000, output: 0 };
		const cost = { input: 0.002, output: 0 };
		expect(unitPriceText(HAIKU, "input", usage, cost)).toBe("0.000002");
		expect(unitPriceText(HAIKU, "output", usage, cost)).toBeNull();
	});
});

test("priceUsage uses the general cache write price for a TTL without a price", () => {
	expect(
		priceUsage(
			{ input_cache_creation_330s: 100, input_cache_creation_1h: 100 },
			{ input_cache_creation: 1e-3, input_cache_creation_1h: 2e-3 },
		),
	).toEqual({ input_cache_creation_330s: 0.1, input_cache_creation_1h: 0.2 });
});
