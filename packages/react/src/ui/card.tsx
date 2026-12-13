import type * as React from "react";
import { cn } from "../lib/utils.js";

/** A raised board with a wide pixel frame. Use it for the one lead figure of a view. */
export function Board({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			className={cn("frame-wide bg-raise px-6 pt-4 pb-2", className)}
			{...props}
		/>
	);
}

/** A section heading: a label, not a sentence. */
export function SectionTitle({
	className,
	...props
}: React.ComponentProps<"h2">) {
	return (
		<h2 className={cn("text-[15px] font-semibold", className)} {...props} />
	);
}
