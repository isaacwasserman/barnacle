import { type VariantProps, cva } from "class-variance-authority";
import type * as React from "react";
import { cn } from "../lib/utils.js";

export const buttonVariants = cva(
	"inline-flex shrink-0 items-center justify-center gap-2 font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-40",
	{
		variants: {
			variant: {
				default: "frame frame-ink bg-ink text-ground hover:bg-ink-soft",
				outline: "frame bg-raise text-ink hover:bg-off",
				ghost: "text-dim hover:text-ink",
			},
			size: {
				default: "h-9 px-4 text-sm",
				sm: "h-8 px-3 text-sm",
				xs: "h-6 px-2 text-xs",
				icon: "size-8",
			},
		},
		defaultVariants: { variant: "outline", size: "default" },
	},
);

export function Button({
	className,
	variant,
	size,
	type = "button",
	...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
	return (
		<button
			type={type}
			className={cn(buttonVariants({ variant, size, className }))}
			{...props}
		/>
	);
}
