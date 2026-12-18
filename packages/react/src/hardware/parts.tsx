import type { Level } from "@barnacle/core/client";
import {
	type CSSProperties,
	type KeyboardEvent,
	type ReactNode,
	useEffect,
	useId,
	useState,
} from "react";
import { formatNumber } from "../lib/format.js";
import { cn } from "../lib/utils.js";
import { KeyIcon, SmoothGlyph } from "./icons.js";
import { Lcd, type LcdProps } from "./lcd.js";
import { Led } from "./led.js";
import { PushButton } from "./switch.js";

/** A seven-segment value and the unit that is printed beside it. */
export type SegValue = { value: string; unit?: string };

export function segCount(n: number | null | undefined): SegValue {
	if (n === null || n === undefined) return { value: "--" };
	if (Math.abs(n) >= 1e9) return { value: (n / 1e9).toFixed(2), unit: "B" };
	if (Math.abs(n) >= 1e6) return { value: (n / 1e6).toFixed(2), unit: "M" };
	if (Math.abs(n) >= 1e5) return { value: (n / 1e3).toFixed(1), unit: "K" };
	return { value: String(Math.round(n)) };
}

export function segDuration(ms: number | null | undefined): SegValue {
	if (ms === null || ms === undefined) return { value: "--" };
	if (ms < 1000) return { value: String(Math.round(ms)), unit: "ms" };
	if (ms < 60_000) return { value: (ms / 1000).toFixed(2), unit: "s" };
	return { value: (ms / 60_000).toFixed(1), unit: "min" };
}

export function segCost(usd: number | null | undefined): SegValue {
	if (usd === null || usd === undefined) return { value: "--", unit: "$" };
	if (usd >= 1000) return { value: usd.toFixed(0), unit: "$" };
	if (usd >= 1) return { value: usd.toFixed(2), unit: "$" };
	return { value: usd.toFixed(4), unit: "$" };
}

/** A labeled LCD readout. The unit is printed on the panel, not in the LCD. */
export function Readout({
	label,
	reading,
	hint,
	tint,
	size = 30,
	cells = 6,
	className,
}: {
	label: string;
	reading: SegValue;
	hint?: ReactNode;
	tint?: LcdProps["tint"];
	size?: number;
	cells?: number;
	className?: string;
}) {
	return (
		<div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
			<span className="hw-silk hw-silk-dim">{label}</span>
			<div className="flex items-end gap-2">
				<div className="hw-fit flex min-w-0 flex-1 flex-col">
					<Lcd
						value={reading.value}
						cells={cells}
						size={size}
						tint={tint}
						label={`${label}${reading.unit ? ` (${reading.unit})` : ""}`}
						className="min-w-0 justify-end"
					/>
					{hint ? <Strip className="hw-strip-under">{hint}</Strip> : null}
				</div>
				<span className={cn("hw-silk hw-silk-dim w-6", hint ? "pb-6" : "pb-1")}>
					{reading.unit}
				</span>
			</div>
		</div>
	);
}

/** A small backlit strip for short text that comes from data. */
export function Strip({
	children,
	tint,
	className,
	title,
}: {
	children: ReactNode;
	tint?: LcdProps["tint"];
	className?: string;
	title?: string;
}) {
	return (
		<span
			className={cn(
				"hw-strip",
				tint && tint !== "amber" && `hw-lcd-${tint}`,
				className,
			)}
			title={title}
		>
			{children}
		</span>
	);
}

/** A count on a small LCD with a printed caption, for a module's title row. */
export function Counter({
	value,
	caption,
}: { value: number; caption: string }) {
	const text = formatNumber(value);
	return (
		<span className="flex items-center gap-2">
			<Lcd
				value={text}
				kind="dot"
				cells={Math.max(3, text.length)}
				size={12}
				tint="blue"
				label={caption}
				className="px-2 py-0.5"
			/>
			<span className="hw-silk hw-silk-dim">{caption}</span>
		</span>
	);
}

/** A channel name display: the name of the open item, with its level. */
export function NamePlate({
	children,
	level,
	className,
}: {
	children: ReactNode;
	level?: Level;
	className?: string;
}) {
	return (
		<div
			className={cn("hw-nameplate flex min-w-0 items-center gap-3", className)}
		>
			<span className="min-w-0 truncate">{children}</span>
			{level ? <LevelLed level={level} /> : null}
		</div>
	);
}

/** A glass display with an optional title bar, for tables and long text. */
export function Screen({
	title,
	meta,
	children,
	className,
	bodyClassName,
}: {
	title?: ReactNode;
	meta?: ReactNode;
	children: ReactNode;
	className?: string;
	bodyClassName?: string;
}) {
	return (
		<div className={cn("hw-glass flex min-w-0 flex-col", className)}>
			{title || meta ? (
				<div className="hw-glass-line flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-3 py-2">
					{title ? <span className="hw-silk hw-glass-dim">{title}</span> : null}
					<div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2">
						{meta}
					</div>
				</div>
			) : null}
			<div className={cn("min-w-0", bodyClassName)}>{children}</div>
		</div>
	);
}

/**
 * A preset browser: the value shows on a dot-matrix LCD, with keys to step
 * through the options. A native select lies over the LCD, so a click or the
 * keyboard opens the full list.
 */
export function PresetBrowser({
	label,
	value,
	options,
	onChange,
	width = 150,
	className,
}: {
	label: string;
	value: string;
	options: { value: string; label: string }[];
	onChange: (value: string) => void;
	/** Minimum LCD width in px. The LCD grows with `className`'s width. */
	width?: number;
	className?: string;
}) {
	const id = useId();
	const index = Math.max(
		0,
		options.findIndex((o) => o.value === value),
	);
	const step = (by: number) => {
		const next = options[(index + by + options.length) % options.length];
		if (next) onChange(next.value);
	};
	return (
		<div className={cn("inline-flex flex-col gap-1.5", className)}>
			<label htmlFor={id} className="hw-silk hw-silk-dim">
				{label}
			</label>
			<div className="flex items-center gap-1.5">
				<PushButton
					aria-label={`Previous ${label.toLowerCase()}`}
					className="w-7 px-0"
					onClick={() => step(-1)}
				>
					<KeyIcon name="prev" />
				</PushButton>
				<div className="relative flex flex-1" style={{ minWidth: width }}>
					<Lcd
						kind="dot"
						value={(options[index]?.label ?? "").toUpperCase()}
						size={14}
						tint="green"
						className="flex-1 justify-center overflow-hidden"
					/>
					<select
						id={id}
						value={value}
						onChange={(e) => onChange(e.target.value)}
						className="hw-select-overlay"
					>
						{options.map((o) => (
							<option key={o.value} value={o.value}>
								{o.label}
							</option>
						))}
					</select>
				</div>
				<PushButton
					aria-label={`Next ${label.toLowerCase()}`}
					className="w-7 px-0"
					onClick={() => step(1)}
				>
					<KeyIcon name="next" />
				</PushButton>
			</div>
		</div>
	);
}

/** Pagination as transport keys with a seven-segment page counter. */
export function Transport({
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
		<nav
			aria-label="Pages"
			className="flex flex-wrap items-center justify-between gap-4"
		>
			<Strip>
				{total
					? `${formatNumber(offset + 1)}–${formatNumber(Math.min(offset + limit, total))} of ${formatNumber(total)}`
					: "No results"}
			</Strip>
			<div className="flex items-center gap-2">
				<PushButton
					aria-label="First page"
					disabled={page <= 1}
					onClick={() => onChange(0)}
				>
					<KeyIcon name="first" />
				</PushButton>
				<PushButton
					aria-label="Previous page"
					disabled={page <= 1}
					onClick={() => onChange(Math.max(0, offset - limit))}
				>
					<KeyIcon name="prev" />
				</PushButton>
				<Lcd
					value={`${page}`.padStart(2, " ")}
					cells={3}
					size={18}
					label={`Page ${page} of ${pages}`}
				/>
				<span className="hw-silk hw-silk-dim">of</span>
				<Lcd value={`${pages}`} cells={3} size={18} label="Pages" />
				<PushButton
					aria-label="Next page"
					disabled={page >= pages}
					onClick={() => onChange(offset + limit)}
				>
					<KeyIcon name="next" />
				</PushButton>
				<PushButton
					aria-label="Last page"
					disabled={page >= pages}
					onClick={() => onChange((pages - 1) * limit)}
				>
					<KeyIcon name="last" />
				</PushButton>
			</div>
		</nav>
	);
}

/** A search field on a glass display. `fields` adds a syntax key. */
export function SearchDisplay({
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
		<div className="flex min-w-0 flex-1 basis-96 flex-col gap-2">
			<form
				className="flex min-w-0 items-center gap-2"
				onSubmit={(e) => {
					e.preventDefault();
					onSubmit(draft.trim());
				}}
			>
				<div className="hw-glass flex min-w-0 flex-1 items-center gap-2 px-3">
					<span className="hw-silk hw-glass-dim">Find</span>
					<input
						value={draft}
						onChange={(e) => setDraft(e.target.value)}
						placeholder={placeholder}
						aria-label="Search"
						className="hw-input h-9 min-w-0 flex-1"
					/>
					{draft ? (
						<button
							type="button"
							aria-label="Clear search"
							className="hw-glass-dim px-1"
							onClick={() => {
								setDraft("");
								onSubmit("");
							}}
						>
							<SmoothGlyph name="close" height={10} />
						</button>
					) : null}
				</div>
				<PushButton type="submit">Enter</PushButton>
				{fields ? (
					<PushButton
						led
						active={help}
						aria-expanded={help}
						onClick={() => setHelp((h) => !h)}
					>
						Syntax
					</PushButton>
				) : null}
			</form>
			{help && fields ? (
				<Screen bodyClassName="p-3 text-sm">
					<p className="mb-3 max-w-3xl">
						Type words to search ids, names, users, and sessions. Use{" "}
						<code className="hw-glow-text">field:value</code> to filter, and
						combine terms with <code>AND</code>, <code>OR</code>,{" "}
						<code>NOT</code>, and parentheses. Click a field to add it.
					</p>
					<div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
						{fields.map((f) => (
							<button
								key={f.field}
								type="button"
								className="flex gap-2 py-0.5 text-left"
								onClick={() =>
									setDraft((d) => `${d ? `${d} ` : ""}${f.field}:`)
								}
							>
								<code className="hw-glow-text">{f.field}:</code>
								<span className="hw-glass-dim">{f.help}</span>
							</button>
						))}
					</div>
				</Screen>
			) : null}
		</div>
	);
}

/** A row of latching keys where one is on, like a mode selector. */
export function KeyGroup<T extends string>({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: T;
	options: { value: T; label: string; led?: "green" | "amber" | "red" }[];
	onChange: (value: T) => void;
}) {
	return (
		<fieldset className="inline-flex flex-col gap-1.5">
			<legend className="hw-silk hw-silk-dim mb-1.5">{label}</legend>
			<div className="flex gap-1.5">
				{options.map((o) => (
					<PushButton
						key={o.value}
						aria-pressed={o.value === value}
						led
						ledColor={o.led ?? "amber"}
						active={o.value === value}
						onClick={() => onChange(o.value)}
					>
						{o.label}
					</PushButton>
				))}
			</div>
		</fieldset>
	);
}

/** Props that make a table row open something by click, Enter, or Space. */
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

export function rowAction(open: () => void) {
	return {
		tabIndex: 0,
		onClick: open,
		onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
			if (event.target !== event.currentTarget) return;
			if (event.key !== "Enter" && event.key !== " ") return;
			event.preventDefault();
			open();
		},
	};
}

const LEVEL_LED = { ERROR: "red", WARNING: "amber" } as const;

export function LevelLed({ level }: { level: Level }) {
	const color =
		level === "ERROR" || level === "WARNING" ? LEVEL_LED[level] : null;
	return (
		<span className="inline-flex items-center gap-2">
			<Led on={!!color} color={color ?? "green"} size={7} />
			<span
				className={cn(
					"hw-level-word text-xs",
					color
						? `hw-${level === "ERROR" ? "error" : "warning"}`
						: "hw-glass-dim",
				)}
			>
				{level === "ERROR" ? "Error" : level === "WARNING" ? "Warning" : "OK"}
			</span>
		</span>
	);
}

/** Tags as small chips that add a filter on click. */
/** A stable hue for a tag, so one tag has the same color on every page. */
function tagHue(tag: string) {
	let hash = 0;
	for (const char of tag) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
	return (hash % 12) * 30;
}

export function TagChips({
	tags,
	onSelect,
	className,
}: {
	tags: string[];
	onSelect?: (tag: string) => void;
	className?: string;
}) {
	if (!tags.length) return null;
	return (
		<span className={cn("inline-flex flex-wrap gap-1", className)}>
			{tags.map((tag) => (
				<button
					key={tag}
					type="button"
					className="hw-chip"
					style={{ "--chip-hue": tagHue(tag) } as CSSProperties}
					disabled={!onSelect}
					onClick={(e) => {
						e.stopPropagation();
						onSelect?.(tag);
					}}
				>
					{tag}
				</button>
			))}
		</span>
	);
}

/** An empty, loading, or failed display: a status LED and a dot-matrix line. */
export function SignalState({
	state,
	title,
	children,
	onRetry,
}: {
	state: "empty" | "loading" | "error";
	title: string;
	children?: ReactNode;
	onRetry?: () => void;
}) {
	return (
		<div
			role={state === "error" ? "alert" : "status"}
			className="flex flex-col items-center gap-3 py-12 text-center"
		>
			<div className="flex items-center gap-3">
				<Led
					on
					blink={state === "loading"}
					color={
						state === "error" ? "red" : state === "loading" ? "amber" : "green"
					}
				/>
				<Lcd
					kind="dot"
					value={title.toUpperCase()}
					size={16}
					tint={state === "error" ? "red" : undefined}
				/>
			</div>
			{children ? (
				<Strip className="hw-strip-block max-w-md">{children}</Strip>
			) : null}
			{onRetry ? <PushButton onClick={onRetry}>Retry</PushButton> : null}
		</div>
	);
}
