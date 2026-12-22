import type { ReactNode } from "react";
import { cn } from "../lib/utils.js";
import { Label } from "./label.js";
import { Lcd, type LcdTint } from "./lcd.js";
import { Strip } from "./strip.js";

/** A seven-segment value and the unit that is printed beside it. */
export type SegValue = { value: string; unit?: string };

export function segCount(n: number | null | undefined): SegValue {
	if (n === null || n === undefined) return { value: "--" };
	if (Math.abs(n) >= 1e9) return { value: (n / 1e9).toFixed(2), unit: "B" };
	if (Math.abs(n) >= 1e6) return { value: (n / 1e6).toFixed(2), unit: "M" };
	if (Math.abs(n) >= 1e5) return { value: (n / 1e3).toFixed(1), unit: "K" };
	return { value: String(Math.round(n)) };
}

export function segDuration(ms: number | null | undefined): SegValue {
	if (ms === null || ms === undefined) return { value: "--" };
	if (ms < 1000) return { value: String(Math.round(ms)), unit: "ms" };
	if (ms < 60_000) return { value: (ms / 1000).toFixed(2), unit: "s" };
	return { value: (ms / 60_000).toFixed(1), unit: "min" };
}

export function segCost(usd: number | null | undefined): SegValue {
	if (usd === null || usd === undefined) return { value: "--", unit: "$" };
	if (usd >= 1000) return { value: usd.toFixed(0), unit: "$" };
	if (usd >= 1) return { value: usd.toFixed(2), unit: "$" };
	return { value: usd.toFixed(4), unit: "$" };
}

/** A labeled LCD readout. The unit is printed on the panel, not in the LCD. */
export function Readout({
	label,
	reading,
	hint,
	tint,
	size = 30,
	cells = 6,
	className,
}: {
	label: string;
	reading: SegValue;
	/** A second line, on a strip under the LCD. */
	hint?: ReactNode;
	tint?: LcdTint;
	size?: number;
	cells?: number;
	className?: string;
}) {
	return (
		<div
			data-slot="readout"
			className={cn("flex min-w-0 flex-col gap-1.5", className)}
		>
			<Label>{label}</Label>
			<div className="flex items-end gap-2">
				<div className="hw-fit flex min-w-0 flex-1 flex-col">
					<Lcd
						value={reading.value}
						cells={cells}
						size={size}
						tint={tint}
						label={`${label}${reading.unit ? ` (${reading.unit})` : ""}`}
						className="min-w-0 justify-end"
					/>
					{hint ? <Strip layout="under">{hint}</Strip> : null}
				</div>
				<Label className={cn("w-6", hint ? "pb-6" : "pb-1")}>
					{reading.unit}
				</Label>
			</div>
		</div>
	);
}
