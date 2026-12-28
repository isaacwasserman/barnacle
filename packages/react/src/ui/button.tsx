import { Slot } from "@radix-ui/react-slot";
import { type VariantProps, cva } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../lib/utils.js";
import { Led } from "./led.js";

export const buttonVariants = cva("", {
	variants: {
		variant: {
			/** A raised metal key, lit by the WebGL rig. */
			key: "hw-button hw-silk",
			/** A square rubber cap. */
			cap: "hw-button hw-silk hw-button-cap",
			/** A key level with the display it joins, so the rig does not draw it. */
			flush: "hw-button hw-silk",
			/** A small latching key on a track head. */
			fold: "hw-button hw-fold-key flex-none",
			/** Flat print that lights up on hover. */
			ghost: "hw-ghost",
			/** Glowing text on a display, for a value that opens something. */
			link: "hw-glow-text text-left",
			/** Text in a table cell that filters or opens something: plain until hover. */
			inline: "block max-w-full truncate text-left hover:text-glow",
		},
		size: {
			default: "",
			icon: "hw-icon-key",
		},
	},
	defaultVariants: { variant: "key", size: "default" },
});

type ButtonProps = ComponentProps<"button"> &
	VariantProps<typeof buttonVariants> & {
		/** Render the child element, such as a link, with the button's look. */
		asChild?: boolean;
		/** Latched: the key stays down and its legend lights. */
		active?: boolean;
		/** An amber lamp beside the legend that shows `active`. */
		led?: boolean;
	};

const RIG_LIT = new Set(["key", "cap", "fold"]);

export function Button({
	className,
	variant = "key",
	size,
	asChild,
	active,
	led,
	type,
	children,
	...props
}: ButtonProps) {
	const Comp = asChild ? Slot : "button";
	const pressed =
		active ||
		props["aria-pressed"] === true ||
		props["aria-pressed"] === "true" ||
		(props["aria-current"] !== undefined && props["aria-current"] !== false);
	const lit = RIG_LIT.has(variant ?? "key");
	return (
		<Comp
			data-slot="button"
			type={asChild ? undefined : (type ?? "button")}
			data-gl={lit ? "key" : undefined}
			data-gl-cap={variant === "cap" ? "" : undefined}
			data-gl-pressed={lit && pressed ? "" : undefined}
			className={cn(buttonVariants({ variant, size }), className)}
			{...props}
		>
			{led && !asChild ? (
				<>
					<Led on={!!active} color="amber" size={6} />
					{children}
				</>
			) : (
				children
			)}
		</Comp>
	);
}
