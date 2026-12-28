import type { ReactNode } from "react";
import { Label } from "./label.js";

/** A labelled value on a display: the label above it, or beside it on narrow screens. */
export function Field({
	label,
	children,
}: { label: string; children: ReactNode }) {
	return (
		<div
			data-slot="field"
			className="flex min-w-0 flex-col gap-0.5 max-sm:flex-row max-sm:items-baseline max-sm:gap-2"
		>
			<Label tone="glass" className="max-sm:w-[5.75rem] max-sm:flex-none">
				{label}
			</Label>
			<span className="min-w-0 text-body break-words">{children}</span>
		</div>
	);
}
