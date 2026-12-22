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
import { useNav } from "../lib/portal-state.js";
import { TIME_RANGES } from "../lib/time-range.js";
import { cn } from "../lib/utils.js";
import { KeyIcon, SmoothGlyph } from "./icons.js";
import { Knob } from "./knob.js";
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

/**
 * A count on a small LCD with a printed caption, for a module's title row.
 * With `action`, the caption comes first and the action key joins the LCD.
 * `stacked` prints the caption above a larger LCD, for a filter row.
 */
export function Counter({
	value,
	caption,
	action,
	stacked,
}: {
	value: number;
	caption: string;
	action?: ReactNode;
	stacked?: boolean;
}) {
	const text = formatNumber(value);
	const lcd = (
		<Lcd
			value={text}
			kind="dot"
			cells={Math.max(3, text.length)}
			size={stacked ? 15 : 12}
			tint="blue"
			label={caption}
			className={stacked ? "px-2.5 py-0.5" : "px-2 py-0.5"}
		/>
	);
	const silk = <span className="hw-silk hw-silk-dim">{caption}</span>;
	const display = action ? (
		<span className="hw-counter-group" data-size={stacked ? "lg" : undefined}>
			{lcd}
			{action}
		</span>
	) : (
		lcd
	);
	if (stacked)
		return (
			<span className="flex flex-col items-start gap-1.5">
				{silk}
				{display}
			</span>
		);
	return (
		<span className="flex items-center gap-2">
			{action ? silk : display}
			{action ? display : silk}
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
			className="hw-transport flex flex-wrap items-center justify-between gap-4"
		>
			<Lcd
				kind="dot"
				tint="blue"
				size={12}
				className="px-2 py-0.5"
				value={
					total
						? `${formatNumber(offset + 1)}–${formatNumber(Math.min(offset + limit, total))} of ${formatNumber(total)}`
						: "No results"
				}
			/>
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
					kind="dot"
					tint="blue"
					value={`${page}`}
					cells={3}
					size={12}
					className="px-2 py-0.5"
					label={`Page ${page} of ${pages}`}
				/>
				<span className="hw-silk hw-silk-dim">of</span>
				<Lcd
					kind="dot"
					tint="blue"
					value={`${pages}`}
					cells={3}
					size={12}
					className="px-2 py-0.5"
					label="Pages"
				/>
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

/**
 * A search field on a glass display. `fields` adds a syntax key. `compact`
 * drops the Enter key (the Return key submits) and shrinks the syntax key.
 */
export function SearchDisplay({
	value,
	onSubmit,
	placeholder,
	fields,
	compact,
}: {
	value: string;
	onSubmit: (value: string) => void;
	placeholder: string;
	fields?: { field: string; help: string }[];
	compact?: boolean;
}) {
	const [draft, setDraft] = useState(value);
	const [help, setHelp] = useState(false);
	useEffect(() => setDraft(value), [value]);
	return (
		<div className="flex min-w-0 flex-1 basis-96 flex-col gap-2">
			<form
				className="flex min-w-0 flex-wrap items-center gap-2"
				onSubmit={(e) => {
					e.preventDefault();
					onSubmit(draft.trim());
				}}
			>
				<div
					className={cn(
						"hw-glass flex min-w-0 flex-1 items-center gap-2 px-3",
						!compact && "basis-full sm:basis-0",
					)}
				>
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
				{compact ? null : (
					<PushButton type="submit" className="flex-1 sm:flex-none">
						Enter
					</PushButton>
				)}
				{fields ? (
					<PushButton
						className={compact ? "flex-none" : "flex-1 sm:flex-none"}
						led={!compact}
						active={help}
						aria-pressed={compact ? help : undefined}
						aria-expanded={help}
						aria-label={compact ? "Search syntax" : undefined}
						onClick={() => setHelp((h) => !h)}
					>
						{compact ? "?" : "Syntax"}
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

/**
 * A mode selector: keys joined in one recessed slot, where one is on. The
 * keys stay level, and the selected key lights up.
 */
export function KeyGroup<T extends string>({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: T;
	options: { value: T; label: string }[];
	onChange: (value: T) => void;
}) {
	return (
		<fieldset className="inline-flex min-w-0 items-center gap-3">
			{/* A legend cannot sit in a flex row, so a span shows the label. */}
			<legend className="sr-only">{label}</legend>
			<span aria-hidden className="hw-silk hw-silk-dim">
				{label}
			</span>
			<div className="hw-segment flex">
				{options.map((o) => {
					const on = o.value === value;
					return (
						<button
							key={o.value}
							type="button"
							aria-pressed={on}
							data-gl="key"
							data-gl-pressed={on ? "" : undefined}
							className="hw-button hw-silk flex-1 whitespace-nowrap"
							onClick={() => onChange(o.value)}
						>
							<Led on={on} color="amber" size={6} />
							{o.label}
						</button>
					);
				})}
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
export function tagHue(tag: string) {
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
	surface = "panel",
	children,
	onRetry,
}: {
	state: "empty" | "loading" | "error";
	title: string;
	/** On glass, the text shows on the screen itself, without LCD windows. */
	surface?: "panel" | "glass";
	children?: ReactNode;
	onRetry?: () => void;
}) {
	const tint = state === "error" ? "red" : "blue";
	return (
		<div
			role={state === "error" ? "alert" : "status"}
			className="flex flex-col items-center gap-3 py-12 text-center"
		>
			<div className="flex items-center gap-3">
				<Led
					on={state !== "empty"}
					blink={state === "loading"}
					color={state === "error" ? "red" : "amber"}
				/>
				{surface === "glass" ? (
					<span className="hw-silk hw-glow-text">{title}</span>
				) : (
					<Lcd
						kind="dot"
						value={title.toUpperCase()}
						size={12}
						tint={tint}
						className="px-2 py-0.5"
					/>
				)}
			</div>
			{children ? (
				surface === "glass" ? (
					<p className="hw-glass-dim max-w-md text-sm">{children}</p>
				) : (
					<Strip tint={tint} className="hw-strip-block hw-strip-dot max-w-md">
						{children}
					</Strip>
				)
			) : null}
			{onRetry ? <PushButton onClick={onRetry}>Retry</PushButton> : null}
		</div>
	);
}

/**
 * The edge of a column that the user can resize: a drag or the arrow keys
 * change its width, and a double click resets it. With edge "start" the
 * handle is on the column's left edge, so a drag to the left widens it.
 */
export function ColumnResizer({
	label,
	width,
	min,
	max,
	edge = "end",
	onChange,
	onCommit,
	onReset,
	style,
}: {
	label: string;
	width: number;
	min: number;
	max: number;
	edge?: "start" | "end";
	onChange: (width: number) => void;
	onCommit: (width: number) => void;
	onReset: () => void;
	style: CSSProperties;
}) {
	const [drag, setDrag] = useState<{ x: number; width: number } | null>(null);
	const sign = edge === "start" ? -1 : 1;
	const clamp = (next: number) =>
		Math.round(Math.min(max, Math.max(min, next)));
	const at = (x: number) =>
		clamp((drag?.width ?? width) + sign * (x - (drag?.x ?? x)));
	return (
		<div
			role="separator"
			aria-orientation="vertical"
			aria-label={label}
			aria-valuenow={Math.round(width)}
			aria-valuemin={min}
			aria-valuemax={Math.round(max)}
			tabIndex={0}
			className="hw-col-resize absolute inset-y-0"
			data-active={drag ? "" : undefined}
			style={style}
			onPointerDown={(e) => {
				e.currentTarget.setPointerCapture(e.pointerId);
				setDrag({ x: e.clientX, width });
			}}
			onPointerMove={(e) => {
				if (drag) onChange(at(e.clientX));
			}}
			onPointerUp={(e) => {
				if (drag) onCommit(at(e.clientX));
				setDrag(null);
			}}
			onPointerCancel={() => setDrag(null)}
			onDoubleClick={onReset}
			onKeyDown={(e) => {
				const step =
					e.key === "ArrowLeft" ? -24 : e.key === "ArrowRight" ? 24 : 0;
				if (!step) return;
				e.preventDefault();
				onCommit(clamp(width + sign * step));
			}}
		/>
	);
}

/** A labelled value: label above it, or beside it on narrow screens. */
export function Field({
	label,
	children,
}: { label: string; children: ReactNode }) {
	return (
		<div className="flex min-w-0 flex-col gap-0.5 max-sm:flex-row max-sm:items-baseline max-sm:gap-2">
			<span className="hw-silk hw-glass-dim max-sm:w-[5.75rem] max-sm:flex-none">
				{label}
			</span>
			<span className="min-w-0 text-sm break-words">{children}</span>
		</div>
	);
}

const RANGE_OPTIONS = TIME_RANGES.map((r) => ({
	value: r.value,
	label: r.value === "all" ? "ALL" : r.value.toUpperCase(),
}));

/** The time range of the portal's scope, for a view's filter row. */
export function RangeKnob() {
	const { scope, setScope } = useNav();
	return (
		<Knob
			label="Range"
			hideLabel
			size={30}
			options={RANGE_OPTIONS}
			value={scope.range}
			onChange={(range: string) => setScope({ range })}
			defaultValue="7d"
		/>
	);
}
