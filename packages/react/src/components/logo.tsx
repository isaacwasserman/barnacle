export const LOGO = [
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
