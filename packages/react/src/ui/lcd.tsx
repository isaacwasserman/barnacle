import { cn } from "../lib/utils.js";

export type LcdTint = "amber" | "green" | "blue" | "red";

export type LcdProps = {
	value: string;
	/** `seg`: seven-segment digits. `dot`: dot-matrix text. */
	kind?: "seg" | "dot";
	tint?: LcdTint;
	/** Minimum character cells. The value is right-aligned in them. */
	cells?: number;
	/** Font size in px. */
	size?: number;
	label?: string;
	className?: string;
};

/** Right-aligns the value in its cells. Dots and colons share a digit's cell. */
function segmentText(value: string, cells: number) {
	const width = value.replace(/[.:]/g, "").length;
	return " ".repeat(Math.max(0, cells - width)) + value;
}

/** Advance widths of DSEG7 Classic, in em. A dot takes no width. */
const DIGIT_EM = 0.816;
const COLON_EM = 0.2;
/** The LCD's side padding and border, in px. */
const LCD_INSET = 22;

/**
 * The font size: `size`, or less when the text would not fit the nearest
 * `.hw-fit` container (or the viewport, when there is none).
 */
function fitSize(text: string, size: number) {
	const colons = text.replace(/[^:]/g, "").length;
	const em = text.replace(/[.:]/g, "").length * DIGIT_EM + colons * COLON_EM;
	return em
		? `min(${size}px, calc((100cqi - ${LCD_INSET}px) / ${em.toFixed(3)}))`
		: size;
}

function segmentGhost(text: string) {
	return text.replace(/[^.:]/g, "8");
}

/**
 * Draws each run of spaces as an empty box of digit width, because a space in
 * DSEG7 is narrower than a digit.
 */
function segmentCells(text: string) {
	return text.split(/( +)/).map((run, i) =>
		run.startsWith(" ") ? (
			<span
				// biome-ignore lint/suspicious/noArrayIndexKey: the runs have no identity
				key={i}
				className="inline-block"
				style={{ width: `${(run.length * DIGIT_EM).toFixed(3)}em` }}
			/>
		) : (
			run
		),
	);
}

/** A backlit display: seven-segment digits or dot-matrix text. */
export function Lcd({
	value,
	kind = "seg",
	tint = "amber",
	cells = 0,
	size = 22,
	label,
	className,
}: LcdProps) {
	const text =
		kind === "seg" ? segmentText(value, cells) : value.padStart(cells, " ");
	return (
		<div
			data-slot="lcd"
			className={cn(
				"hw-lcd flex-none px-2.5 py-1.5",
				`hw-lcd-${kind}`,
				tint !== "amber" && `hw-lcd-${tint}`,
				className,
			)}
			style={{ fontSize: kind === "seg" ? fitSize(text, size) : size }}
			role={label ? "img" : undefined}
			aria-label={label ? `${label}: ${value}` : undefined}
		>
			<span className="relative">
				{kind === "seg" ? (
					<span className="hw-lcd-ghost" aria-hidden>
						{segmentGhost(text)}
					</span>
				) : null}
				<span className="hw-lcd-text" aria-hidden={label ? true : undefined}>
					{kind === "seg" ? segmentCells(text) : text}
				</span>
			</span>
		</div>
	);
}
