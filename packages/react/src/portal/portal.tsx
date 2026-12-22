import { ClientContext, errorMessage } from "../lib/api.js";
import {
	NavContext,
	type PortalProps,
	SECTIONS,
	useNav,
	usePortalState,
} from "../lib/portal-state.js";
import { type PortalTheme, usePortalTheme } from "../lib/theme.js";
import { cn } from "../lib/utils.js";
import { Button } from "../ui/button.js";
import { Module, RackRow } from "../ui/module.js";
import { PresetBrowser } from "../ui/preset-browser.js";
import { HardwareRoot } from "../ui/root.js";
import { SignalState } from "../ui/signal-state.js";
import { Toggle } from "../ui/switch.js";
import { BrandScreen } from "./brand-screen.js";
import { HwConnectView } from "./views/connect.js";
import { HwLiveView } from "./views/live.js";
import { HwOverviewView } from "./views/overview.js";
import { HwScoresView } from "./views/scores.js";
import { HwSessionDetailView } from "./views/session-detail.js";
import { HwSessionsView } from "./views/sessions.js";
import { HwTraceDetailView } from "./views/trace-detail.js";
import { HwTracesView } from "./views/traces.js";
import { HwUsersView } from "./views/users.js";

export type ObservabilityPortalProps = PortalProps & {
	/** Name on the faceplate. Pass `null` to hide it. */
	title?: string | null;
	/**
	 * Forces the color theme and hides the theme switch. Without it, the portal
	 * follows the system setting and shows a switch that saves the user's choice.
	 */
	theme?: PortalTheme;
	className?: string;
};

/** Sections whose data follows the environment. */
const SCOPED = new Set([
	"overview",
	"traces",
	"sessions",
	"users",
	"scores",
	"timeline",
]);

function View({
	mcpUrl,
	connection,
}: {
	mcpUrl: string | undefined;
	connection: PortalProps;
}) {
	const { route } = useNav();
	const [section, id] = route.path;
	if (section === "timeline") return <HwLiveView connection={connection} />;
	if (section === "connect" && mcpUrl) return <HwConnectView url={mcpUrl} />;
	if (section === "traces" && id) return <HwTraceDetailView id={id} />;
	if (section === "traces") return <HwTracesView connection={connection} />;
	if (section === "sessions" && id) return <HwSessionDetailView id={id} />;
	if (section === "sessions") return <HwSessionsView />;
	if (section === "users") return <HwUsersView />;
	if (section === "scores") return <HwScoresView />;
	return <HwOverviewView />;
}

/**
 * The observability portal: overview, traces, sessions, users, and scores, drawn as a
 * rack of studio hardware. It keeps its route in `location.hash`, so mount it
 * on any host route.
 */
export function ObservabilityPortal({
	baseUrl,
	requestInit,
	title = "Barnacle",
	theme: forcedTheme,
	className,
}: ObservabilityPortalProps) {
	const { theme, setTheme } = usePortalTheme(forcedTheme);
	const { client, nav, environments, mcpUrl, status, section, signInUrl } =
		usePortalState({ baseUrl, requestInit });
	// A choice of one environment is no choice; a selected one stays so it can be cleared.
	const envFilter = (environments.data?.length ?? 0) > 1 || !!nav.scope.env;
	const filters =
		SCOPED.has(section) && nav.route.path.length <= 1 && envFilter;
	const envOptions = [
		{ value: "", label: "All" },
		...(environments.data ?? []).map((env) => ({ value: env, label: env })),
	];

	return (
		<ClientContext.Provider value={client}>
			<NavContext.Provider value={nav}>
				<HardwareRoot theme={theme} className={className}>
					<div className="flex flex-col gap-2 sm:p-2 md:p-3">
						<RackRow className="flex-col lg:flex-row">
							<Module className={filters ? "lg:flex-none" : "lg:flex-1"}>
								{/* Below lg the brand screen fills its row. From lg the filters share the row, so until xl the keys sit under the brand screen to keep the header narrow. */}
								<header
									className={cn(
										"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-3",
										filters ? "xl:flex" : "lg:flex",
									)}
								>
									{title !== null ? (
										<BrandScreen
											title={title}
											active={section === "overview"}
											onClick={() => nav.go(["overview"])}
										/>
									) : null}
									<nav
										className={cn(
											"flex flex-wrap gap-2 max-lg:col-span-2",
											title !== null && "row-start-2",
										)}
										aria-label="Observability sections"
									>
										{SECTIONS.filter(
											// The brand screen is the way home when it shows.
											({ id }) => title === null || id !== "overview",
										).map(({ id, label }) => (
											<Button
												key={id}
												led
												active={section === id}
												aria-current={section === id ? "page" : undefined}
												onClick={() => nav.go([id])}
											>
												{label}
											</Button>
										))}
										{mcpUrl ? (
											<Button
												led
												active={section === "connect"}
												aria-current={
													section === "connect" ? "page" : undefined
												}
												onClick={() => nav.go(["connect"])}
											>
												MCP
											</Button>
										) : null}
									</nav>
									{forcedTheme ? null : (
										<div className="col-start-2 row-start-1 ml-auto justify-self-end lg:row-span-2">
											<Toggle
												label="Theme"
												on="Light"
												off="Dark"
												checked={theme === "light"}
												onChange={(light) => setTheme(light ? "light" : "dark")}
											/>
										</div>
									)}
								</header>
							</Module>
							{filters ? (
								<Module
									title="Filters"
									className="min-w-0 lg:flex-1"
									bodyClassName="flex flex-1 items-center"
								>
									<PresetBrowser
										className="flex-1"
										label="Environment"
										value={nav.scope.env}
										options={envOptions}
										onChange={(env) => nav.setScope({ env })}
									/>
								</Module>
							) : null}
						</RackRow>
						{status === 401 || status === 403 ? (
							<Module inset>
								<SignalState
									state="error"
									title={status === 401 ? "Sign in" : "No access"}
								>
									{errorMessage(environments.error)}{" "}
									{status === 401 ? (
										<a
											className="hw-glow-text"
											href={`${signInUrl}?returnTo=${encodeURIComponent(window.location.href)}`}
										>
											Sign in
										</a>
									) : null}
								</SignalState>
							</Module>
						) : environments.error ? (
							<Module inset>
								<SignalState
									state="error"
									title="No signal"
									onRetry={environments.reload}
								>
									{errorMessage(environments.error)}
								</SignalState>
							</Module>
						) : (
							<View mcpUrl={mcpUrl} connection={{ baseUrl, requestInit }} />
						)}
					</div>
				</HardwareRoot>
			</NavContext.Provider>
		</ClientContext.Provider>
	);
}
