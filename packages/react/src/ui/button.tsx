import type * as React from "react";
import { cn } from "../lib/utils.js";

/**
 * A hardware key. A ghost button is flat print, except an icon-only one: a
 * flat icon does not read as something to press.
 */
export function Button({
	className,
	variant = "outline",
	size = "default",
	type = "button",
	...props
}: React.ComponentProps<"button"> & {
	variant?: "default" | "outline" | "ghost";
	size?: "default" | "icon";
}) {
	const key = variant !== "ghost" || size === "icon";
	return (
		<button
			type={type}
			data-gl={key ? "key" : undefined}
			className={cn(
				key ? "hw-button hw-silk" : "hw-ghost",
				size === "icon" && "hw-icon-key",
				className,
			)}
			{...props}
		/>
	);
}
