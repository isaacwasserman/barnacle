import type { GlyphName } from "../components/glyph.js";
import { cn } from "../lib/utils.js";

/** Smooth 24×24 stroke paths for each pixel glyph, for the hardware skin. */
const PATHS: Record<GlyphName, string> = {
	warning: "M12 3 2.5 20h19L12 3Zm0 6v5m0 3.2v.3",
	error: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-3.5 5.5 7 7m0-7-7 7",
	event: "M12 3.5 20.5 12 12 20.5 3.5 12Z",
	search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm4.8 11.3L20 20",
	caret: "m6 9 6 6 6-6",
	left: "m15 5-7 7 7 7",
	right: "m9 5 7 7-7 7",
	up: "m5 15 7-7 7 7",
	down: "m5 9 7 7 7-7",
	close: "m6 6 12 12M18 6 6 18",
	copy: "M9 9h10v11H9zM5 15V4h10",
	check: "m4.5 12.5 5 5L20 7",
	help: "M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4m0 3.5v.3",
	sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4",
	moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z",
	text: "M4 6h16M4 10h16M4 14h11M4 18h8",
	braces:
		"M8 4c-2 0-2.5 1-2.5 3v2c0 1.5-1 2.5-2.5 3 1.5.5 2.5 1.5 2.5 3v2c0 2 .5 3 2.5 3M16 4c2 0 2.5 1 2.5 3v2c0 1.5 1 2.5 2.5 3-1.5.5-2.5 1.5-2.5 3v2c0 2-.5 3-2.5 3",
	lock: "M6 11h12v9H6zm2.5 0V8a3.5 3.5 0 0 1 7 0v3",
	kebab: "M12 5v.5M12 12v.5M12 19v.5",
};

export function SmoothGlyph({
	name,
	height,
	className,
	label,
}: {
	name: GlyphName;
	height: number;
	className?: string;
	label?: string;
}) {
	const size = Math.max(12, Math.round(height * 1.2));
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			className={cn("inline-block shrink-0", className)}
			role={label ? "img" : undefined}
			aria-label={label}
			aria-hidden={label ? undefined : true}
		>
			<path d={PATHS[name]} />
		</svg>
	);
}

/** Solid 24×24 transport and sort marks. Text arrows like ◀ draw as emoji on iOS. */
const KEY_PATHS = {
	prev: "M17 5v14L6 12Z",
	next: "M7 5v14l11-7Z",
	first: "M19 5v14L9 12ZM5 5h2.5v14H5Z",
	last: "M5 5v14l10-7Zm11.5 0H19v14h-2.5Z",
	asc: "M12 6l7 11H5Z",
	desc: "M12 18 5 7h14Z",
} as const;

export function KeyIcon({
	name,
	size = 10,
	className,
}: {
	name: keyof typeof KEY_PATHS;
	size?: number;
	className?: string;
}) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="currentColor"
			className={cn("inline-block shrink-0", className)}
			aria-hidden="true"
		>
			<path d={KEY_PATHS[name]} />
		</svg>
	);
}
