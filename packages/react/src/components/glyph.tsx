import { cn } from "../lib/utils.js";

/**
 * Pixel glyphs as bitmaps: "a" pixels take the current color, "b" pixels take
 * the ground color (for cut-outs), and "." pixels are empty.
 */
const GLYPHS = {
	warning: [
		"...a...",
		"..aaa..",
		"..aba..",
		".aabaa.",
		".aaaaa.",
		"aaabaaa",
		"aaaaaaa",
	],
	error: [
		"aa...aa",
		"aaa.aaa",
		".aaaaa.",
		"..aaa..",
		".aaaaa.",
		"aaa.aaa",
		"aa...aa",
	],
	event: [
		"...a...",
		"..aaa..",
		".aaaaa.",
		"aaaaaaa",
		".aaaaa.",
		"..aaa..",
		"...a...",
	],
	search: [".aaa..", "a...a.", "a...a.", "a...a.", ".aaaa.", "....aa"],
	caret: ["aaaaa", ".aaa.", "..a.."],
	left: ["..a", ".aa", "aaa", ".aa", "..a"],
	right: ["a..", "aa.", "aaa", "aa.", "a.."],
	up: ["..a..", ".aaa.", "aaaaa"],
	down: ["aaaaa", ".aaa.", "..a.."],
	close: ["a...a", ".a.a.", "..a..", ".a.a.", "a...a"],
	copy: ["..aaaa", "..a..a", "aaaa.a", "a..a.a", "a..aaa", "a..a..", "aaaa.."],
	check: [".....a", "....aa", "a..aa.", "aaaa..", ".aa...", "..a..."],
	help: [".aaa.", "a...a", "...a.", "..a..", ".....", "..a.."],
	sun: [
		"...a...",
		".a...a.",
		"..aaa..",
		"a.aaa.a",
		"..aaa..",
		".a...a.",
		"...a...",
	],
	moon: [
		"..aa...",
		".aa....",
		"aaa....",
		"aaa....",
		"aaaa...",
		".aaaaa.",
		"..aaa..",
	],
	text: [
		"aaaaaaa",
		".......",
		"aaaaa..",
		".......",
		"aaaaaaa",
		".......",
		"aaaa...",
	],
	braces: [
		".aa.aa.",
		".a...a.",
		".a...a.",
		"a.....a",
		".a...a.",
		".a...a.",
		".aa.aa.",
	],
	lock: [".aaa.", "a...a", "a...a", "aaaaa", "aabaa", "aabaa", "aaaaa"],
	kebab: ["aa", "aa", "..", "aa", "aa", "..", "aa", "aa"],
} as const;

export type GlyphName = keyof typeof GLYPHS;

export function Glyph({
	name,
	size = 2,
	className,
	label,
}: {
	name: GlyphName;
	/** Screen pixels per glyph pixel. */
	size?: number;
	className?: string;
	/** An accessible name. Without one the glyph is decorative. */
	label?: string;
}) {
	const rows = GLYPHS[name];
	const width = rows[0]?.length ?? 0;
	return (
		<svg
			width={width * size}
			height={rows.length * size}
			viewBox={`0 0 ${width} ${rows.length}`}
			shapeRendering="crispEdges"
			className={cn("inline-block shrink-0", className)}
			role={label ? "img" : undefined}
			aria-label={label}
			aria-hidden={label ? undefined : true}
		>
			{rows.flatMap((row, y) =>
				[...row].map((pixel, x) =>
					pixel === "." ? null : (
						<rect
							// biome-ignore lint/suspicious/noArrayIndexKey: pixels are static
							key={`${x}-${y}`}
							x={x}
							y={y}
							width={1}
							height={1}
							className={pixel === "b" ? "fill-ground" : "fill-current"}
						/>
					),
				),
			)}
		</svg>
	);
}

const LOGO = [
	"..BBBBBB.....",
	".....YYYYY...",
	".......F.F.F.",
	"........FFF..",
	".........R...",
	"....RRRR.R...",
	"...RWKRWKR...",
	"...RWWRWWR...",
	"..SRRRRRRRS..",
	"..SsSsSsSsS..",
	".SSxSSxSSxSs.",
	".SSxSSxSSxSs.",
	"SSxSSxSSxSSxs",
	"SSxSSxSSxSSxs",
	".sssssssssss.",
];
const LOGO_FILL = {
	R: "fill-logo-body",
	F: "fill-logo-feather",
	W: "fill-logo-eye",
	K: "fill-logo-pupil",
	S: "fill-logo-shell",
	s: "fill-logo-shell-shade",
	x: "fill-logo-shell-shade",
	B: "fill-logo-span",
	Y: "fill-logo-span-alt",
} as const;

/** The Barnacle mark: a barnacle in its shell, reaching up into a trace. */
export function Logo({ size = 2 }: { size?: number }) {
	return (
		<svg
			width={13 * size}
			height={LOGO.length * size}
			viewBox={`0 0 13 ${LOGO.length}`}
			shapeRendering="crispEdges"
			className="shrink-0"
			aria-hidden="true"
		>
			{LOGO.flatMap((row, y) =>
				[...row].map((pixel, x) =>
					pixel === "." ? null : (
						<rect
							// biome-ignore lint/suspicious/noArrayIndexKey: pixels are static
							key={`${x}-${y}`}
							x={x}
							y={y}
							width={1}
							height={1}
							className={LOGO_FILL[pixel as keyof typeof LOGO_FILL]}
						/>
					),
				),
			)}
		</svg>
	);
}

/**
 * A stepped bar: `cells` blocks, of which a share of `value` (0 to 1) are lit.
 * A value above zero always lights at least one block.
 */
export function Steps({
	value,
	cells = 20,
	tone = "bg-ink-soft",
	className,
}: {
	value: number;
	cells?: number;
	tone?: string;
	className?: string;
}) {
	const lit =
		value > 0 ? Math.max(1, Math.round(Math.min(value, 1) * cells)) : 0;
	return (
		<span
			className={cn("grid h-3 grid-flow-col gap-0.5", className)}
			style={{ gridAutoColumns: "minmax(0, 1fr)" }}
			aria-hidden
		>
			{Array.from({ length: cells }, (_, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: blocks are positional
				<i key={i} className={i < lit ? tone : "bg-off"} />
			))}
		</span>
	);
}
