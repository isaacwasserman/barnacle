import type { ComponentProps } from "react";
import { cn } from "../lib/utils.js";
import { Icon } from "./icon.js";

/**
 * A text button that shows or hides content: a caret that points right when
 * closed and down when open. Without `open` it is a "show more" button, whose
 * caret always points right.
 */
export function Disclosure({
	open,
	className,
	children,
	...props
}: Omit<ComponentProps<"button">, "type"> & { open?: boolean }) {
	return (
		<button
			type="button"
			data-slot="disclosure"
			aria-expanded={open}
			className={cn(
				"flex min-w-0 items-center gap-1.5 text-left hover:text-ink",
				className,
			)}
			{...props}
		>
			<Icon
				name={open ? "down" : "right"}
				className="w-2.5 flex-none text-dim"
			/>
			{children}
		</button>
	);
}
