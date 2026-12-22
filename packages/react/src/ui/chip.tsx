import type { CSSProperties } from "react";
import { cn } from "../lib/utils.js";

/** A stable hue for a text, so one tag has the same color on every page. */
export function chipHue(text: string) {
	let hash = 0;
	for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
	return (hash % 12) * 30;
}

/**
 * A printed legend tab on the glass, lit in a hue taken from its text. With
 * `onSelect` it is a button, for example one that adds a filter.
 */
export function Chip({
	children,
	onSelect,
	className,
	title,
}: {
	children: string;
	onSelect?: (text: string) => void;
	className?: string;
	title?: string;
}) {
	const props = {
		"data-slot": "chip",
		className: cn("hw-chip", className),
		style: { "--chip-hue": chipHue(children) } as CSSProperties,
		title,
	};
	if (!onSelect) return <span {...props}>{children}</span>;
	return (
		<button
			type="button"
			{...props}
			onClick={(e) => {
				e.stopPropagation();
				onSelect(children);
			}}
		>
			{children}
		</button>
	);
}

/** Tags as chips. A click on one calls `onSelect`. */
export function ChipList({
	items,
	onSelect,
	className,
}: {
	items: string[];
	onSelect?: (item: string) => void;
	className?: string;
}) {
	if (!items.length) return null;
	return (
		<span
			data-slot="chip-list"
			className={cn("inline-flex flex-wrap gap-1", className)}
		>
			{items.map((item) => (
				<Chip key={item} onSelect={onSelect}>
					{item}
				</Chip>
			))}
		</span>
	);
}
