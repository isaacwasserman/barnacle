import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { cn } from "../lib/utils.js";
import { AliasText } from "./alias.js";

function Primitive({ value }: { value: unknown }) {
	if (value === null)
		return <span className="text-muted-foreground">null</span>;
	if (typeof value === "string")
		return (
			<span className="break-all whitespace-pre-wrap text-type-event">
				"<AliasText text={value} />"
			</span>
		);
	if (typeof value === "number")
		return <span className="text-type-generation">{value}</span>;
	if (typeof value === "boolean")
		return <span className="text-type-tool">{String(value)}</span>;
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
		name !== undefined ? (
			<span className="text-muted-foreground">{name}: </span>
		) : null;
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
				className="-ml-4 inline-flex items-center gap-0.5 text-left hover:text-foreground"
				aria-expanded={open}
			>
				<ChevronRight
					className={cn(
						"size-3.5 text-muted-foreground transition-transform",
						open && "rotate-90",
					)}
				/>
				{label}
				<span className="text-muted-foreground">{summary}</span>
			</button>
			{open ? (
				<div className="border-l border-border">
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
				"overflow-x-auto pl-4 font-mono text-xs leading-5",
				className,
			)}
		>
			<Node value={value} depth={0} defaultDepth={defaultDepth} />
		</div>
	);
}
