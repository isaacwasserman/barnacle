import type { ReactNode } from "react";
import { cn } from "../../lib/utils.js";
import { LedLadder } from "../led.js";

type Zones = Parameters<typeof LedLadder>[0]["zones"];

/** A table cell with an LED bar scaled to the page maximum and its value. */
export function MeterCell({
	value,
	level,
	zones,
	tone,
	segments = 12,
	className,
}: {
	value: string;
	level: number;
	zones?: Zones;
	tone?: string;
	segments?: number;
	className?: string;
}) {
	return (
		<td className={cn("px-3 py-2", className)}>
			<div className="flex items-center justify-end gap-3">
				<LedLadder
					value={level}
					segments={segments}
					zones={zones ?? [[0, "green"]]}
					className="max-sm:hidden"
				/>
				<span
					className={cn("flex-none whitespace-nowrap text-right sm:w-20", tone)}
				>
					{value}
				</span>
			</div>
		</td>
	);
}

export function Th({
	children,
	right,
	className,
}: {
	children?: ReactNode;
	right?: boolean;
	className?: string;
}) {
	return (
		<th className={cn("hw-th px-3 py-1.5", right && "text-right", className)}>
			{children}
		</th>
	);
}

/** Scales a value to the largest value on the page, 0 to 1. */
export function share(value: number | null | undefined, max: number) {
	return max && value ? value / max : 0;
}
