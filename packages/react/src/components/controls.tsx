import { ChevronLeft, ChevronRight, CircleHelp, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { formatNumber } from "../lib/format.js";
import { Button } from "../ui/button.js";
import { Input, Select } from "../ui/input.js";

export function SearchBar({
	value,
	onSubmit,
	placeholder,
	fields,
}: {
	value: string;
	onSubmit: (value: string) => void;
	placeholder: string;
	fields?: { field: string; help: string }[];
}) {
	const [draft, setDraft] = useState(value);
	const [help, setHelp] = useState(false);
	useEffect(() => setDraft(value), [value]);
	return (
		<div className="flex min-w-0 flex-1 flex-col gap-2">
			<form
				className="flex min-w-0 flex-1 items-center gap-1"
				onSubmit={(e) => {
					e.preventDefault();
					onSubmit(draft.trim());
				}}
			>
				<div className="relative min-w-0 flex-1">
					<Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
					<Input
						value={draft}
						onChange={(e) => setDraft(e.target.value)}
						placeholder={placeholder}
						className="pr-8 pl-8"
						aria-label="Search"
					/>
					{draft ? (
						<button
							type="button"
							aria-label="Clear search"
							className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
							onClick={() => {
								setDraft("");
								onSubmit("");
							}}
						>
							<X className="size-4" />
						</button>
					) : null}
				</div>
				{fields ? (
					<Button
						variant="ghost"
						size="icon"
						aria-label="Search syntax"
						aria-expanded={help}
						onClick={() => setHelp((h) => !h)}
					>
						<CircleHelp />
					</Button>
				) : null}
			</form>
			{help && fields ? (
				<div className="rounded-md border border-border bg-muted/40 p-3 text-xs">
					<p className="mb-2 text-muted-foreground">
						Type words to search ids, names, users, and sessions. Use{" "}
						<code>field:value</code> to filter, and combine with{" "}
						<code>AND</code>, <code>OR</code>, <code>NOT</code>, and
						parentheses.
					</p>
					<div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
						{fields.map((f) => (
							<button
								key={f.field}
								type="button"
								className="flex gap-2 text-left hover:text-foreground"
								onClick={() =>
									setDraft((d) => `${d ? `${d} ` : ""}${f.field}:`)
								}
							>
								<code className="font-semibold">{f.field}:</code>
								<span className="text-muted-foreground">{f.help}</span>
							</button>
						))}
					</div>
				</div>
			) : null}
		</div>
	);
}

export function Pagination({
	total,
	limit,
	offset,
	onChange,
}: {
	total: number;
	limit: number;
	offset: number;
	onChange: (offset: number) => void;
}) {
	const page = Math.floor(offset / limit) + 1;
	const pages = Math.max(1, Math.ceil(total / limit));
	return (
		<div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
			<span>
				{total
					? `${formatNumber(offset + 1)}–${formatNumber(Math.min(offset + limit, total))} of ${formatNumber(total)}`
					: "0 results"}
			</span>
			<div className="flex items-center gap-1">
				<Button
					variant="outline"
					size="icon"
					aria-label="Previous page"
					disabled={page <= 1}
					onClick={() => onChange(Math.max(0, offset - limit))}
				>
					<ChevronLeft />
				</Button>
				<span className="px-2 tabular-nums">
					{page} / {pages}
				</span>
				<Button
					variant="outline"
					size="icon"
					aria-label="Next page"
					disabled={page >= pages}
					onClick={() => onChange(offset + limit)}
				>
					<ChevronRight />
				</Button>
			</div>
		</div>
	);
}

export const TIME_RANGES = [
	{ value: "1h", label: "Last hour", ms: 3_600_000 },
	{ value: "24h", label: "Last 24 hours", ms: 86_400_000 },
	{ value: "7d", label: "Last 7 days", ms: 7 * 86_400_000 },
	{ value: "30d", label: "Last 30 days", ms: 30 * 86_400_000 },
	{ value: "90d", label: "Last 90 days", ms: 90 * 86_400_000 },
	{ value: "all", label: "All time", ms: 0 },
] as const;

export type TimeRange = (typeof TIME_RANGES)[number]["value"];

export function rangeStart(range: string | null): string | undefined {
	const found = TIME_RANGES.find((r) => r.value === range);
	if (!found || !found.ms) return undefined;
	return new Date(Date.now() - found.ms).toISOString();
}

export function ScopeControls({
	range,
	environment,
	environments,
	onChange,
}: {
	range: string;
	environment: string;
	environments: string[];
	onChange: (next: { range?: string; env?: string }) => void;
}) {
	return (
		<div className="flex items-center gap-2">
			<Select
				aria-label="Time range"
				value={range}
				onChange={(e) => onChange({ range: e.target.value })}
			>
				{TIME_RANGES.map((r) => (
					<option key={r.value} value={r.value}>
						{r.label}
					</option>
				))}
			</Select>
			<Select
				aria-label="Environment"
				value={environment}
				onChange={(e) => onChange({ env: e.target.value })}
			>
				<option value="">All environments</option>
				{environments.map((env) => (
					<option key={env} value={env}>
						{env}
					</option>
				))}
			</Select>
		</div>
	);
}

export function Stat({
	label,
	value,
	hint,
}: { label: string; value: string; hint?: string }) {
	return (
		<div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
			<span className="text-xs text-muted-foreground">{label}</span>
			<span className="text-2xl font-semibold tabular-nums">{value}</span>
			{hint ? (
				<span className="text-xs text-muted-foreground">{hint}</span>
			) : null}
		</div>
	);
}
