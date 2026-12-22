import { Slot } from "@radix-ui/react-slot";
import { type VariantProps, cva } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../lib/utils.js";

export const labelVariants = cva("hw-silk", {
	variants: {
		tone: {
			/** Bright print, for a module title. */
			bright: "",
			/** Dim print on a panel. */
			dim: "hw-silk-dim",
			/** Dim print on a glass display. */
			glass: "hw-silk-glass",
		},
	},
	defaultVariants: { tone: "dim" },
});

/** Silkscreen print: the small capitals that name a control or a value. */
export function Label({
	className,
	tone,
	asChild,
	...props
}: ComponentProps<"span"> &
	VariantProps<typeof labelVariants> & { asChild?: boolean }) {
	const Comp = asChild ? Slot : "span";
	return (
		<Comp
			data-slot="label"
			className={cn(labelVariants({ tone }), className)}
			{...props}
		/>
	);
}
