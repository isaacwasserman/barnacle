import type { Level, ObservationType } from "@barnacle/core/client";
import { cn } from "../lib/utils.js";
import { Badge } from "../ui/badge.js";
import { Glyph } from "./glyph.js";

/** "GENERATION" → "Generation". */
export function typeLabel(type: ObservationType): string {
	return type.charAt(0) + type.slice(1).toLowerCase();
}

/** The color class of a level, or null for levels that need no mark. */
export function levelTone(level: Level): string | null {
	if (level === "ERROR") return "text-error";
	if (level === "WARNING") return "text-warning";
	return null;
}

/**
 * A glyph and a word for an error or a warning. Other levels show nothing,
 * unless `showAll` is set.
 */
export function LevelMark({
	level,
	showAll = false,
	className,
}: { level: Level; showAll?: boolean; className?: string }) {
	if (level === "ERROR" || level === "WARNING")
		return (
			<span
				className={cn(
					"inline-flex items-center gap-1.5 font-medium whitespace-nowrap",
					levelTone(level),
					className,
				)}
			>
				<Glyph name={level === "ERROR" ? "error" : "warning"} />
				{level === "ERROR" ? "Error" : "Warning"}
			</span>
		);
	if (!showAll) return null;
	return (
		<span className={cn("text-ink-soft", className)}>
			{level === "DEBUG" ? "Debug" : "Default"}
		</span>
	);
}

export function Tags({
	tags,
	onSelect,
	className,
}: {
	tags: string[];
	onSelect?: (tag: string) => void;
	className?: string;
}) {
	if (!tags.length) return null;
	return (
		<span className={cn("inline-flex flex-wrap gap-1", className)}>
			{tags.map((tag) =>
				onSelect ? (
					<button
						key={tag}
						type="button"
						onClick={(e) => {
							e.stopPropagation();
							onSelect(tag);
						}}
					>
						<Badge className="hover:border-line-strong hover:text-ink">
							{tag}
						</Badge>
					</button>
				) : (
					<Badge key={tag}>{tag}</Badge>
				),
			)}
		</span>
	);
}
