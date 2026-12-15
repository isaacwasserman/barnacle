import { type ReactNode, useEffect, useId, useState } from "react";
import { formatNumber } from "../lib/format.js";
import { cn } from "../lib/utils.js";
import { Button } from "../ui/button.js";
import { Input, Select } from "../ui/input.js";
import { Glyph } from "./glyph.js";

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
		<div className="flex min-w-0 flex-1 basis-80 flex-col gap-3">
			<form
				className="flex min-w-0 flex-1 items-center gap-3"
				onSubmit={(e) => {
					e.preventDefault();
					onSubmit(draft.trim());
				}}
			>
				<div className="relative min-w-0 flex-1">
					<Glyph
						name="search"
						className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-dim"
					/>
					<Input
						value={draft}
						onChange={(e) => setDraft(e.target.value)}
						placeholder={placeholder}
						className="pr-9 pl-9"
						aria-label="Search"
					/>
					{draft ? (
						<button
							type="button"
							aria-label="Clear search"
							className="absolute top-1/2 right-3 -translate-y-1/2 text-dim hover:text-ink"
							onClick={() => {
								setDraft("");
								onSubmit("");
							}}
						>
							<Glyph name="close" />
						</button>
					) : null}
				</div>
				{fields ? (
					<Button
						variant="ghost"
						size="sm"
						aria-expanded={help}
						onClick={() => setHelp((h) => !h)}
					>
						<Glyph name="help" />
						Syntax
					</Button>
				) : null}
			</form>
			{help && fields ? (
				<div className="border-y-2 border-line py-3 text-sm">
					<p className="mb-3 max-w-3xl text-ink-soft">
						Type words to search ids, names, users, and sessions. Use{" "}
						<code className="text-ink">field:value</code> to filter, and combine
						terms with <code className="text-ink">AND</code>,{" "}
						<code className="text-ink">OR</code>,{" "}
						<code className="text-ink">NOT</code>, and parentheses. Click a
						field to add it.
					</p>
					<div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
						{fields.map((f) => (
							<button
								key={f.field}
								type="button"
								className="flex gap-2 py-0.5 text-left hover:text-ink"
								onClick={() =>
									setDraft((d) => `${d ? `${d} ` : ""}${f.field}:`)
								}
							>
								<code className="text-ink">{f.field}:</code>
								<span className="text-dim">{f.help}</span>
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
		<div className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm text-dim">
			<span>
				{total ? (
					<>
						<span className="font-medium text-ink">
							{formatNumber(offset + 1)}–
							{formatNumber(Math.min(offset + limit, total))}
						</span>{" "}
						of {formatNumber(total)}
					</>
				) : (
					"No results"
				)}
			</span>
			<div className="flex items-center gap-4">
				<Button
					size="icon"
					aria-label="Previous page"
					disabled={page <= 1}
					onClick={() => onChange(Math.max(0, offset - limit))}
				>
					<Glyph name="left" />
				</Button>
				<span>
					Page{" "}
					<span className="font-medium text-ink">{formatNumber(page)}</span> of{" "}
					{formatNumber(pages)}
				</span>
				<Button
					size="icon"
					aria-label="Next page"
					disabled={page >= pages}
					onClick={() => onChange(offset + limit)}
				>
					<Glyph name="right" />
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

/** Picks the time range of a list or dashboard. The range is shared by all views. */
export function RangeSelect({
	value,
	onChange,
}: { value: string; onChange: (range: string) => void }) {
	return (
		<Select
			aria-label="Time range"
			value={value}
			onChange={(e) => onChange(e.target.value)}
		>
			{TIME_RANGES.map((r) => (
				<option key={r.value} value={r.value}>
					{r.label}
				</option>
			))}
		</Select>
	);
}

export function EnvironmentSelect({
	value,
	environments,
	onChange,
}: {
	value: string;
	environments: string[];
	onChange: (env: string) => void;
}) {
	const id = useId();
	return (
		<label htmlFor={id} className="flex items-center gap-2.5 text-sm text-dim">
			<span className="sr-only sm:not-sr-only">Environment</span>
			<Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
				<option value="">All</option>
				{environments.map((env) => (
					<option key={env} value={env}>
						{env}
					</option>
				))}
			</Select>
		</label>
	);
}

/** A ruled row of key figures. Separate figures with rules, not boxes. */
export function FigureStrip({
	children,
	className,
}: { children: ReactNode; className?: string }) {
	return (
		<section
			className={cn(
				"grid grid-cols-2 gap-x-6 border-y-2 border-line sm:flex sm:flex-wrap sm:gap-x-0 [&>*]:border-line sm:[&>*:not(:last-child)]:mr-7 sm:[&>*:not(:last-child)]:border-r sm:[&>*:not(:last-child)]:pr-7",
				className,
			)}
		>
			{children}
		</section>
	);
}

const FIGURE_SIZE = {
	hero: "font-pixel text-[38px] leading-none",
	large: "text-3xl leading-tight font-medium",
	medium: "text-[22px] leading-tight font-medium",
} as const;

/** One figure in a FigureStrip. Put pairs of medium values in `values`. */
export function Figure({
	label,
	value,
	hint,
	size = "large",
	tone,
	values,
}: {
	label: string;
	value?: ReactNode;
	hint?: ReactNode;
	size?: keyof typeof FIGURE_SIZE;
	tone?: string;
	values?: { label: string; value: ReactNode }[];
}) {
	return (
		<div className="flex min-w-0 flex-col gap-1.5 py-3.5">
			<span className="text-[13px] text-dim">{label}</span>
			{values ? (
				<div className="flex gap-6">
					{values.map((v) => (
						<div key={v.label} className="flex flex-col">
							<span className={cn(FIGURE_SIZE.medium, tone)}>{v.value}</span>
							<span className="text-[13px] text-dim">{v.label}</span>
						</div>
					))}
				</div>
			) : (
				<span className={cn(FIGURE_SIZE[size], "wrap-anywhere", tone)}>
					{value}
				</span>
			)}
			{hint ? <span className="text-[13px] text-ink-soft">{hint}</span> : null}
		</div>
	);
}
