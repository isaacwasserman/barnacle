import * as DialogPrimitive from "@radix-ui/react-dialog";
import type { ComponentProps } from "react";
import { cn } from "../lib/utils.js";
import { HardwareLayer, HardwareRoot, useHardwareTheme } from "./root.js";

export const Drawer = DialogPrimitive.Root;
export const DrawerClose = DialogPrimitive.Close;

/**
 * A panel that slides up from the bottom of a narrow screen, over a dimmed
 * page. Like a popover, it has a hardware root of its own.
 */
export function DrawerContent({
	title,
	className,
	bodyClassName,
	children,
	...props
}: ComponentProps<typeof DialogPrimitive.Content> & {
	/** The accessible name. */
	title: string;
	bodyClassName?: string;
}) {
	const theme = useHardwareTheme();
	return (
		<DialogPrimitive.Portal>
			<HardwareLayer>
				<DialogPrimitive.Overlay className="hw-drawer-overlay fixed inset-0 z-50" />
				<DialogPrimitive.Content
					data-slot="drawer-content"
					className={cn("hw-drawer fixed inset-x-0 bottom-0 z-50", className)}
					aria-describedby={undefined}
					{...props}
				>
					<DialogPrimitive.Title className="sr-only">
						{title}
					</DialogPrimitive.Title>
					<HardwareRoot
						theme={theme}
						className={cn("hw-face hw-preview", bodyClassName)}
					>
						{children}
					</HardwareRoot>
				</DialogPrimitive.Content>
			</HardwareLayer>
		</DialogPrimitive.Portal>
	);
}
