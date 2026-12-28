import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** The type scale from theme.css. Without it, twMerge reads `text-meta` as a color and drops it next to `text-dim`. */
export const TEXT_SIZES = ["title", "body", "data", "meta", "tick"] as const;

const twMerge = extendTailwindMerge({
	extend: { classGroups: { "font-size": [{ text: [...TEXT_SIZES] }] } },
});

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}
