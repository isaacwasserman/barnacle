import { useState } from "react";
import { cn } from "../lib/utils.js";
import { AliasText } from "./alias.js";
import { Glyph } from "./glyph.js";

function Primitive({ value }: { value: unknown }) {
	if (value === null) return <span className="text-faint">null</span>;
	if (typeof value === "string")
		return (
			<span className="break-all whitespace-pre-wrap text-ink-soft">
				"<AliasText text={value} />"
			</span>
		);
	if (typeof value === "number")
		return <span className="text-volume">{value}</span>;
	if (typeof value === "boolean")
		return <span className="text-warning">{String(value)}</span>;
	return <span>{String(value)}</span>;
}

function Node({
	name,
	value,
	depth,
	defaultDepth,
}: { name?: string; value: unknown; depth: number; defaultDepth: number }) {
	const isObject = value !== null && typeof value === "object";
	const [open, setOpen] = useState(depth < defaultDepth);
	const label =
		name !== undefined ? <span className="text-ink">{name}: </span> : null;
	if (!isObject) {
		return (
			<div className="pl-4">
				{label}
				<Primitive value={value} />
			</div>
		);
	}
	const entries = Array.isArray(value)
		? value.map((v, i) => [String(i), v] as const)
		: Object.entries(value);
	const summary = Array.isArray(value)
		? `[${entries.length}]`
		: `{${entries.length}}`;
	return (
		<div className={cn(depth > 0 && "pl-4")}>
			<button
				type="button"
				onClick={() => setOpen((o) => !o)}
				className="-ml-4 inline-flex items-center gap-1 text-left hover:text-ink"
				aria-expanded={open}
			>
				<Glyph
					name={open ? "down" : "right"}
					size={1.5}
					className="w-2.5 text-dim"
				/>
				{label}
				<span className="text-faint">{summary}</span>
			</button>
			{open ? (
				<div className="border-l border-line">
					{entries.map(([key, child]) => (
						<Node
							key={key}
							name={key}
							value={child}
							depth={depth + 1}
							defaultDepth={defaultDepth}
						/>
					))}
				</div>
			) : null}
		</div>
	);
}

/** A collapsible JSON tree. */
export function JsonView({
	value,
	defaultDepth = 2,
	className,
}: { value: unknown; defaultDepth?: number; className?: string }) {
	return (
		<div
			className={cn(
				"overflow-x-auto pl-4 font-mono text-[13px] leading-relaxed",
				className,
			)}
		>
			<Node value={value} depth={0} defaultDepth={defaultDepth} />
		</div>
	);
}
