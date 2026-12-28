import { type ReactNode, createContext, useContext } from "react";
import { cn } from "../lib/utils.js";
import { Label } from "./label.js";

const InGroup = createContext(false);

/**
 * Several screens on one display, split by hairlines, for a small space. A
 * screen in the group shows its title in a bar on the glass, as there is no
 * panel between the screens to print it on.
 */
export function ScreenGroup({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			data-slot="screen-group"
			className={cn("hw-glass hw-screen-group flex flex-col", className)}
		>
			<InGroup.Provider value={true}>{children}</InGroup.Provider>
		</div>
	);
}

/**
 * A glass display, for tables and long text. `title` and `meta` are printed
 * on the panel above the glass: a static name, and keys or displays for it.
 * `head` is a bar inside the glass, for a header that comes from data.
 */
export function Screen({
	title,
	meta,
	head,
	children,
	className,
	bodyClassName,
}: {
	title?: ReactNode;
	meta?: ReactNode;
	head?: ReactNode;
	children: ReactNode;
	className?: string;
	bodyClassName?: string;
}) {
	const inGroup = useContext(InGroup);
	const label = title || meta;
	const bar = (
		<>
			{title ? (
				<Label tone={inGroup ? "glass" : "bright"} asChild>
					<h3>{title}</h3>
				</Label>
			) : null}
			<div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2">
				{meta}
			</div>
		</>
	);
	const inGlass = head ?? (inGroup && label ? bar : null);
	const glass = (
		<div
			data-slot="screen"
			className={cn(
				"hw-glass flex min-w-0 flex-col",
				label && !inGroup ? "flex-1" : className,
			)}
		>
			{inGlass ? (
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-line border-b px-3 py-2">
					{inGlass}
				</div>
			) : null}
			<div className={cn("min-w-0", bodyClassName)}>{children}</div>
		</div>
	);
	if (!label || inGroup) return glass;
	return (
		<div className={cn("flex min-w-0 flex-col gap-2.5", className)}>
			<div className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-2">
				{bar}
			</div>
			{glass}
		</div>
	);
}
