import { cn } from "../lib/utils.js";

export function SegmentedTabs<T extends string>({
	value,
	options,
	onChange,
	className,
	size = "default",
	label,
}: {
	value: T;
	options: { value: T; label: React.ReactNode }[];
	onChange: (value: T) => void;
	className?: string;
	size?: "default" | "sm";
	label?: string;
}) {
	return (
		<div
			role="tablist"
			aria-label={label}
			className={cn("inline-flex items-center gap-2", className)}
		>
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					role="tab"
					aria-selected={option.value === value}
					onClick={() => onChange(option.value)}
					className={cn(
						"frame inline-flex items-center gap-1.5 whitespace-nowrap transition-colors",
						size === "sm" ? "h-6 px-2 text-xs" : "h-8 px-3 text-sm",
						option.value === value
							? "frame-ink bg-ink text-ground"
							: "bg-raise text-ink-soft hover:text-ink",
					)}
				>
					{option.label}
				</button>
			))}
		</div>
	);
}
