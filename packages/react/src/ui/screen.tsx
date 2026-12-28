import type { ReactNode } from "react";
import { cn } from "../lib/utils.js";
import { Label } from "./label.js";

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
	const glass = (
		<div
			data-slot="screen"
			className={cn(
				"hw-glass flex min-w-0 flex-col",
				title || meta ? "flex-1" : className,
			)}
		>
			{head ? (
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-line border-b px-3 py-2">
					{head}
				</div>
			) : null}
			<div className={cn("min-w-0", bodyClassName)}>{children}</div>
		</div>
	);
	if (!(title || meta)) return glass;
	return (
		<div className={cn("flex min-w-0 flex-col gap-2.5", className)}>
			<div className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-2">
				{title ? (
					<Label tone="bright" asChild>
						<h3>{title}</h3>
					</Label>
				) : null}
				<div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2">
					{meta}
				</div>
			</div>
			{glass}
		</div>
	);
}
