import type * as React from "react";
import { cn } from "../lib/utils.js";

/** A small square label, used for tags and model parameters. */
export function Badge({ className, ...props }: React.ComponentProps<"span">) {
	return (
		<span
			className={cn(
				"inline-flex w-fit shrink-0 items-center gap-1 border border-line px-1.5 text-xs leading-[18px] whitespace-nowrap text-ink-soft",
				className,
			)}
			{...props}
		/>
	);
}
