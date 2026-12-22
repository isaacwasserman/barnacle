export function formatDuration(ms: number | null | undefined): string {
	if (ms === null || ms === undefined) return "–";
	if (ms < 1000) return `${Math.round(ms)}ms`;
	if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)}s`;
	const minutes = Math.floor(ms / 60_000);
	const seconds = Math.round((ms % 60_000) / 1000);
	if (minutes < 60) return `${minutes}m ${seconds}s`;
	return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function formatCost(usd: number | null | undefined): string {
	if (usd === null || usd === undefined) return "–";
	if (usd === 0) return "$0";
	if (usd < 0.000001) return "<$0.000001";
	if (usd < 1)
		return `$${Number(usd.toPrecision(3)).toFixed(Math.min(8, 2 - Math.floor(Math.log10(usd))))}`
			.replace(/(\.\d*?)0+$/, "$1")
			.replace(/\.$/, "");
	return `$${usd.toFixed(2)}`;
}

const compact = new Intl.NumberFormat(undefined, {
	notation: "compact",
	maximumFractionDigits: 1,
});
const whole = new Intl.NumberFormat();

export function formatNumber(
	n: number | null | undefined,
	short = false,
): string {
	if (n === null || n === undefined) return "–";
	return short && Math.abs(n) >= 10_000 ? compact.format(n) : whole.format(n);
}

export function formatDateTime(iso: string | null | undefined): string {
	if (!iso) return "–";
	return new Date(iso).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	});
}

/** The time of day for today, and the date and minute for other days, in a 24-hour clock. */
export function formatClock(
	iso: string | null | undefined,
	now = Date.now(),
): string {
	if (!iso) return "–";
	const date = new Date(iso);
	if (date.toDateString() === new Date(now).toDateString())
		return date.toLocaleTimeString(undefined, {
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
			hourCycle: "h23",
		});
	return date.toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	});
}

export function formatRelative(
	iso: string | null | undefined,
	now = Date.now(),
): string {
	if (!iso) return "–";
	const diff = now - Date.parse(iso);
	const abs = Math.abs(diff);
	if (abs < 60_000) return "just now";
	const units: [number, Intl.RelativeTimeFormatUnit][] = [
		[86_400_000 * 30, "month"],
		[86_400_000, "day"],
		[3_600_000, "hour"],
		[60_000, "minute"],
	];
	const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
	for (const [size, unit] of units) {
		if (abs >= size) return rtf.format(-Math.round(diff / size), unit);
	}
	return "just now";
}

export function shortId(id: string): string {
	return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

/** Writes a tick label with no unneeded digits, for example "5s" or "250ms". */
export function formatTick(ms: number, step: number) {
	if (ms === 0) return "0";
	if (ms < 1000) return `${Math.round(ms)}ms`;
	if (step < 60_000) return `${Number((ms / 1000).toFixed(2))}s`;
	return `${Number((ms / 60_000).toFixed(1))}m`;
}

/** "GENERATION" → "Generation". */
export function typeLabel(type: string): string {
	return type.charAt(0) + type.slice(1).toLowerCase();
}

const READABLE_FIELD =
	/"(?:text|content|question|answer|error|message|output)"\s*:\s*"((?:[^"\\]|\\.)+)/;

/** The first text value in a JSON preview, which the server cuts at a fixed length. */
export function readablePreview(text: string): string {
	if (!/^[[{]/.test(text)) return text;
	const match = READABLE_FIELD.exec(text);
	if (match?.[1]) return match[1].replace(/\\(.)/g, "$1");
	const tool = /"(?:toolName|name)"\s*:\s*"([^"]+)"/.exec(text);
	if (text.includes('"tool_call"'))
		return `Tool call${tool ? `: ${tool[1]}` : ""}`;
	return text;
}
