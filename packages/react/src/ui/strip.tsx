import { type VariantProps, cva } from "class-variance-authority";
import type { ReactNode } from "react";
import { cn } from "../lib/utils.js";
import type { LcdTint } from "./lcd.js";

const stripVariants = cva("hw-strip", {
	variants: {
		tint: {
			amber: "",
			green: "hw-lcd-green",
			blue: "hw-lcd-blue",
			red: "hw-lcd-red",
		},
		layout: {
			inline: "",
			/** Wrapped text, in a block. */
			block: "hw-strip-block",
			/** A second line under a readout's LCD. */
			under: "hw-strip-under",
		},
		/** Dot-matrix type. */
		dot: { true: "hw-strip-dot" },
	},
	defaultVariants: { tint: "amber", layout: "inline" },
});

/** A small backlit strip for short text that comes from data. */
export function Strip({
	children,
	tint,
	layout,
	dot,
	className,
	title,
}: VariantProps<typeof stripVariants> & {
	children: ReactNode;
	tint?: LcdTint;
	className?: string;
	title?: string;
}) {
	return (
		<span
			data-slot="strip"
			className={cn(stripVariants({ tint, layout, dot }), className)}
			title={title}
		>
			{children}
		</span>
	);
}
