import type { Observation, TraceDetail } from "@barnacle/core/client";

/** Time from the trace start to the first token of its first generation. */
export function traceTtft(trace: TraceDetail): number | null {
	const start = Date.parse(trace.timestamp);
	const firsts = trace.observations
		.filter((o) => o.type === "GENERATION" && o.timeToFirstTokenMs !== null)
		.map((o) => Date.parse(o.startTime) + (o.timeToFirstTokenMs as number));
	return firsts.length ? Math.max(0, Math.min(...firsts) - start) : null;
}

/** A round ruler step that gives about five ticks across `span`. */
export function tickStep(span: number) {
	const raw = span / 5;
	const power = 10 ** Math.floor(Math.log10(raw));
	const step = [1, 2, 5, 10].find((m) => m * power >= raw) ?? 10;
	return step * power;
}

const CACHE_READ_KEYS = [
	"input_cache_read",
	"cache_read_input_tokens",
	"input_cached_tokens",
];

export function cachedTokens(usage: Observation["usageDetails"]): number {
	const key = CACHE_READ_KEYS.find((k) => usage?.[k] !== undefined);
	return key ? (usage?.[key] ?? 0) : 0;
}
