import { createContext, useContext, useMemo } from "react";
import { EnvironmentSelect, rangeStart } from "./components/controls.js";
import { Glyph, Logo } from "./components/glyph.js";
import { Menu } from "./components/menu.js";
import {
	ClientContext,
	createPortalClient,
	errorMessage,
	queryMetrics,
	statusOf,
	useAsync,
} from "./lib/api.js";
import { type Route, useHashRoute } from "./lib/router.js";
import { type PortalTheme, usePortalTheme } from "./lib/theme.js";
import { cn } from "./lib/utils.js";
import { Button } from "./ui/button.js";
import { ErrorState } from "./ui/feedback.js";
import { ConnectView } from "./views/connect.js";
import { OverviewView } from "./views/overview.js";
import { SessionDetailView } from "./views/session-detail.js";
import { SessionsView } from "./views/sessions.js";
import { TraceDetailView } from "./views/trace-detail.js";
import { TracesView } from "./views/traces.js";
import { UsersView } from "./views/users.js";

export type ObservabilityPortalProps = {
	/** Where the host mounts the Barnacle handler, e.g. `/api/observability`. */
	baseUrl: string;
	/** Extra fetch options. `credentials` defaults to `"include"`. */
	requestInit?: Pick<RequestInit, "credentials" | "headers">;
	/** Heading at the top of the portal. Pass `null` to hide it. */
	title?: string | null;
	/**
	 * Forces the color theme and hides the theme switch. Without it, the portal
	 * follows the system setting and shows a switch that saves the user's choice.
	 */
	theme?: PortalTheme;
	className?: string;
};

type Scope = { range: string; env: string; from?: string };

type Nav = {
	route: Route;
	scope: Scope;
	/** Goes to a view. It keeps the time range and environment. */
	go: (
		path: string[],
		params?: Record<string, string | null | undefined>,
		replace?: boolean,
	) => void;
	/** Changes the time range or environment and stays on the current view. */
	setScope: (next: { range?: string; env?: string }) => void;
};

const NavContext = createContext<Nav | null>(null);

export function useNav(): Nav {
	const nav = useContext(NavContext);
	if (!nav) throw new Error("useNav must be used inside <ObservabilityPortal>");
	return nav;
}

/** Builds a Lucene `field:"value"` term with quotes escaped. */
export function fieldQuery(field: string, value: string): string {
	return `${field}:"${value.replace(/(["\\])/g, "\\$1")}"`;
}

const SECTIONS = [
	{ id: "overview", label: "Overview" },
	{ id: "traces", label: "Traces" },
	{ id: "sessions", label: "Sessions" },
	{ id: "users", label: "Users" },
] as const;

function View({ mcpUrl }: { mcpUrl: string | undefined }) {
	const { route } = useNav();
	const [section, id] = route.path;
	if (section === "connect" && mcpUrl) return <ConnectView url={mcpUrl} />;
	if (section === "traces" && id) return <TraceDetailView id={id} />;
	if (section === "traces") return <TracesView />;
	if (section === "sessions" && id) return <SessionDetailView id={id} />;
	if (section === "sessions") return <SessionsView />;
	if (section === "users") return <UsersView />;
	return <OverviewView />;
}

/**
 * The observability portal: overview, traces, sessions, and users in one page.
 * It keeps its route in `location.hash`, so mount it on any host route.
 */
export function ObservabilityPortal({
	baseUrl,
	requestInit,
	title = "Barnacle",
	theme: forcedTheme,
	className,
}: ObservabilityPortalProps) {
	const { theme, setTheme } = usePortalTheme(forcedTheme);
	const credentials = requestInit?.credentials;
	const headersKey = JSON.stringify(requestInit?.headers ?? {});
	const client = useMemo(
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

	const nav = useMemo<Nav>(
		() => ({
			route,
			scope,
			go: (path, params, replace) =>
				navigate(
					path,
					{
						range: scope.range === "7d" ? null : scope.range,
						env: scope.env || null,
						...params,
					},
					replace,
				),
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
		}),
		[route, scope, navigate],
	);

	const status = statusOf(environments.error);
	const section = route.path[0] ?? "overview";

	return (
		<ClientContext.Provider value={client}>
			<NavContext.Provider value={nav}>
				<div
					data-theme={theme}
					className={cn(
						"barnacle flex flex-col gap-6 px-4 pt-5 pb-8 sm:px-6",
						className,
					)}
				>
					<header className="-mx-4 flex flex-wrap items-center gap-x-4 gap-y-3 border-b-2 border-line px-4 py-3 sm:-mx-6 sm:gap-x-6 sm:px-6">
						{title !== null ? (
							<h1 className="flex items-center gap-2 font-pixel text-base leading-none">
								<Logo />
								{title}
							</h1>
						) : null}
						<nav
							className="order-last flex w-full items-center gap-1.5 sm:gap-2 lg:order-none lg:w-auto"
							aria-label="Observability sections"
						>
							{SECTIONS.map(({ id, label }) => (
								<button
									key={id}
									type="button"
									aria-current={section === id ? "page" : undefined}
									onClick={() => nav.go([id])}
									className={cn(
										"frame inline-flex h-7 min-w-0 flex-1 items-center justify-center gap-1.5 px-1 font-pixel text-[10px] transition-colors sm:px-2 sm:text-[11px] lg:flex-none",
										section === id
											? "frame-ink bg-ink text-ground"
											: "bg-raise text-ink-soft hover:text-ink",
									)}
								>
									{label}
								</button>
							))}
						</nav>
						<div className="ml-auto flex items-center gap-2 sm:gap-3">
							<EnvironmentSelect
								value={env}
								environments={environments.data ?? []}
								onChange={(next) => nav.setScope({ env: next })}
							/>
							{forcedTheme ? null : (
								<Button
									size="icon"
									aria-label={
										theme === "dark"
											? "Switch to light theme"
											: "Switch to dark theme"
									}
									title={theme === "dark" ? "Light theme" : "Dark theme"}
									onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
								>
									<Glyph name={theme === "dark" ? "sun" : "moon"} />
								</Button>
							)}
							{mcpUrl ? (
								<Menu
									label="More"
									items={[
										{
											label: "Connect MCP",
											onSelect: () => nav.go(["connect"]),
										},
									]}
								/>
							) : null}
						</div>
					</header>
					{status === 401 || status === 403 ? (
						<div className="flex flex-col items-center gap-2 py-16 text-center">
							<Glyph name="lock" size={4} className="text-dim" />
							<div className="font-pixel text-base">
								{status === 401
									? "Sign in to view traces"
									: "You do not have access"}
							</div>
							<div className="text-sm text-dim">
								{errorMessage(environments.error)}
							</div>
							{status === 401 ? (
								<a
									className="text-sm text-volume hover:underline"
									href={`${baseUrl.replace(/\/$/, "")}/signin?returnTo=${encodeURIComponent(window.location.href)}`}
								>
									Sign in
								</a>
							) : null}
						</div>
					) : environments.error ? (
						<ErrorState
							message={errorMessage(environments.error)}
							onRetry={environments.reload}
						/>
					) : (
						<View mcpUrl={mcpUrl} />
					)}
				</div>
			</NavContext.Provider>
		</ClientContext.Provider>
	);
}
