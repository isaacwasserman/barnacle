import { useEffect, useId, useRef } from "react";
import { cn } from "../lib/utils.js";
import { Label } from "./label.js";
import { Led } from "./led.js";

const SPREAD = 44;
const PIVOT = { x: 100, y: 150 };
const RADIUS = 104;
/** VU ballistics: about 300 ms to settle, with slight overshoot. */
const OMEGA = 17;
const ZETA = 0.72;

function point(r: number, deg: number) {
	const rad = ((deg - 90) * Math.PI) / 180;
	return [PIVOT.x + r * Math.cos(rad), PIVOT.y + r * Math.sin(rad)] as const;
}

const angleOf = (fraction: number) => -SPREAD + fraction * SPREAD * 2;

const OVERRUN = { x: -400, y: -400, width: 1000, height: 1000 };

function prefersReducedMotion() {
	return (
		typeof window !== "undefined" &&
		!!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
	);
}

/**
 * An analog needle meter. `value` is 0 to 1; above `redline` the scale is red.
 * With `fill`, the meter fills its container like a `Readout`, in place of
 * `width`: the label goes on top, and a cropped scale is centered in the face.
 */
export function VuMeter({
	value,
	label,
	unit = "VU",
	marks = ["0", "20", "40", "60", "80", "100"],
	redline = 0.8,
	width = 200,
	fill = false,
	className,
}: {
	value: number;
	label: string;
	unit?: string;
	marks?: string[];
	redline?: number;
	width?: number;
	fill?: boolean;
	className?: string;
}) {
	const id = useId();
	const needle = useRef<SVGGElement>(null);
	const target = Math.min(1.04, Math.max(-0.02, value));
	const state = useRef({ x: 0, v: 0 });

	useEffect(() => {
		const el = needle.current;
		if (!el) return;
		const draw = (x: number) =>
			el.setAttribute(
				"transform",
				`rotate(${angleOf(x)} ${PIVOT.x} ${PIVOT.y})`,
			);
		if (prefersReducedMotion()) {
			state.current = { x: target, v: 0 };
			draw(target);
			return;
		}
		let frame = 0;
		let last = performance.now();
		const tick = (now: number) => {
			const dt = Math.min(0.032, (now - last) / 1000);
			last = now;
			const s = state.current;
			const accel = OMEGA * OMEGA * (target - s.x) - 2 * ZETA * OMEGA * s.v;
			s.v += accel * dt;
			s.x += s.v * dt;
			draw(s.x);
			if (Math.abs(target - s.x) > 0.0005 || Math.abs(s.v) > 0.0005)
				frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}, [target]);

	const ticks = 21;
	const caption = (
		<Label tone={fill ? "dim" : "bright"}>{label}</Label>
	);
	return (
		<div
			data-slot="vu-meter"
			role="meter"
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={1}
			aria-valuenow={value}
			className={cn(
				"flex-col gap-1.5",
				fill ? "flex items-start" : "inline-flex items-center",
				className,
			)}
		>
			{fill ? caption : null}
			<div
				className={cn("hw-vu", fill && "min-h-0 flex-1 self-stretch")}
				style={fill ? undefined : { width, height: width * 0.6 }}
			>
				<svg
					// The `fill` view cuts the empty face above the marks and most of the base strip.
					viewBox={fill ? "0 22 200 90" : "0 0 200 120"}
					className="absolute inset-0 size-full"
					aria-hidden="true"
				>
					<defs>
						<radialGradient
							id={`${id}l`}
							gradientUnits="userSpaceOnUse"
							cx="100"
							cy="120"
							r="180"
							gradientTransform="translate(0 48) scale(1 0.6)"
						>
							<stop offset="0" className="hw-vu-lamp" />
							<stop offset="1" stopOpacity="0" className="hw-vu-lamp" />
						</radialGradient>
					</defs>
					{/* Face layers overrun the viewBox to fill a `fill` face of any shape. */}
					<rect {...OVERRUN} className="hw-vu-face" />
					<rect {...OVERRUN} fill={`url(#${id}l)`} />
					<path
						d={`M ${point(RADIUS, angleOf(0)).join(" ")} A ${RADIUS} ${RADIUS} 0 0 1 ${point(RADIUS, angleOf(redline)).join(" ")}`}
						fill="none"
						strokeWidth="1.2"
						className="hw-vu-ink"
					/>
					<path
						d={`M ${point(RADIUS, angleOf(redline)).join(" ")} A ${RADIUS} ${RADIUS} 0 0 1 ${point(RADIUS, angleOf(1)).join(" ")}`}
						fill="none"
						strokeWidth="5"
						className="hw-vu-red"
					/>
					{Array.from({ length: ticks }, (_, i) => {
						const f = i / (ticks - 1);
						const major = i % 4 === 0;
						const [x1, y1] = point(RADIUS, angleOf(f));
						const [x2, y2] = point(RADIUS + (major ? 9 : 5), angleOf(f));
						return (
							<line
								key={f}
								x1={x1}
								y1={y1}
								x2={x2}
								y2={y2}
								strokeWidth={major ? 1.4 : 0.9}
								className={f > redline ? "hw-vu-red" : "hw-vu-ink"}
							/>
						);
					})}
					{marks.map((mark, i) => {
						const f = marks.length === 1 ? 0 : i / (marks.length - 1);
						const [x, y] = point(RADIUS + 15, angleOf(f));
						return (
							<text
								key={mark}
								x={x}
								y={y}
								fontSize="9"
								fontWeight="600"
								textAnchor="middle"
								dominantBaseline="middle"
								className={f > redline ? "hw-vu-red-fill" : "hw-vu-ink-fill"}
							>
								{mark}
							</text>
						);
					})}
					<text
						x="100"
						y="92"
						fontSize="13"
						fontWeight="600"
						fontStyle="italic"
						textAnchor="middle"
						className="hw-vu-ink-fill"
					>
						{unit}
					</text>
					<g
						ref={needle}
						transform={`rotate(${angleOf(0)} ${PIVOT.x} ${PIVOT.y})`}
					>
						<line
							x1={PIVOT.x}
							y1={PIVOT.y}
							x2={PIVOT.x}
							y2={PIVOT.y - RADIUS - 6}
							strokeWidth="1.3"
							className="hw-vu-needle"
						/>
					</g>
					<rect
						x={OVERRUN.x}
						y="104"
						width={OVERRUN.width}
						height="200"
						className="hw-vu-ink-fill"
						opacity="0.92"
					/>
				</svg>
				<div className="hw-vu-glass" />
				<Led
					on={value >= redline}
					color="red"
					size={7}
					className="absolute top-2 right-2"
				/>
			</div>
			{fill ? null : caption}
		</div>
	);
}
