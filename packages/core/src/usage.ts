import { z } from "zod";
import type { ObservationInput } from "./otlp.js";
import type { CostCall, ModelPrice, SvcCtx } from "./types.js";

export type UsageDetails = Record<string, number>;

/**
 * Usage types that Barnacle prices, and the usage keys that SDKs send for each.
 * The first key is the canonical name, the same as in Langfuse's model prices.
 * `input` holds only the uncached input tokens; the cache types are separate.
 */
const USAGE_TYPES = {
	input: ["input", "prompt_tokens", "promptTokens", "input_tokens"],
	output: ["output", "completion_tokens", "completionTokens", "output_tokens"],
	input_cache_read: [
		"input_cache_read",
		"cache_read_input_tokens",
		"input_cached_tokens",
	],
	input_cache_creation: ["input_cache_creation", "cache_creation_input_tokens"],
	input_cache_creation_5m: [
		"input_cache_creation_5m",
		"input_ephemeral_5m_input_tokens",
	],
	input_cache_creation_1h: [
		"input_cache_creation_1h",
		"input_ephemeral_1h_input_tokens",
	],
} as const;

/** Cache writes with a TTL, such as `input_cache_creation_5m`. */
const TTL_WRITE = /^input_cache_creation_(\d+)([smh])$/;
const TTL_UNIT_SECONDS: Record<string, number> = { s: 1, m: 60, h: 3600 };

const CACHE_WRITE_TYPES = [
	"input_cache_creation",
	"input_cache_creation_5m",
	"input_cache_creation_1h",
] as const;

function ttlSecondsOf(type: string): number | null {
	const [, count, unit = ""] = TTL_WRITE.exec(type) ?? [];
	const seconds = TTL_UNIT_SECONDS[unit];
	return seconds ? Number(count) * seconds : null;
}

const isCacheType = (type: string) =>
	type === "input_cache_read" ||
	type === "input_cache_creation" ||
	TTL_WRITE.test(type);

/** Usage keys of cache reads and of cache writes, all aliases included. */
export const CACHE_READ_KEYS: readonly string[] = USAGE_TYPES.input_cache_read;
export const CACHE_WRITE_KEYS: readonly (readonly string[])[] =
	CACHE_WRITE_TYPES.map((type) => USAGE_TYPES[type]);

const ALIASES = new Set<string>(Object.values(USAGE_TYPES).flat());
const TOTAL_KEYS = ["total", "total_tokens", "totalTokens"];

function pick(
	record: Record<string, number> | undefined,
	keys: readonly string[],
): number | undefined {
	if (!record) return undefined;
	for (const key of keys) if (record[key] !== undefined) return record[key];
	return undefined;
}

/**
 * A usage or price map with each alias under its canonical name. Totals are
 * left out, and other keys stay as they are.
 */
function canonical(
	record: Record<string, number> | undefined,
): Record<string, number> {
	const out: Record<string, number> = {};
	for (const [type, keys] of Object.entries(USAGE_TYPES)) {
		const value = pick(record, keys);
		if (value !== undefined) out[type] = value;
	}
	for (const [key, value] of Object.entries(record ?? {}))
		if (!ALIASES.has(key) && !TOTAL_KEYS.includes(key)) out[key] = value;
	return out;
}

type Tokens = {
	inputTokens: number;
	outputTokens: number;
	totalTokens: number;
};

/** Token totals of a usage. The input total includes the cached input tokens. */
export function tokensOf(usage: UsageDetails | null): Tokens {
	if (!usage) return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
	const byType = canonical(usage);
	const input = Object.entries(byType)
		.filter(([type]) => type === "input" || isCacheType(type))
		.reduce((sum, [, tokens]) => sum + tokens, 0);
	const output = byType.output ?? 0;
	const total = pick(usage, TOTAL_KEYS) ?? input + output;
	return {
		inputTokens: Math.round(input),
		outputTokens: Math.round(output),
		totalTokens: Math.round(total),
	};
}

/** Cached input tokens that a span reports apart from its input count. */
export type CacheCounts = {
	read?: number;
	write?: number;
	/** Anthropic's cache writes with a 5-minute and a 1-hour TTL. */
	write5m?: number;
	write1h?: number;
};

/**
 * Moves cached tokens out of an input count that includes them, as the OTel
 * GenAI conventions, the AI SDK and OpenInference report input. A usage that
 * already has cache keys is returned as it is.
 */
export function splitCache(
	usage: UsageDetails,
	cache: CacheCounts,
): UsageDetails {
	const byTtl = (cache.write5m ?? 0) + (cache.write1h ?? 0);
	const write = Math.max(cache.write ?? 0, byTtl);
	const read = cache.read ?? 0;
	if (!read && !write) return usage;
	if (Object.keys(canonical(usage)).some(isCacheType)) return usage;
	const inputKey = USAGE_TYPES.input.find((key) => usage[key] !== undefined);
	if (!inputKey) return usage;
	const out = { ...usage };
	out[inputKey] = Math.max(0, (usage[inputKey] ?? 0) - read - write);
	if (read) out.input_cache_read = read;
	if (cache.write5m) out.input_cache_creation_5m = cache.write5m;
	if (cache.write1h) out.input_cache_creation_1h = cache.write1h;
	if (write > byTtl) out.input_cache_creation = write - byTtl;
	return out;
}

/** The first configured price whose `match` fits the model. */
export function findPrice(
	prices: ModelPrice[] | undefined,
	model: string,
): ModelPrice | undefined {
	return prices?.find((p) =>
		typeof p.match === "string" ? p.match === model : p.match.test(model),
	);
}

function fallbackType(type: string): string | undefined {
	if (TTL_WRITE.test(type)) return "input_cache_creation";
	return isCacheType(type) ? "input" : undefined;
}

function rateOf(
	rates: Record<string, number>,
	type: string,
): number | undefined {
	const fallback = fallbackType(type);
	return rates[type] ?? (fallback ? rateOf(rates, fallback) : undefined);
}

const ratesOf = (price: ModelPrice): Record<string, number> => ({
	...(price.inputPerToken !== undefined && { input: price.inputPerToken }),
	...(price.outputPerToken !== undefined && { output: price.outputPerToken }),
	...canonical(price.prices),
});

const round = (n: number) => Number(n.toFixed(12));

/**
 * The cost of each usage type, from a USD price per unit. A cache write with a
 * TTL but no price uses the `input_cache_creation` price, and a cache type
 * without a price uses the `input` price. Other keys without a price get no cost.
 */
export function priceUsage(
	usage: Record<string, number>,
	prices: Record<string, number>,
): Record<string, number> {
	const rates = canonical(prices);
	const details: Record<string, number> = {};
	const counts = { input: 0, output: 0, ...canonical(usage) };
	for (const [type, count] of Object.entries(counts)) {
		const rate = rateOf(rates, type);
		if (rate !== undefined) details[type] = round(count * rate);
	}
	return details;
}

/**
 * The USD price of one uncached input or output token, as text. A `cost`
 * function has no fixed price, so its price is the stored cost per token.
 */
export function unitPriceText(
	price: ModelPrice | undefined,
	type: "input" | "output",
	usage: UsageDetails | null,
	cost: UsageDetails | null,
): string | null {
	if (!price) return null;
	if (!price.cost) return ratesOf(price)[type]?.toString() ?? null;
	const count = canonical(usage ?? {})[type];
	const total = cost?.[type];
	return count && total !== undefined ? String(round(total / count)) : null;
}

const costResultSchema = z.record(z.string(), z.number()).nullable();

function toCall(
	model: string,
	usageDetails: UsageDetails,
	observation: PricedObservation,
): CostCall {
	const usage = canonical(usageDetails);
	const { inputTokens, outputTokens } = tokensOf(usageDetails);
	const cacheWrites = Object.entries(usage)
		.filter(([type]) => isCacheType(type) && type !== "input_cache_read")
		.map(([type, tokens]) => ({ tokens, ttlSeconds: ttlSecondsOf(type) }));
	return {
		model,
		usage,
		inputTokens,
		outputTokens,
		cacheWrites,
		modelParameters: observation.modelParameters,
		metadata: observation.metadata,
		startTime: observation.startTime,
		endTime: observation.endTime,
	};
}

export type PricedObservation = Pick<
	ObservationInput,
	| "model"
	| "modelParameters"
	| "metadata"
	| "startTime"
	| "endTime"
	| "usageDetails"
	| "costDetails"
>;

type Cost = { details: UsageDetails | null; total: number | null };

const NO_COST: Cost = { details: null, total: null };

const totalOf = (details: UsageDetails) =>
	details.total ?? Object.values(details).reduce((sum, v) => sum + v, 0);

/**
 * The SDK's cost when it sent one, else a cost from the configured prices. A
 * `cost` function that fails is logged and gives no cost, so the span is kept.
 */
export function costOf(
	observation: PricedObservation,
	prices: ModelPrice[] | undefined,
	logger: Pick<SvcCtx["logger"], "error">,
): Cost {
	const { model, usageDetails: usage, costDetails: sent } = observation;
	if (sent) return { details: sent, total: totalOf(sent) };
	const price = model ? findPrice(prices, model) : undefined;
	if (!model || !usage || !price) return NO_COST;

	let details: UsageDetails | null;
	if (price.cost) {
		try {
			details = costResultSchema.parse(
				price.cost(toCall(model, usage, observation)),
			);
		} catch (error) {
			logger.error(`the cost function for model ${model} failed`, error);
			return NO_COST;
		}
	} else {
		details = tokensOf(usage).totalTokens
			? priceUsage(usage, ratesOf(price))
			: null;
	}
	if (!details) return NO_COST;
	const total = round(totalOf(details));
	return { details: { ...details, total }, total };
}

/** The sum of the cost keys that start with `prefix`, as Langfuse sums them. */
export function costPart(
	details: UsageDetails | null,
	prefix: string,
): number | null {
	if (!details) return null;
	const parts = Object.entries(details).filter(([key]) =>
		key.startsWith(prefix),
	);
	return parts.length ? parts.reduce((sum, [, value]) => sum + value, 0) : null;
}
