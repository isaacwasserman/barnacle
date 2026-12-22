import { cn } from "../lib/utils.js";

/** Joined keys in one recessed slot, where the selected key lights up. */
export function SegmentedTabs<T extends string>({
	value,
	options,
	onChange,
	className,
	label,
}: {
	value: T;
	/** `title` names an option whose `label` is only an icon. */
	options: { value: T; label: React.ReactNode; title?: string }[];
	onChange: (value: T) => void;
	className?: string;
	label?: string;
}) {
	return (
		<div
			data-slot="segmented-tabs"
			role="tablist"
			aria-label={label}
			className={cn("hw-segment", className)}
		>
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					role="tab"
					aria-selected={option.value === value}
					aria-label={option.title}
					title={option.title}
					onClick={() => onChange(option.value)}
					data-gl="key"
					data-gl-pressed={option.value === value ? "" : undefined}
					className={cn("hw-button hw-silk", option.title && "hw-icon-key")}
				>
					{option.label}
				</button>
			))}
		</div>
	);
}
