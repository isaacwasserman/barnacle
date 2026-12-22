import { Button } from "./button.js";

/** A small latching key with a caret, which folds or unfolds a track. */
export function FoldKey({
	open,
	label,
	onClick,
}: {
	open: boolean;
	label: string;
	onClick: () => void;
}) {
	return (
		<Button
			data-slot="fold-key"
			variant="fold"
			aria-label={label}
			aria-expanded={open}
			active={open}
			onClick={onClick}
		>
			<svg
				viewBox="0 0 8 8"
				width={8}
				height={8}
				className="hw-caret"
				aria-hidden="true"
			>
				<path d="M2 1L6 4L2 7Z" fill="currentColor" />
			</svg>
		</Button>
	);
}
