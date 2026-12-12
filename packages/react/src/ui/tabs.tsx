import { cn } from "../lib/utils.js";

export function SegmentedTabs<T extends string>({
	value,
	options,
	onChange,
	className,
	size = "default",
}: {
	value: T;
	options: { value: T; label: React.ReactNode }[];
	onChange: (value: T) => void;
	className?: string;
	size?: "default" | "sm";
}) {
	return (
		<div
			role="tablist"
			className={cn(
				"inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5",
				className,
			)}
		>
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					role="tab"
					aria-selected={option.value === value}
					onClick={() => onChange(option.value)}
					className={cn(
						"inline-flex items-center gap-1.5 rounded-md font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground [&_svg]:size-3.5",
						size === "sm" ? "h-6 px-2 text-xs" : "h-7 px-3 text-sm",
						option.value === value && "bg-background text-foreground shadow-xs",
					)}
				>
					{option.label}
				</button>
			))}
		</div>
	);
}
