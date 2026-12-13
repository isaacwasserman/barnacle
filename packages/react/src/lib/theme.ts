import { useCallback, useState, useSyncExternalStore } from "react";

export type PortalTheme = "light" | "dark";

const STORAGE_KEY = "barnacle-theme";
const LIGHT_QUERY = "(prefers-color-scheme: light)";

function readStored(): PortalTheme | null {
	try {
		const value = localStorage.getItem(STORAGE_KEY);
		return value === "light" || value === "dark" ? value : null;
	} catch {
		return null;
	}
}

function subscribeSystem(onChange: () => void) {
	const query = window.matchMedia?.(LIGHT_QUERY);
	query?.addEventListener("change", onChange);
	return () => query?.removeEventListener("change", onChange);
}

function systemTheme(): PortalTheme {
	return window.matchMedia?.(LIGHT_QUERY).matches ? "light" : "dark";
}

/**
 * The portal's color theme. A `forced` theme from the host wins. Otherwise the
 * user's saved choice wins, and without one the portal follows the system.
 */
export function usePortalTheme(forced?: PortalTheme) {
	const system = useSyncExternalStore(
		subscribeSystem,
		systemTheme,
		() => "dark" as const,
	);
	const [stored, setStored] = useState<PortalTheme | null>(() =>
		typeof window === "undefined" ? null : readStored(),
	);
	const setTheme = useCallback((next: PortalTheme) => {
		setStored(next);
		try {
			localStorage.setItem(STORAGE_KEY, next);
		} catch {
			// Storage can be blocked, e.g. in a sandboxed iframe. The choice then lasts for this visit only.
		}
	}, []);
	return { theme: forced ?? stored ?? system, setTheme };
}
