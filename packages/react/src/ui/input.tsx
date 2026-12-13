import type * as React from "react";
import { Glyph } from "../components/glyph.js";
import { cn } from "../lib/utils.js";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
	return (
		<input
			className={cn(
				"frame h-9 w-full min-w-0 bg-sunk px-3 text-sm text-ink outline-none focus-visible:frame-ink",
				className,
			)}
			{...props}
		/>
	);
}

/** A native select drawn as a raised pixel button with a caret. */
export function Select({
	className,
	children,
	...props
}: React.ComponentProps<"select">) {
	return (
		<span className="relative inline-flex">
			<select
				className={cn(
					"frame h-8 appearance-none bg-raise pr-8 pl-2.5 text-sm text-ink outline-none focus-visible:frame-ink",
					className,
				)}
				{...props}
			>
				{children}
			</select>
			<Glyph
				name="caret"
				className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-dim"
			/>
		</span>
	);
}
