import type { Level } from "@barnacle/core/client";
import type { CSSProperties } from "react";
import { cn } from "../lib/utils.js";

export type LedColor = "green" | "amber" | "red" | "blue";

/** A panel lamp. Its lit layer fades in and out, as a lamp warms and cools. */
export function Led({
	on = true,
	color = "green",
	blink,
	size,
	label,
	className,
}: {
	on?: boolean;
	color?: LedColor;
	blink?: boolean;
	size?: number;
	label?: string;
	className?: string;
}) {
	return (
		<span
			data-slot="led"
			role={label ? "img" : undefined}
			aria-label={label}
			aria-hidden={label ? undefined : true}
			data-on={on ? "" : undefined}
			data-blink={on && blink ? "" : undefined}
			className={cn(
				"hw-led",
				color !== "green" && `hw-led-${color}`,
				className,
			)}
			style={
				size ? ({ "--led-size": `${size}px` } as CSSProperties) : undefined
			}
		/>
	);
}

const ZONE_COLOR = {
	green: "var(--hw-led-green)",
	amber: "var(--hw-led-amber)",
	red: "var(--hw-led-red)",
	blue: "var(--hw-led-blue)",
} as const;

/** A segmented LED bar. `zones` gives the fraction where each color starts. */
export function LedLadder({
	value,
	segments = 16,
	orientation = "horizontal",
	zones = [
		[0, "green"],
		[0.7, "amber"],
		[0.9, "red"],
	],
	label,
	className,
}: {
	/** 0 to 1. */
	value: number;
	segments?: number;
	orientation?: "horizontal" | "vertical";
	zones?: readonly (readonly [number, LedColor])[];
	label?: string;
	className?: string;
}) {
	const lit = Math.round(Math.min(1, Math.max(0, value)) * segments);
	const colorAt = (fraction: number) =>
		ZONE_COLOR[
			[...zones].reverse().find(([start]) => fraction >= start)?.[1] ?? "green"
		];
	return (
		<div
			role="meter"
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={1}
			aria-valuenow={value}
			className={cn(
				"flex gap-[2px]",
				orientation === "vertical"
					? "h-full w-2 flex-col-reverse"
					: "h-2 w-full",
				className,
			)}
		>
			{Array.from({ length: segments }, (_, i) => (
				<span
					// biome-ignore lint/suspicious/noArrayIndexKey: segments never reorder
					key={i}
					data-on={i < lit ? "" : undefined}
					className="hw-ladder-seg flex-1"
					style={{ "--seg": colorAt(i / segments), "--i": i } as CSSProperties}
				/>
			))}
		</div>
	);
}

const LEVEL = {
	ERROR: { color: "red", word: "Error", tone: "text-error" },
	WARNING: { color: "amber", word: "Warning", tone: "text-warning" },
} as const;

/** The level of a trace or an observation: a lamp that is lit for an error or a warning, and a word. */
export function LevelLed({ level }: { level: Level }) {
	const mark = level === "ERROR" || level === "WARNING" ? LEVEL[level] : null;
	return (
		<span data-slot="level-led" className="inline-flex items-center gap-2">
			<Led on={!!mark} color={mark?.color ?? "green"} size={7} />
			<span
				data-level={mark ? level : undefined}
				className={cn("hw-level-word text-meta", mark?.tone ?? "text-dim")}
			>
				{mark?.word ?? "OK"}
			</span>
		</span>
	);
}
