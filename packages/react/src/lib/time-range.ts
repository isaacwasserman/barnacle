export const TIME_RANGES = [
	{ value: "1h", ms: 3_600_000 },
	{ value: "24h", ms: 86_400_000 },
	{ value: "7d", ms: 7 * 86_400_000 },
	{ value: "30d", ms: 30 * 86_400_000 },
	{ value: "90d", ms: 90 * 86_400_000 },
	{ value: "all", ms: 0 },
] as const;

export function rangeStart(range: string | null): string | undefined {
	const found = TIME_RANGES.find((r) => r.value === range);
	if (!found || !found.ms) return undefined;
	return new Date(Date.now() - found.ms).toISOString();
}
