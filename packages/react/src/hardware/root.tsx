import { type ReactNode, useEffect, useRef } from "react";
import type { PortalTheme } from "../lib/theme.js";
import { cn } from "../lib/utils.js";
import { startLightRig } from "./gl/rig.js";

/**
 * The hardware skin's root. A WebGL canvas under the content lights every
 * `[data-gl]` surface; without WebGL2 the CSS paint stays.
 */
export function HardwareRoot({
	theme,
	className,
	children,
}: {
	theme: PortalTheme;
	className?: string;
	children: ReactNode;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		if (!ref.current || !canvas.current) return;
		return startLightRig(ref.current, canvas.current) ?? undefined;
	}, []);
	return (
		<div
			ref={ref}
			data-theme={theme}
			className={cn("barnacle-hw relative", className)}
		>
			<canvas ref={canvas} className="hw-gl-canvas" />
			<div className="relative">{children}</div>
		</div>
	);
}

/**
 * A `.barnacle-hw` box for content that a portal moves out of the portal's
 * root, so that the portal's styles still apply to it. It draws no box.
 */
export function HardwareLayer({ children }: { children: ReactNode }) {
	return <div className="barnacle-hw hw-layer">{children}</div>;
}
