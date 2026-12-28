import type { ReactNode } from "react";
import { formatNumber } from "../lib/format.js";
import { Label } from "./label.js";
import { Lcd } from "./lcd.js";

/**
 * A count on a small LCD with a printed caption, for a module's title row.
 * With `action`, the caption comes first and the action key joins the LCD.
 * `stacked` prints the caption above a larger LCD, for a filter row.
 */
export function Counter({
	value,
	caption,
	action,
	stacked,
}: {
	value: number;
	caption: string;
	/** A flush key, such as `<Button variant="flush">`. */
	action?: ReactNode;
	stacked?: boolean;
}) {
	const text = formatNumber(value);
	const lcd = (
		<Lcd
			value={text}
			kind="dot"
			cells={Math.max(3, text.length)}
			size={stacked ? 15 : 12}
			tint="blue"
			label={caption}
			className={stacked ? "px-2.5 py-0.5" : "px-2 py-0.5"}
		/>
	);
	const silk = <Label>{caption}</Label>;
	const display = action ? (
		<span className="hw-counter-group" data-size={stacked ? "lg" : undefined}>
			{lcd}
			{action}
		</span>
	) : (
		lcd
	);
	if (stacked)
		return (
			<span data-slot="counter" className="flex flex-col items-start gap-1.5">
				{silk}
				{display}
			</span>
		);
	return (
		<span data-slot="counter" className="flex items-center gap-2">
			{action ? silk : display}
			{action ? display : silk}
		</span>
	);
}
