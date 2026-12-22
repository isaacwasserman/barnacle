import type { ObservationType } from "@barnacle/core/client";
import { cn } from "../lib/utils.js";

/** 24×24 stroke paths. */
const STROKE = {
	right: "m9 5 7 7-7 7",
	down: "m5 9 7 7 7-7",
	close: "m6 6 12 12M18 6 6 18",
	copy: "M9 9h10v11H9zM5 15V4h10",
	check: "m4.5 12.5 5 5L20 7",
	text: "M4 6h16M4 10h16M4 14h11M4 18h8",
	braces:
		"M8 4c-2 0-2.5 1-2.5 3v2c0 1.5-1 2.5-2.5 3 1.5.5 2.5 1.5 2.5 3v2c0 2 .5 3 2.5 3M16 4c2 0 2.5 1 2.5 3v2c0 1.5 1 2.5 2.5 3-1.5.5-2.5 1.5-2.5 3v2c0 2-.5 3-2.5 3",
} as const;

/** Solid 24×24 transport and sort marks. Text arrows like ◀ draw as emoji on iOS. */
const SOLID = {
	prev: "M17 5v14L6 12Z",
	next: "M7 5v14l11-7Z",
	first: "M19 5v14L9 12ZM5 5h2.5v14H5Z",
	last: "M5 5v14l10-7Zm11.5 0H19v14h-2.5Z",
	asc: "M12 6l7 11H5Z",
	desc: "M12 18 5 7h14Z",
	download: "M10 3h4v7h4l-6 6.5L6 10h4ZM4 18.5h16V21H4Z",
} as const;

export type IconName = keyof typeof STROKE | keyof typeof SOLID;

/**
 * An icon in the current text color. Stroke icons default to 12px, solid
 * transport marks to 10px. Without `label` the icon is decorative.
 */
export function Icon({
	name,
	size,
	className,
	label,
}: {
	name: IconName;
	size?: number;
	className?: string;
	label?: string;
}) {
	const solid = name in SOLID;
	const px = size ?? (solid ? 10 : 12);
	return (
		<svg
			data-slot="icon"
			width={px}
			height={px}
			viewBox="0 0 24 24"
			{...(solid
				? { fill: "currentColor" }
				: {
						fill: "none",
						stroke: "currentColor",
						strokeWidth: 2,
						strokeLinecap: "round" as const,
						strokeLinejoin: "round" as const,
					})}
			className={cn("inline-block shrink-0", className)}
			role={label ? "img" : undefined}
			aria-label={label}
			aria-hidden={label ? undefined : true}
		>
			<path
				d={
					solid
						? SOLID[name as keyof typeof SOLID]
						: STROKE[name as keyof typeof STROKE]
				}
			/>
		</svg>
	);
}

/** Smooth 24×24 stroke paths for each observation type. */
const TYPE_PATHS: Record<ObservationType, string> = {
	SPAN: "M4 12h16M4 7v10M20 7v10",
	GENERATION: "M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2Z",
	EVENT: "M12 3.5 20.5 12 12 20.5 3.5 12Z",
	AGENT: "M6 9h12v10H6zM12 5v4M9.5 13.5v1M14.5 13.5v1",
	TOOL: "M14.5 4.5a4.5 4.5 0 0 0-5 6L4 16l4 4 5.5-5.5a4.5 4.5 0 0 0 6-5l-2.7 2.7-3-1-1-3Z",
	CHAIN:
		"M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
	RETRIEVER:
		"M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3Zm0 0v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3",
	EVALUATOR: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-4 9.5 3 3 5-6",
	EMBEDDING: "M5 19 18 6m0 0h-6m6 0v6M5 5v14h14",
	GUARDRAIL: "M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6Z",
};

/** The icon of an observation type, in the current text color. */
export function TypeIcon({
	type,
	size,
	className,
	...props
}: {
	type: string;
	size: number;
	className?: string;
	"data-kind"?: string;
}) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={2.4}
			strokeLinecap="round"
			strokeLinejoin="round"
			className={cn("inline-block shrink-0", className)}
			aria-hidden="true"
			{...props}
		>
			<path d={TYPE_PATHS[type as ObservationType] ?? TYPE_PATHS.SPAN} />
		</svg>
	);
}
