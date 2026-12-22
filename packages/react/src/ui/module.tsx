import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { cn } from "../lib/utils.js";
import { paintHandle } from "./gl/handle.js";
import { Label } from "./label.js";
import { Screw } from "./screw.js";

/** How far, in px, a handle may lean out past its ear: the page gutter. */
const HANDLE_REACH = 12;

/** A black rack ear with a chrome handle; without WebGL, two screws. */
function Ear({ side }: { side: "left" | "right" }) {
	const ear = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const [lit, setLit] = useState(true);
	useEffect(() => {
		const target = canvas.current;
		const rack = ear.current?.parentElement;
		if (!ear.current || !target || !rack) return;
		let frame = 0;
		const paint = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => {
				if (
					ear.current &&
					!paintHandle(target, ear.current, rack, HANDLE_REACH)
				)
					setLit(false);
			});
		};
		paint();
		const observer = new ResizeObserver(paint);
		observer.observe(rack);
		return () => {
			observer.disconnect();
			cancelAnimationFrame(frame);
		};
	}, []);
	return (
		<div
			ref={ear}
			className="hw-ear relative hidden w-7.5 flex-none flex-col items-center justify-between py-3 sm:flex"
		>
			{lit ? (
				<canvas ref={canvas} className="hw-ear-handle" data-side={side} />
			) : (
				<>
					<Screw turn={35} />
					<Screw turn={-10} />
				</>
			)}
		</div>
	);
}

/**
 * A rack module: a faceplate with a silkscreen title. With `ears`, black rack
 * ears with chrome handles hold it at each side; without them, and on narrow
 * screens, screws sit in its corners.
 */
export function Module({
	title,
	meta,
	ears,
	inset,
	children,
	className,
	bodyClassName,
}: {
	title?: ReactNode;
	/** Right side of the title row, e.g. status LEDs. */
	meta?: ReactNode;
	ears?: boolean;
	/** Without ears, line the faceplate up with the eared modules around it. */
	inset?: boolean;
	children: ReactNode;
	className?: string;
	bodyClassName?: string;
}) {
	return (
		<section
			data-slot="module"
			className={cn("flex min-w-0", inset && !ears && "sm:mx-7.5", className)}
		>
			{ears ? <Ear side="left" /> : null}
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
						{title ? (
							<Label tone="bright" asChild>
								<h2>{title}</h2>
							</Label>
						) : null}
						<div className="ml-auto flex items-center gap-3">{meta}</div>
					</header>
				) : null}
				<div className={cn("relative min-w-0 px-5 pt-2 pb-3.5", bodyClassName)}>
					{children}
				</div>
			</div>
			{ears ? <Ear side="right" /> : null}
		</section>
	);
}

/**
 * One rack row of several units side by side: one pair of ears holds them
 * all, so the row lines up with full-width modules. Its units have no ears.
 */
export function RackRow({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<section data-slot="rack-row" className="flex min-w-0">
			<Ear side="left" />
			<div className={cn("flex min-w-0 flex-1 gap-2", className)}>
				{children}
			</div>
			<Ear side="right" />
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
			data-slot="legend"
			aria-labelledby={id}
			className={cn("flex min-w-0 flex-col gap-2", className)}
		>
			<div className="mb-1 flex items-center gap-2">
				<Label id={id}>{label}</Label>
				<span className="hw-seam min-w-4 flex-1" />
			</div>
			{children}
		</fieldset>
	);
}
