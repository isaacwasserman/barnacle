import { cn } from "../lib/utils.js";

export type LcdProps = {
	value: string;
	/** `seg`: seven-segment digits. `dot`: dot-matrix text. */
	kind?: "seg" | "dot";
	tint?: "amber" | "green" | "blue" | "red";
	/** Minimum character cells. The value is right-aligned in them. */
	cells?: number;
	/** Font size in px. */
	size?: number;
	label?: string;
	className?: string;
};

/** DSEG7 draws "!" as a blank cell of digit width. */
function segmentText(value: string, cells: number) {
	const text = value.replace(/ /g, "!");
	const width = text.replace(/[.:]/g, "").length;
	return "!".repeat(Math.max(0, cells - width)) + text;
}

function segmentGhost(text: string) {
	return text.replace(/[^.:]/g, "8");
}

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
			className={cn(
				"hw-lcd flex-none px-2.5 py-1.5",
				`hw-lcd-${kind}`,
				tint !== "amber" && `hw-lcd-${tint}`,
				className,
			)}
			style={{ fontSize: size }}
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
					{text}
				</span>
			</span>
		</div>
	);
}
