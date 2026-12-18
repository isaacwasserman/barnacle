import {
	type CSSProperties,
	type ComponentProps,
	useRef,
	useState,
} from "react";
import { cn } from "../lib/utils.js";
import { Led, type LedColor } from "./led.js";

/** Pointer travel, in px, for a full flip of the bat. */
const FLIP_SPAN = 31;
const CLICK_SLOP = 3;

/**
 * A bat-handle toggle switch, with its states printed above and below. A click
 * flips it; a vertical drag moves the bat, which then falls to the nearer side.
 */
export function Toggle({
	checked,
	onChange,
	label,
	on = "On",
	off = "Off",
}: {
	checked: boolean;
	onChange: (checked: boolean) => void;
	label: string;
	on?: string;
	off?: string;
}) {
	const [dragFlip, setDragFlip] = useState<number | null>(null);
	const drag = useRef<{ y: number; from: number; moved: boolean } | null>(null);
	const skipClick = useRef(false);
	const flip = dragFlip ?? (checked ? 1 : 0);
	const end = () => {
		const start = drag.current;
		drag.current = null;
		if (!start?.moved) return;
		skipClick.current = true;
		setDragFlip(null);
		const next = flip > 0.5;
		if (next !== checked) onChange(next);
	};
	return (
		<div className="inline-flex flex-col items-center gap-0.5">
			<span className="hw-silk hw-silk-dim" aria-hidden>
				{on}
			</span>
			<button
				type="button"
				role="switch"
				aria-checked={checked}
				aria-label={label}
				className="hw-toggle"
				data-gl="toggle"
				data-gl-checked={checked ? "" : undefined}
				data-gl-flip={flip.toFixed(3)}
				data-gl-dragging={dragFlip === null ? undefined : ""}
				style={{ "--flip": flip } as CSSProperties}
				onClick={() => {
					if (skipClick.current) {
						skipClick.current = false;
						return;
					}
					onChange(!checked);
				}}
				onPointerDown={(event) => {
					if (event.button !== 0) return;
					event.currentTarget.setPointerCapture(event.pointerId);
					skipClick.current = false;
					drag.current = { y: event.clientY, from: flip, moved: false };
				}}
				onPointerMove={(event) => {
					const start = drag.current;
					if (!start) return;
					const dy = start.y - event.clientY;
					if (!start.moved && Math.abs(dy) < CLICK_SLOP) return;
					start.moved = true;
					setDragFlip(Math.min(1, Math.max(0, start.from + dy / FLIP_SPAN)));
				}}
				onPointerUp={end}
				onPointerCancel={end}
			>
				<span className="hw-toggle-nut" />
				<span className="hw-toggle-bat" />
			</button>
			<span className="hw-silk hw-silk-dim" aria-hidden>
				{off}
			</span>
		</div>
	);
}

/** A push button. With `led`, a lamp beside the text shows the active state. */
export function PushButton({
	className,
	led,
	ledColor,
	active,
	cap,
	type = "button",
	children,
	...props
}: ComponentProps<"button"> & {
	led?: boolean;
	ledColor?: LedColor;
	active?: boolean;
	/** A square rubber cap instead of a metal key. */
	cap?: boolean;
}) {
	return (
		<button
			type={type}
			className={cn("hw-button hw-silk", cap && "hw-button-cap", className)}
			data-gl="key"
			data-gl-cap={cap ? "" : undefined}
			data-gl-pressed={
				active ||
				props["aria-pressed"] === true ||
				props["aria-pressed"] === "true" ||
				(props["aria-current"] !== undefined && props["aria-current"] !== false)
					? ""
					: undefined
			}
			{...props}
		>
			{led ? <Led on={!!active} color={ledColor} size={6} /> : null}
			{children}
		</button>
	);
}
