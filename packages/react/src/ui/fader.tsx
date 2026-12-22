import { type CSSProperties, type PointerEvent, useId, useRef } from "react";
import { cn } from "../lib/utils.js";
import { Label } from "./label.js";
import { useSliderKeys } from "./use-slider.js";

export type FaderProps = {
	label: string;
	value: number;
	onChange: (value: number) => void;
	min?: number;
	max?: number;
	step?: number;
	format?: (value: number) => string;
	orientation?: "vertical" | "horizontal";
	/** Track length in px. */
	length?: number;
	/** Hides the printed label when a group legend already names the fader. */
	hideLabel?: boolean;
	className?: string;
};

const CAP_LONG = 34;
const CAP_SHORT = 18;

export function Fader({
	label,
	value,
	onChange,
	min = 0,
	max = 1,
	step = (max - min) / 100,
	format,
	orientation = "vertical",
	length = 140,
	hideLabel,
	className,
}: FaderProps) {
	const ref = useRef<HTMLDivElement>(null);
	const labelId = useId();
	const { set, onKeyDown } = useSliderKeys(ref, {
		value,
		min,
		max,
		step,
		onChange,
	});
	const vertical = orientation === "vertical";
	const travel = length - CAP_SHORT;
	const fraction = max === min ? 0 : (value - min) / (max - min);
	const offset = fraction * travel;

	const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
		const rect = event.currentTarget.getBoundingClientRect();
		const position = vertical
			? rect.bottom - event.clientY - CAP_SHORT / 2
			: event.clientX - rect.left - CAP_SHORT / 2;
		set(min + (position / travel) * (max - min));
	};

	return (
		<div
			data-slot="fader"
			className={cn(
				"inline-flex items-center gap-2",
				vertical ? "flex-col" : "flex-row-reverse",
				className,
			)}
		>
			<div
				ref={ref}
				role="slider"
				tabIndex={0}
				aria-labelledby={labelId}
				aria-orientation={orientation}
				aria-valuemin={min}
				aria-valuemax={max}
				aria-valuenow={value}
				aria-valuetext={format?.(value)}
				className="hw-fader"
				style={
					vertical
						? { width: CAP_LONG + 8, height: length }
						: { width: length, height: CAP_LONG + 8 }
				}
				onKeyDown={onKeyDown}
				onPointerDown={(event) => {
					if (event.button !== 0) return;
					event.currentTarget.setPointerCapture(event.pointerId);
					event.currentTarget.focus();
					fromPointer(event);
				}}
				onPointerMove={(event) => {
					if (event.currentTarget.hasPointerCapture(event.pointerId))
						fromPointer(event);
				}}
			>
				<div
					className="hw-fader-slot"
					style={
						vertical
							? { left: "50%", width: 6, marginLeft: -3, top: 4, bottom: 4 }
							: { top: "50%", height: 6, marginTop: -3, left: 4, right: 4 }
					}
				/>
				<div
					className="hw-fader-fill"
					style={
						vertical
							? {
									left: "50%",
									width: 2,
									marginLeft: -1,
									bottom: 5,
									height: Math.max(0, offset),
								}
							: {
									top: "50%",
									height: 2,
									marginTop: -1,
									left: 5,
									width: Math.max(0, offset),
								}
					}
				/>
				<div
					className="hw-fader-cap"
					data-gl="fader-cap"
					style={
						vertical
							? ({
									left: 4,
									right: 4,
									height: CAP_SHORT,
									bottom: offset,
									"--cap-dir": "0deg",
								} as CSSProperties)
							: ({
									top: 4,
									bottom: 4,
									width: CAP_SHORT,
									left: offset,
									"--cap-dir": "90deg",
								} as CSSProperties)
					}
				>
					<div
						className="hw-fader-line"
						style={
							vertical
								? { left: 2, right: 2, top: "50%", height: 2, marginTop: -1 }
								: { top: 2, bottom: 2, left: "50%", width: 2, marginLeft: -1 }
						}
					/>
				</div>
			</div>
			<Label id={labelId} tone="bright" className={cn(hideLabel && "sr-only")}>
				{label}
			</Label>
		</div>
	);
}
