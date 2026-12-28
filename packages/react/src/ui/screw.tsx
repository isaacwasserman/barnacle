import { useId } from "react";
import { cn } from "../lib/utils.js";

/** A Phillips pan-head screw. `turn` sets the slot angle in degrees. */
export function Screw({
	size = 12,
	turn = 20,
	className,
}: {
	size?: number;
	turn?: number;
	className?: string;
}) {
	const id = useId();
	return (
		<svg
			data-slot="screw"
			viewBox="0 0 20 20"
			width={size}
			height={size}
			className={cn("flex-none", className)}
			aria-hidden="true"
		>
			<defs>
				<radialGradient id={`${id}h`} cx="35%" cy="30%" r="75%">
					<stop offset="0" style={{ stopColor: "var(--hw-steel-hi)" }} />
					<stop offset="0.55" style={{ stopColor: "var(--hw-steel)" }} />
					<stop offset="1" style={{ stopColor: "var(--hw-steel-lo)" }} />
				</radialGradient>
			</defs>
			<circle cx="10" cy="10.6" r="9.4" style={{ fill: "var(--hw-cast)" }} />
			<circle cx="10" cy="10" r="9" fill={`url(#${id}h)`} />
			<circle
				cx="10"
				cy="10"
				r="8.6"
				fill="none"
				strokeWidth="0.8"
				style={{ stroke: "var(--hw-steel-lo)" }}
			/>
			<g transform={`rotate(${turn} 10 10)`} strokeLinecap="round">
				<path
					d="M10 4.5v11M4.5 10h11"
					strokeWidth="2.6"
					className="hw-screw-slot"
				/>
				<path
					d="M10.6 5v10M5 10.6h10"
					strokeWidth="0.6"
					className="hw-screw-slot-hi"
					opacity="0.7"
				/>
			</g>
		</svg>
	);
}
