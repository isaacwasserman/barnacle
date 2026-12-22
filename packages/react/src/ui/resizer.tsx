import { type CSSProperties, useCallback, useState } from "react";
import { cn } from "../lib/utils.js";

const STEP = 24;

function readWidth(key: string, fallback: number) {
	try {
		const value = Number(localStorage.getItem(key));
		return value > 0 ? value : fallback;
	} catch {
		return fallback;
	}
}

/** A width that the user can change and that is kept in localStorage. */
export function useStoredWidth(key: string, fallback: number) {
	const [width, setWidth] = useState(() =>
		typeof window === "undefined" ? fallback : readWidth(key, fallback),
	);
	const commit = useCallback(
		(next: number) => {
			setWidth(next);
			try {
				localStorage.setItem(key, String(next));
			} catch {}
		},
		[key],
	);
	const reset = useCallback(() => {
		setWidth(fallback);
		try {
			localStorage.removeItem(key);
		} catch {}
	}, [key, fallback]);
	return { width, setWidth, commit, reset };
}

/**
 * A vertical edge that the user can drag to change a width. The arrow keys
 * move it and a double click resets it. With edge "start" the edge is on the
 * left of what it sizes, so a drag to the left widens it.
 *
 * `column` is an edge over a table or a track list, placed by `style`.
 * `panel` stands in the gap between two modules, from the xl breakpoint up.
 */
export function Resizer({
	label,
	width,
	min,
	max,
	edge = "end",
	variant = "column",
	onChange,
	onCommit,
	onReset,
	style,
}: {
	label: string;
	width: number;
	min: number;
	/** A function reads the room at the time of the drag. */
	max: number | (() => number);
	edge?: "start" | "end";
	variant?: "column" | "panel";
	onChange: (width: number) => void;
	onCommit: (width: number) => void;
	onReset: () => void;
	style?: CSSProperties;
}) {
	const [drag, setDrag] = useState<{ x: number; width: number } | null>(null);
	const sign = edge === "start" ? -1 : 1;
	const limit = () => Math.max(min, typeof max === "function" ? max() : max);
	const clamp = (next: number) =>
		Math.round(Math.min(limit(), Math.max(min, next)));
	const at = (x: number) =>
		clamp((drag?.width ?? width) + sign * (x - (drag?.x ?? x)));
	return (
		<div
			data-slot="resizer"
			role="separator"
			aria-orientation="vertical"
			aria-label={label}
			aria-valuenow={Math.round(width)}
			aria-valuemin={min}
			aria-valuemax={typeof max === "number" ? Math.round(max) : undefined}
			tabIndex={0}
			data-active={drag ? "" : undefined}
			className={cn(
				variant === "column"
					? "hw-col-resize absolute inset-y-0"
					: "hw-panel-resize hidden xl:block",
			)}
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
					e.key === "ArrowLeft" ? -STEP : e.key === "ArrowRight" ? STEP : 0;
				if (!step) return;
				e.preventDefault();
				onCommit(clamp(width + sign * step));
			}}
		/>
	);
}
