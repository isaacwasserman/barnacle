import {
	Activity,
	LayoutDashboard,
	ListTree,
	Lock,
	MessagesSquare,
	Users,
} from "lucide-react";
import { createContext, useContext, useMemo } from "react";
import { ScopeControls, rangeStart } from "./components/controls.js";
import {
	ClientContext,
	createPortalClient,
	errorMessage,
	queryMetrics,
	statusOf,
	useAsync,
} from "./lib/api.js";
import { type Route, useHashRoute } from "./lib/router.js";
import { cn } from "./lib/utils.js";
import { ErrorState } from "./ui/feedback.js";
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
	{ id: "overview", label: "Overview", icon: LayoutDashboard },
	{ id: "traces", label: "Traces", icon: ListTree },
	{ id: "sessions", label: "Sessions", icon: MessagesSquare },
	{ id: "users", label: "Users", icon: Users },
] as const;

function View() {
	const { route } = useNav();
	const [section, id] = route.path;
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
	title = "Observability",
	className,
}: ObservabilityPortalProps) {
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
		}),
		[route, scope, navigate],
	);

	const status = statusOf(environments.error);
	const section = route.path[0] ?? "overview";

	return (
		<ClientContext.Provider value={client}>
			<NavContext.Provider value={nav}>
				<div
					className={cn(
						"barnacle flex flex-col gap-4 bg-background text-foreground",
						className,
					)}
				>
					<header className="flex flex-wrap items-center justify-between gap-3">
						<div className="flex flex-wrap items-center gap-3">
							{title !== null ? (
								<h1 className="flex items-center gap-2 text-lg font-semibold">
									<Activity
										className="size-5 text-muted-foreground"
										aria-hidden
									/>
									{title}
								</h1>
							) : null}
							<nav
								className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5"
								aria-label="Observability sections"
							>
								{SECTIONS.map(({ id, label, icon: Icon }) => (
									<button
										key={id}
										type="button"
										aria-current={section === id ? "page" : undefined}
										onClick={() => nav.go([id])}
										className={cn(
											"inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
											section === id &&
												"bg-background text-foreground shadow-xs",
										)}
									>
										<Icon className="size-3.5" aria-hidden />
										{label}
									</button>
								))}
							</nav>
						</div>
						<ScopeControls
							range={range}
							environment={env}
							environments={environments.data ?? []}
							onChange={(next) =>
								navigate(route.path, {
									...Object.fromEntries(route.params),
									range:
										(next.range ?? range) === "7d"
											? null
											: (next.range ?? range),
									env: (next.env ?? env) || null,
									offset: null,
								})
							}
						/>
					</header>
					{status === 401 || status === 403 ? (
						<div className="flex flex-col items-center gap-2 rounded-lg border border-border px-4 py-12 text-center">
							<Lock className="size-8 text-muted-foreground" />
							<div className="font-medium">
								{status === 401
									? "Sign in to view traces"
									: "You do not have access"}
							</div>
							<div className="text-sm text-muted-foreground">
								{errorMessage(environments.error)}
							</div>
						</div>
					) : environments.error ? (
						<ErrorState
							message={errorMessage(environments.error)}
							onRetry={environments.reload}
						/>
					) : (
						<View />
					)}
				</div>
			</NavContext.Provider>
		</ClientContext.Provider>
	);
}
