import { useCallback, useEffect, useState } from "react";

export type Route = { path: string[]; params: URLSearchParams };

export function parseHash(hash: string): Route {
	const raw = hash.replace(/^#/, "");
	const [pathPart = "", query = ""] = raw.split("?");
	const path = pathPart
		.split("/")
		.filter(Boolean)
		.map((segment) => decodeURIComponent(segment));
	return { path, params: new URLSearchParams(query) };
}

export function buildHash(
	path: string[],
	params?: Record<string, string | null | undefined>,
): string {
	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(params ?? {})) {
		if (value !== null && value !== undefined && value !== "")
			search.set(key, value);
	}
	const query = search.toString();
	return `#/${path.map(encodeURIComponent).join("/")}${query ? `?${query}` : ""}`;
}

/** Reads and writes the route in `location.hash`. */
export function useHashRoute(defaultPath: string[]) {
	const [route, setRoute] = useState<Route>(() =>
		typeof window === "undefined"
			? { path: defaultPath, params: new URLSearchParams() }
			: parseHash(window.location.hash),
	);
	useEffect(() => {
		const onChange = () => setRoute(parseHash(window.location.hash));
		window.addEventListener("hashchange", onChange);
		return () => window.removeEventListener("hashchange", onChange);
	}, []);
	const navigate = useCallback(
		(
			path: string[],
			params?: Record<string, string | null | undefined>,
			replace = false,
		) => {
			const hash = buildHash(path, params);
			if (replace) {
				window.history.replaceState(window.history.state, "", hash);
				setRoute(parseHash(hash));
			} else {
				window.location.hash = hash;
			}
		},
		[],
	);
	return {
		route: route.path.length ? route : { ...route, path: defaultPath },
		navigate,
	};
}
