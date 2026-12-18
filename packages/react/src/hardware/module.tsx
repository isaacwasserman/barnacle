import { type ReactNode, useId } from "react";
import { cn } from "../lib/utils.js";
import { Screw } from "./screw.js";

function Ear() {
	return (
		<div className="hw-ear flex w-6 flex-none flex-col items-center justify-between py-3 max-sm:hidden">
			<Screw turn={35} />
			<Screw turn={-10} />
		</div>
	);
}

/**
 * A rack module: a faceplate with a silkscreen title. With `ears`, steel rack
 * ears hold it at each side; without them, and on narrow screens, screws sit
 * in its corners.
 */
export function Module({
	title,
	meta,
	ears,
	children,
	className,
	bodyClassName,
}: {
	title?: ReactNode;
	/** Right side of the title row, e.g. status LEDs. */
	meta?: ReactNode;
	ears?: boolean;
	children: ReactNode;
	className?: string;
	bodyClassName?: string;
}) {
	return (
		<section className={cn("flex min-w-0", className)}>
			{ears ? <Ear /> : null}
			<div className="hw-face flex min-w-0 flex-1 flex-col">
				<span className={cn("contents", ears && "sm:hidden")}>
					<Screw className="absolute top-1.5 left-1.5" size={10} turn={15} />
					<Screw className="absolute top-1.5 right-1.5" size={10} turn={70} />
					<Screw
						className="absolute bottom-1.5 left-1.5"
						size={10}
						turn={-30}
					/>
					<Screw
						className="absolute right-1.5 bottom-1.5"
						size={10}
						turn={45}
					/>
				</span>
				{title || meta ? (
					<header className="flex items-center gap-3 px-5 pt-2.5">
						{title ? <h2 className="hw-silk">{title}</h2> : null}
						<div className="ml-auto flex items-center gap-3">{meta}</div>
					</header>
				) : null}
				<div className={cn("relative min-w-0 px-5 pt-2 pb-3.5", bodyClassName)}>
					{children}
				</div>
			</div>
			{ears ? <Ear /> : null}
		</section>
	);
}

/** Labels a group of controls with a silkscreen caption and a printed rule. */
export function Legend({
	label,
	children,
	className,
}: {
	label: string;
	children: ReactNode;
	className?: string;
}) {
	const id = useId();
	return (
		<fieldset
			aria-labelledby={id}
			className={cn("flex min-w-0 flex-col gap-2", className)}
		>
			<div className="mb-1 flex items-center gap-2">
				<span id={id} className="hw-silk hw-silk-dim">
					{label}
				</span>
				<span className="hw-seam min-w-4 flex-1" />
			</div>
			{children}
		</fieldset>
	);
}
