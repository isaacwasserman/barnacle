import * as PopoverPrimitive from "@radix-ui/react-popover";
import type { ComponentProps } from "react";
import { cn } from "../lib/utils.js";
import { HardwareLayer, HardwareRoot, useHardwareTheme } from "./root.js";

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;

/**
 * A small panel over the page. It renders outside the portal's root, so it
 * has a hardware root of its own, in the same theme, that lights its keys on
 * its own canvas: they scroll and clip with the panel.
 */
export function PopoverContent({
	className,
	bodyClassName,
	children,
	align = "start",
	sideOffset = 6,
	collisionPadding = 8,
	...props
}: ComponentProps<typeof PopoverPrimitive.Content> & {
	bodyClassName?: string;
}) {
	const theme = useHardwareTheme();
	return (
		<PopoverPrimitive.Portal>
			<HardwareLayer>
				<PopoverPrimitive.Content
					data-slot="popover-content"
					className={cn("hw-popover z-50", className)}
					align={align}
					sideOffset={sideOffset}
					collisionPadding={collisionPadding}
					{...props}
				>
					<HardwareRoot
						theme={theme}
						className={cn("hw-face hw-preview", bodyClassName)}
					>
						{children}
					</HardwareRoot>
				</PopoverPrimitive.Content>
			</HardwareLayer>
		</PopoverPrimitive.Portal>
	);
}
