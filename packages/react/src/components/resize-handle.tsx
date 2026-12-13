import { type RefObject, useCallback, useState } from "react";

const STEP = 24;
const HANDLE_WIDTH = 16;

function readWidth(key: string, fallback: number) {
	try {
		const value = Number(localStorage.getItem(key));
		return value > 0 ? value : fallback;
	} catch {
		return fallback;
	}
}

function saveWidth(key: string, width: number) {
	try {
		localStorage.setItem(key, String(width));
	} catch {}
}

/** A panel width that the user can change and that is kept in localStorage. */
export function useStoredWidth(key: string, fallback: number) {
	const [width, setWidth] = useState(() =>
		typeof window === "undefined" ? fallback : readWidth(key, fallback),
	);
	const commit = useCallback(
		(next: number) => {
			setWidth(next);
			saveWidth(key, next);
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
 * A vertical drag handle that sets the width of the panel on its right side.
 * Arrow keys move it, and a double click resets it.
 */
export function ResizeHandle({
	container,
	width,
	min,
	minRest,
	onChange,
	onCommit,
	onReset,
	label,
}: {
	container: RefObject<HTMLElement | null>;
	width: number;
	min: number;
	/** The narrowest the space left of the handle can be. */
	minRest: number;
	onChange: (width: number) => void;
	onCommit: (width: number) => void;
	onReset: () => void;
	label: string;
}) {
	const [dragging, setDragging] = useState(false);
	const max = () =>
		Math.max(min, (container.current?.clientWidth ?? 0) - minRest);
	const clamp = (value: number) =>
		Math.round(Math.min(max(), Math.max(min, value)));
	const fromPointer = (clientX: number) => {
		const box = container.current?.getBoundingClientRect();
		return box ? clamp(box.right - clientX - HANDLE_WIDTH / 2) : width;
	};
	return (
		// biome-ignore lint/a11y/useSemanticElements: a focusable splitter needs children, which <hr> cannot have
		<div
			role="separator"
			aria-orientation="vertical"
			aria-label={label}
			aria-valuenow={width}
			aria-valuemin={min}
			tabIndex={0}
			className="group relative hidden cursor-col-resize touch-none outline-none select-none xl:block"
			onPointerDown={(e) => {
				e.currentTarget.setPointerCapture(e.pointerId);
				setDragging(true);
			}}
			onPointerMove={(e) => {
				if (dragging) onChange(fromPointer(e.clientX));
			}}
			onPointerUp={(e) => {
				if (!dragging) return;
				setDragging(false);
				onCommit(fromPointer(e.clientX));
			}}
			onDoubleClick={onReset}
			onKeyDown={(e) => {
				if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
				e.preventDefault();
				onCommit(clamp(width + (e.key === "ArrowLeft" ? STEP : -STEP)));
			}}
		>
			<span
				className={
					dragging
						? "absolute inset-y-0 left-1/2 -translate-x-1/2 border-l-2 border-ink-soft"
						: "absolute inset-y-0 left-1/2 -translate-x-1/2 border-l-2 border-line group-hover:border-line-strong group-focus-visible:border-ink-soft"
				}
			/>
		</div>
	);
}
