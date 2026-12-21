import { Logo } from "../components/glyph.js";
import { ClientContext, errorMessage } from "../lib/api.js";
import {
	NavContext,
	type PortalProps,
	SECTIONS,
	useNav,
	usePortalState,
} from "../lib/portal-state.js";
import { type PortalTheme, usePortalTheme } from "../lib/theme.js";
import { TIME_RANGES } from "../lib/time-range.js";
import { cn } from "../lib/utils.js";
import { Knob } from "./knob.js";
import { Led } from "./led.js";
import { Module } from "./module.js";
import { PresetBrowser, Screen, SignalState } from "./parts.js";
import { HardwareRoot } from "./root.js";
import { PushButton, Toggle } from "./switch.js";
import { HwConnectView } from "./views/connect.js";
import { HwLiveView } from "./views/live.js";
import { HwOverviewView } from "./views/overview.js";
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

const RANGE_KNOB: { value: string; label: string }[] = TIME_RANGES.map((r) => ({
	value: r.value,
	label: r.value === "all" ? "ALL" : r.value.toUpperCase(),
}));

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
	if (section === "traces") return <HwTracesView />;
	if (section === "sessions" && id) return <HwSessionDetailView id={id} />;
	if (section === "sessions") return <HwSessionsView />;
	if (section === "users") return <HwUsersView />;
	return <HwOverviewView />;
}

/**
 * The observability portal: overview, traces, sessions, and users, drawn as a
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
	const envOptions = [
		{ value: "", label: "All" },
		...(environments.data ?? []).map((env) => ({ value: env, label: env })),
	];

	return (
		<ClientContext.Provider value={client}>
			<NavContext.Provider value={nav}>
				<HardwareRoot theme={theme} className={className}>
					<div className="flex flex-col gap-2 p-2 sm:p-3">
						<Module ears>
							<header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 sm:flex sm:flex-wrap sm:gap-x-8">
								{title !== null ? (
									<div className="flex items-center gap-3">
										<Led on color="green" label="Power" />
										<div className="hw-nameplate flex items-center gap-3">
											<Logo size={3} />
											<h1 className="hw-brand text-xl">{title}</h1>
										</div>
									</div>
								) : null}
								<nav
									className="col-span-2 grid grid-cols-3 gap-2 sm:flex sm:flex-wrap"
									aria-label="Observability sections"
								>
									{SECTIONS.map(({ id, label }) => (
										<PushButton
											key={id}
											className="w-full sm:w-auto"
											led
											ledColor="amber"
											active={section === id}
											aria-current={section === id ? "page" : undefined}
											onClick={() => nav.go([id])}
										>
											{label}
										</PushButton>
									))}
									{mcpUrl ? (
										<PushButton
											className="w-full sm:w-auto"
											led
											ledColor="blue"
											active={section === "connect"}
											aria-current={section === "connect" ? "page" : undefined}
											onClick={() => nav.go(["connect"])}
										>
											MCP
										</PushButton>
									) : null}
								</nav>
								{/* On a phone the controls join the header grid: the theme switch sits beside the nameplate. */}
								<div className="contents sm:ml-auto sm:flex sm:flex-wrap sm:items-center sm:gap-x-7 sm:gap-y-3">
									<PresetBrowser
										className={cn(
											"min-w-0",
											section === "timeline" && "col-span-2",
										)}
										label="Environment"
										value={nav.scope.env}
										options={envOptions}
										onChange={(env) => nav.setScope({ env })}
									/>
									{/* The timeline has its own time controls. */}
									{section === "timeline" ? null : (
										<Knob
											label="Range"
											size={38}
											options={RANGE_KNOB}
											value={nav.scope.range}
											onChange={(range: string) => nav.setScope({ range })}
											defaultValue="7d"
										/>
									)}
									{forcedTheme ? null : (
										<div className="col-start-2 row-start-1 justify-self-center">
											<Toggle
												label="Theme"
												on="Light"
												off="Dark"
												checked={theme === "light"}
												onChange={(light) => setTheme(light ? "light" : "dark")}
											/>
										</div>
									)}
								</div>
							</header>
						</Module>
						{status === 401 || status === 403 ? (
							<Module>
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
							<Module>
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
