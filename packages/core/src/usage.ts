import type { ModelPrice } from "./types.js";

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

type UsageType = keyof typeof USAGE_TYPES;

/** The type whose price a type uses when it has no price of its own. */
const FALLBACK: Partial<Record<UsageType, UsageType>> = {
	input_cache_read: "input",
	input_cache_creation: "input",
	input_cache_creation_5m: "input_cache_creation",
	input_cache_creation_1h: "input_cache_creation",
};

const CACHE_WRITE_TYPES = [
	"input_cache_creation",
	"input_cache_creation_5m",
	"input_cache_creation_1h",
] as const;
const INPUT_TYPES = [
	"input",
	"input_cache_read",
	...CACHE_WRITE_TYPES,
] as const;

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

const amount = (usage: UsageDetails, type: UsageType) =>
	pick(usage, USAGE_TYPES[type]) ?? 0;

type Tokens = {
	inputTokens: number;
	outputTokens: number;
	totalTokens: number;
};

/** Token totals of a usage. The input total includes the cached input tokens. */
export function tokensOf(usage: UsageDetails | null): Tokens {
	if (!usage) return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
	const input = INPUT_TYPES.reduce((sum, type) => sum + amount(usage, type), 0);
	const output = amount(usage, "output");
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
	const hasCacheKeys = INPUT_TYPES.some(
		(type) => type !== "input" && pick(usage, USAGE_TYPES[type]) !== undefined,
	);
	if (hasCacheKeys) return usage;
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

/**
 * The price of one token of `type`, from `prices` under any of its keys. A
 * cache type without a price costs the same as uncached input.
 */
export function priceOf(
	price: ModelPrice,
	type: UsageType,
): number | undefined {
	const fromMap = pick(price.prices, USAGE_TYPES[type]);
	if (fromMap !== undefined) return fromMap;
	if (type === "input") return price.inputPerToken;
	if (type === "output") return price.outputPerToken;
	const fallback = FALLBACK[type];
	return fallback && priceOf(price, fallback);
}

const round = (n: number) => Number(n.toFixed(12));

/**
 * The SDK's cost when it sent one, else a cost from the configured prices.
 * Other usage keys without a price get no cost.
 */
export function costOf(
	model: string | null,
	sent: UsageDetails | null,
	usage: UsageDetails | null,
	prices: ModelPrice[] | undefined,
): { details: UsageDetails | null; total: number | null } {
	if (sent) {
		const total =
			sent.total ?? Object.entries(sent).reduce((sum, [, v]) => sum + v, 0);
		return { details: sent, total };
	}
	if (!model || !usage || !tokensOf(usage).totalTokens) {
		return { details: null, total: null };
	}
	const price = findPrice(prices, model);
	if (!price) return { details: null, total: null };
	const details: UsageDetails = {};
	for (const type of Object.keys(USAGE_TYPES) as UsageType[]) {
		const perToken = priceOf(price, type);
		const tokens = pick(usage, USAGE_TYPES[type]);
		if (
			perToken !== undefined &&
			(tokens !== undefined || type === "input" || type === "output")
		)
			details[type] = round((tokens ?? 0) * perToken);
	}
	for (const [key, tokens] of Object.entries(usage)) {
		const perToken = price.prices?.[key];
		if (
			perToken !== undefined &&
			!ALIASES.has(key) &&
			!TOTAL_KEYS.includes(key)
		)
			details[key] = round(tokens * perToken);
	}
	const total = round(Object.values(details).reduce((sum, v) => sum + v, 0));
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
