import {
	type ReactNode,
	createContext,
	useContext,
	useEffect,
	useRef,
} from "react";
import type { PortalTheme } from "../lib/theme.js";
import { cn } from "../lib/utils.js";
import { startLightRig } from "./gl/rig.js";

const ThemeContext = createContext<PortalTheme>("dark");

/** The theme of the nearest `HardwareRoot`, also inside a React portal. */
export function useHardwareTheme() {
	return useContext(ThemeContext);
}

/**
 * The hardware skin's root. A WebGL canvas under the content lights every
 * `[data-gl]` surface; without WebGL2 the CSS paint stays. Content in a React
 * portal, such as a popover, needs a root of its own.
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
		<ThemeContext.Provider value={theme}>
			<div
				ref={ref}
				data-slot="hardware-root"
				data-theme={theme}
				className={cn("barnacle-hw relative", className)}
			>
				<canvas ref={canvas} className="hw-gl-canvas" />
				<div className="relative">{children}</div>
			</div>
		</ThemeContext.Provider>
	);
}

/**
 * A `.barnacle-hw` box for content that a React portal moves out of the
 * portal's root, so that the scoped stylesheet still applies to it. It draws
 * no box.
 */
export function HardwareLayer({ children }: { children: ReactNode }) {
	return (
		<div data-slot="hardware-layer" className="barnacle-hw hw-layer">
			{children}
		</div>
	);
}
