import { createContext, useContext, useMemo } from "react";
import {
	type PortalClient,
	createPortalClient,
	queryMetrics,
	statusOf,
	useAsync,
} from "./api.js";
import { type Route, buildHash, useHashRoute } from "./router.js";
import { rangeStart } from "./time-range.js";

export type PortalProps = {
	/** Where the host mounts the Barnacle handler, e.g. `/api/observability`. */
	baseUrl: string;
	/** Extra fetch options. `credentials` defaults to `"include"`. */
	requestInit?: Pick<RequestInit, "credentials" | "headers">;
};

type Scope = { range: string; env: string; from?: string };

export type Nav = {
	route: Route;
	scope: Scope;
	/** Goes to a view. It keeps the time range and environment. */
	go: (
		path: string[],
		params?: Record<string, string | null | undefined>,
		replace?: boolean,
	) => void;
	/** The hash link to a view, with the time range and environment. */
	href: (
		path: string[],
		params?: Record<string, string | null | undefined>,
	) => string;
	/** Changes the time range or environment and stays on the current view. */
	setScope: (next: { range?: string; env?: string }) => void;
};

export const NavContext = createContext<Nav | null>(null);

export function useNav(): Nav {
	const nav = useContext(NavContext);
	if (!nav) throw new Error("useNav must be used inside a Barnacle portal");
	return nav;
}

/** Builds a Lucene `field:"value"` term with quotes escaped. */
export function fieldQuery(field: string, value: string): string {
	return `${field}:"${value.replace(/(["\\])/g, "\\$1")}"`;
}

export const SECTIONS = [
	{ id: "overview", label: "Overview" },
	{ id: "timeline", label: "Timeline" },
	{ id: "traces", label: "Traces" },
	{ id: "sessions", label: "Sessions" },
	{ id: "users", label: "Users" },
	{ id: "scores", label: "Scores" },
] as const;

/**
 * The state every portal skin shares: the API client, the hash route with its
 * time range and environment, the list of environments, and the MCP endpoint.
 */
export function usePortalState({ baseUrl, requestInit }: PortalProps) {
	const credentials = requestInit?.credentials;
	const headersKey = JSON.stringify(requestInit?.headers ?? {});
	const client: PortalClient = useMemo(
		() =>
			createPortalClient(baseUrl, {
				credentials,
				headers: JSON.parse(headersKey),
			}),
		[baseUrl, credentials, headersKey],
	);
	const { route, navigate } = useHashRoute(["overview"]);
	const environments = useAsync(
		() =>
			queryMetrics(client, {
				view: "traces",
				dimensions: [{ field: "environment" }],
				metrics: [{ measure: "count", aggregation: "count" }],
				fromTimestamp: new Date(0).toISOString(),
				toTimestamp: new Date().toISOString(),
			}).then((rows) => rows.map((row) => String(row.environment)).sort()),
		baseUrl,
	);
	const mcpUrl = useAsync(
		() =>
			fetch(
				`${baseUrl.replace(/\/$/, "")}/.well-known/oauth-protected-resource/mcp`,
			).then(async (res) =>
				res.ok
					? ((await res.json()) as { resource: string }).resource
					: undefined,
			),
		baseUrl,
	).data;

	const range = route.params.get("range") ?? "7d";
	const env = route.params.get("env") ?? "";
	const scope = useMemo<Scope>(
		() => ({ range, env, from: rangeStart(range) }),
		[range, env],
	);

	const nav = useMemo<Nav>(() => {
		const scoped = (params?: Record<string, string | null | undefined>) => ({
			range: scope.range === "7d" ? null : scope.range,
			env: scope.env || null,
			...params,
		});
		return {
			route,
			scope,
			go: (path, params, replace) => navigate(path, scoped(params), replace),
			href: (path, params) => buildHash(path, scoped(params)),
			setScope: (next) =>
				navigate(route.path, {
					...Object.fromEntries(route.params),
					range:
						(next.range ?? scope.range) === "7d"
							? null
							: (next.range ?? scope.range),
					env: (next.env ?? scope.env) || null,
					offset: null,
				}),
		};
	}, [route, scope, navigate]);

	return {
		client,
		nav,
		environments,
		mcpUrl,
		status: statusOf(environments.error),
		section: route.path[0] ?? "overview",
		signInUrl: `${baseUrl.replace(/\/$/, "")}/signin`,
	};
}
