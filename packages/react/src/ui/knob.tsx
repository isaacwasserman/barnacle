import { type CSSProperties, useId, useRef, useState } from "react";
import { cn } from "../lib/utils.js";
import { Label } from "./label.js";
import { useSliderKeys } from "./use-slider.js";

const SWEEP = 270;
const START = -135;
/** Pixels of vertical drag for a full turn. Shift makes it ten times finer. */
const DRAG_SPAN = 220;
/** Pointer travel, in px, below which a press counts as a click. */
const CLICK_SLOP = 3;

export type KnobStyle = "alu" | "bakelite" | "glass";

type KnobBase = {
	label: string;
	/** Keeps the label for screen readers only. */
	hideLabel?: boolean;
	/** Knob diameter in px. The scale adds about 40% around it. */
	size?: number;
	look?: KnobStyle;
	className?: string;
	disabled?: boolean;
};

type ContinuousKnob = KnobBase & {
	value: number;
	onChange: (value: number) => void;
	min?: number;
	max?: number;
	step?: number;
	/** Double-click goes back to this value. */
	defaultValue?: number;
	format?: (value: number) => string;
	ticks?: number;
	options?: never;
};

/** A rotary selector: one detent per option, labeled on the scale. */
type SelectorKnob<T extends string> = KnobBase & {
	options: readonly { value: T; label: string }[];
	value: T;
	onChange: (value: T) => void;
	defaultValue?: T;
};

export type KnobProps<T extends string = string> =
	| ContinuousKnob
	| SelectorKnob<T>;

function angleOf(fraction: number) {
	return START + fraction * SWEEP;
}

function polar(cx: number, cy: number, r: number, deg: number) {
	const rad = ((deg - 90) * Math.PI) / 180;
	return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)] as const;
}

function arcPath(c: number, r: number, from: number, to: number) {
	const [x1, y1] = polar(c, c, r, from);
	const [x2, y2] = polar(c, c, r, to);
	const large = to - from > 180 ? 1 : 0;
	return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
}

export function Knob<T extends string>(props: KnobProps<T>) {
	const {
		label,
		hideLabel,
		size = 56,
		look = "alu",
		className,
		disabled,
	} = props;
	const isSelector = props.options !== undefined;
	const min = isSelector ? 0 : (props.min ?? 0);
	const max = isSelector ? props.options.length - 1 : (props.max ?? 1);
	const step = isSelector ? 1 : (props.step ?? (max - min) / 100);
	const numeric = isSelector
		? Math.max(
				0,
				props.options.findIndex((o) => o.value === props.value),
			)
		: props.value;
	const emit = (next: number) => {
		if (isSelector) {
			const option = props.options[next];
			if (option) props.onChange(option.value);
		} else props.onChange(next);
	};
	const text = isSelector
		? (props.options[numeric]?.label ?? "")
		: (props.format?.(numeric) ?? String(numeric));

	const ref = useRef<HTMLDivElement>(null);
	const { set, onKeyDown } = useSliderKeys(ref, {
		value: numeric,
		min,
		max,
		step,
		onChange: emit,
	});
	const drag = useRef<{ y: number; fraction: number; moved: boolean } | null>(
		null,
	);
	/** The free angle while the knob is dragged, as a fraction of the sweep. */
	const [dragFraction, setDragFraction] = useState<number | null>(null);
	const labelId = useId();

	const fraction = max === min ? 0 : (numeric - min) / (max - min);
	const angle = angleOf(fraction);
	const shownAngle = angleOf(
		isSelector && dragFraction !== null ? dragFraction : fraction,
	);
	const dragging = dragFraction !== null;
	const box = Math.round(size * (isSelector ? 1.9 : 1.42));
	const c = box / 2;
	const ringR = size / 2 + (look === "glass" ? 6 : 4);
	const tickCount = isSelector ? props.options.length : (props.ticks ?? 11);

	const reset = () => {
		if (props.defaultValue === undefined) return;
		if (isSelector) props.onChange(props.defaultValue);
		else props.onChange(props.defaultValue);
	};

	return (
		<div
			data-slot="knob"
			className={cn(
				"inline-flex flex-col items-center gap-1",
				disabled && "opacity-50",
				className,
			)}
		>
			<div
				className="relative flex items-center justify-center"
				style={{ width: box, height: box }}
			>
				<svg
					viewBox={`0 0 ${box} ${box}`}
					className="absolute inset-0 overflow-visible"
					aria-hidden="true"
				>
					{look === "glass" ? (
						<>
							<path
								d={arcPath(c, ringR, START, START + SWEEP)}
								className="hw-scale-track"
								strokeWidth={3}
								strokeLinecap="round"
								fill="none"
							/>
							{fraction > 0.001 ? (
								<>
									<path
										d={arcPath(c, ringR, START, angle)}
										className="hw-scale-arc"
										strokeWidth={7}
										strokeLinecap="round"
										opacity={0.25}
										fill="none"
									/>
									<path
										d={arcPath(c, ringR, START, angle)}
										className="hw-scale-arc"
										strokeWidth={3}
										strokeLinecap="round"
										fill="none"
									/>
								</>
							) : null}
						</>
					) : (
						Array.from({ length: tickCount }, (_, i) => {
							const a = angleOf(tickCount === 1 ? 0 : i / (tickCount - 1));
							const major = isSelector || i % 5 === 0 || i === tickCount - 1;
							const [x1, y1] = polar(c, c, ringR, a);
							const [x2, y2] = polar(c, c, ringR + (major ? 5 : 3), a);
							return (
								<line
									key={a}
									x1={x1}
									y1={y1}
									x2={x2}
									y2={y2}
									strokeWidth={major ? 1.4 : 1}
									className={major ? "hw-scale-tick-major" : "hw-scale-tick"}
								/>
							);
						})
					)}
					{isSelector
						? props.options.map((option, i) => {
								const a = angleOf(
									props.options.length === 1
										? 0
										: i / (props.options.length - 1),
								);
								const [x, y] = polar(c, c, ringR + 15, a);
								return (
									<text
										key={option.value}
										x={x}
										y={y}
										textAnchor="middle"
										dominantBaseline="middle"
										fontSize={9}
										fontWeight={600}
										data-active={i === numeric ? "" : undefined}
										className="hw-scale-label"
									>
										{option.label}
									</text>
								);
							})
						: null}
				</svg>
				<div
					ref={ref}
					role="slider"
					tabIndex={disabled ? -1 : 0}
					aria-labelledby={labelId}
					aria-valuemin={min}
					aria-valuemax={max}
					aria-valuenow={numeric}
					aria-valuetext={text}
					aria-disabled={disabled || undefined}
					className={cn("hw-knob", `hw-knob-${look}`)}
					data-gl="knob"
					data-gl-look={look}
					data-gl-angle={shownAngle.toFixed(2)}
					style={{ "--knob": `${size}px` } as CSSProperties}
					onKeyDown={disabled ? undefined : onKeyDown}
					onDoubleClick={disabled ? undefined : reset}
					data-gl-dragging={dragging ? "" : undefined}
					onPointerDown={(event) => {
						if (disabled || event.button !== 0) return;
						event.currentTarget.setPointerCapture(event.pointerId);
						event.currentTarget.focus();
						drag.current = { y: event.clientY, fraction, moved: false };
					}}
					onPointerMove={(event) => {
						const start = drag.current;
						if (!start) return;
						const dy = start.y - event.clientY;
						if (!start.moved && Math.abs(dy) < CLICK_SLOP) return;
						start.moved = true;
						const span = event.shiftKey ? DRAG_SPAN * 10 : DRAG_SPAN;
						const next = Math.min(1, Math.max(0, start.fraction + dy / span));
						setDragFraction(next);
						set(min + next * (max - min));
					}}
					onPointerUp={() => {
						const start = drag.current;
						drag.current = null;
						setDragFraction(null);
						if (start && !start.moved && isSelector)
							emit((numeric + 1) % props.options.length);
					}}
					onPointerCancel={() => {
						drag.current = null;
						setDragFraction(null);
					}}
				>
					<div className="hw-knob-cast" />
					<div
						className="hw-knob-rotor"
						style={{ transform: `rotate(${shownAngle}deg)` }}
					>
						<div className="hw-knob-skirt" />
					</div>
					<div className="hw-knob-cap" />
					<div
						className="hw-knob-rotor"
						style={{ transform: `rotate(${shownAngle}deg)` }}
					>
						<div className="hw-knob-mark" />
					</div>
					<div className="hw-knob-light" />
				</div>
			</div>
			<Label id={labelId} tone="bright" className={cn(hideLabel && "sr-only")}>
				{label}
			</Label>
		</div>
	);
}
