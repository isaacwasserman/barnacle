import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button.js";
import { Glyph } from "./glyph.js";

/** A kebab button that opens a list of actions. */
export function Menu({
	label,
	items,
}: {
	label: string;
	items: { label: string; onSelect: () => void }[];
}) {
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) return;
		const close = (event: Event) => {
			if (
				event instanceof KeyboardEvent
					? event.key === "Escape"
					: !root.current?.contains(event.target as Node)
			)
				setOpen(false);
		};
		document.addEventListener("pointerdown", close);
		document.addEventListener("keydown", close);
		return () => {
			document.removeEventListener("pointerdown", close);
			document.removeEventListener("keydown", close);
		};
	}, [open]);
	return (
		<div ref={root} className="relative">
			<Button
				size="icon"
				aria-label={label}
				title={label}
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={() => setOpen(!open)}
			>
				<Glyph name="kebab" />
			</Button>
			{open ? (
				<div
					role="menu"
					className="frame absolute top-full right-0 z-10 mt-2 flex min-w-40 flex-col bg-raise py-1"
				>
					{items.map((item) => (
						<button
							key={item.label}
							type="button"
							role="menuitem"
							className="px-3 py-1.5 text-left text-sm whitespace-nowrap hover:bg-off"
							onClick={() => {
								setOpen(false);
								item.onSelect();
							}}
						>
							{item.label}
						</button>
					))}
				</div>
			) : null}
		</div>
	);
}
