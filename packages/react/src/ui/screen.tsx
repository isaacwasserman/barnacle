import type { ReactNode } from "react";
import { cn } from "../lib/utils.js";
import { Label } from "./label.js";

/**
 * A glass display, for tables and long text. A title or `meta` adds a title
 * bar; `meta` sits on its right side.
 */
export function Screen({
	title,
	meta,
	children,
	className,
	bodyClassName,
}: {
	title?: ReactNode;
	meta?: ReactNode;
	children: ReactNode;
	className?: string;
	bodyClassName?: string;
}) {
	return (
		<div
			data-slot="screen"
			className={cn("hw-glass flex min-w-0 flex-col", className)}
		>
			{title || meta ? (
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-line border-b px-3 py-2">
					{title ? <Label tone="glass">{title}</Label> : null}
					<div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2">
						{meta}
					</div>
				</div>
			) : null}
			<div className={cn("min-w-0", bodyClassName)}>{children}</div>
		</div>
	);
}
