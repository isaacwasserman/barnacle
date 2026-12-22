import { useId } from "react";
import { cn } from "../lib/utils.js";
import { Button } from "./button.js";
import { Icon } from "./icon.js";
import { Label } from "./label.js";
import { Lcd } from "./lcd.js";

/**
 * A preset browser: the value shows on a dot-matrix LCD, with keys to step
 * through the options. A native select lies over the LCD, so a click or the
 * keyboard opens the full list.
 */
export function PresetBrowser({
	label,
	value,
	options,
	onChange,
	width = 150,
	className,
}: {
	label: string;
	value: string;
	options: { value: string; label: string }[];
	onChange: (value: string) => void;
	/** Minimum LCD width in px. The LCD grows with `className`'s width. */
	width?: number;
	className?: string;
}) {
	const id = useId();
	const index = Math.max(
		0,
		options.findIndex((o) => o.value === value),
	);
	const step = (by: number) => {
		const next = options[(index + by + options.length) % options.length];
		if (next) onChange(next.value);
	};
	return (
		<div
			data-slot="preset-browser"
			className={cn("inline-flex flex-col gap-1.5", className)}
		>
			<Label asChild>
				<label htmlFor={id}>{label}</label>
			</Label>
			<div className="flex items-center gap-1.5">
				<Button
					aria-label={`Previous ${label.toLowerCase()}`}
					className="w-7 px-0"
					onClick={() => step(-1)}
				>
					<Icon name="prev" />
				</Button>
				<div className="relative flex flex-1" style={{ minWidth: width }}>
					<Lcd
						kind="dot"
						value={(options[index]?.label ?? "").toUpperCase()}
						size={14}
						tint="green"
						className="flex-1 justify-center overflow-hidden"
					/>
					<select
						id={id}
						value={value}
						onChange={(e) => onChange(e.target.value)}
						className="hw-select-overlay"
					>
						{options.map((o) => (
							<option key={o.value} value={o.value}>
								{o.label}
							</option>
						))}
					</select>
				</div>
				<Button
					aria-label={`Next ${label.toLowerCase()}`}
					className="w-7 px-0"
					onClick={() => step(1)}
				>
					<Icon name="next" />
				</Button>
			</div>
		</div>
	);
}
