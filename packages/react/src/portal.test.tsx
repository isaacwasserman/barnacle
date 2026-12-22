import { afterAll, beforeAll, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/app" });
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ObservabilityPortal } = await import("./hardware/portal.js");

(
	globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const TRACE_ID = "0af7651916cd43dd8448eb211c80319c";
const base = {
	id: TRACE_ID,
	name: "support-chat",
	userId: "user-a",
	sessionId: "session-1",
	environment: "default",
	release: null,
	version: null,
	tags: ["prod"],
	timestamp: "2026-01-01T00:00:00.000Z",
	endTime: "2026-01-01T00:00:02.000Z",
	latencyMs: 2000,
	level: "DEFAULT",
	observationCount: 2,
	inputTokens: 10,
	outputTokens: 5,
	totalTokens: 15,
	totalCost: 0.0012,
};
const observation = (
	id: string,
	parent: string | null,
	name: string,
	type: string,
) => ({
	id,
	traceId: TRACE_ID,
	parentObservationId: parent,
	type,
	name,
	environment: "default",
	startTime: "2026-01-01T00:00:00.000Z",
	endTime: "2026-01-01T00:00:01.000Z",
	completionStartTime: null,
	latencyMs: 1000,
	timeToFirstTokenMs: null,
	level: "DEFAULT",
	statusMessage: null,
	version: null,
	model: type === "GENERATION" ? "gpt-4o" : null,
	modelParameters: null,
	input: [{ role: "user", content: "Where is my order?" }],
	output: { role: "assistant", content: "It ships today." },
	metadata: null,
	usageDetails: null,
	costDetails: null,
	inputTokens: 0,
	outputTokens: 0,
	totalTokens: 0,
	totalCost: null,
	promptName: null,
	promptVersion: null,
});

const requests: string[] = [];
/** A response body, or a function of the request URL that returns one. */
const responses: Record<string, unknown> = {
	"/api/obs/api/public/v2/metrics": {
		data: [{ environment: "default", count_count: 1 }],
	},
	"/api/obs/api/public/v2/traces": {
		data: [
			{
				...base,
				inputPreview: "Where is my order?",
				outputPreview: "It ships today.",
			},
		],
		meta: { page: 1, limit: 50, totalItems: 1, totalPages: 1 },
		aliases: [],
	},
	[`/api/obs/api/public/v2/traces/${TRACE_ID}`]: {
		...base,
		input: "Where is my order?",
		output: "It ships today.",
		metadata: null,
		observations: [
			observation("a1", null, "agent-run", "AGENT"),
			observation("g1", "a1", "llm-call", "GENERATION"),
			{
				...observation("t1", "a1", "run-query", "TOOL"),
				level: "ERROR",
				statusMessage: "query rejected",
			},
		],
		aliases: [],
	},
	"/api/obs/api/public/v2/users": {
		data: [
			{
				id: "user-a",
				traceCount: 1,
				sessionCount: 1,
				firstSeen: "2026-01-01T00:00:00.000Z",
				lastSeen: "2026-01-01T00:00:02.000Z",
				totalTokens: 15,
				totalCost: 0.0012,
				errorCount: 0,
			},
		],
		meta: { page: 1, limit: 50, totalItems: 1, totalPages: 1 },
		aliases: [
			{
				id: "alias-1",
				target: "user-a",
				alias: "Ada",
				url: "https://example.com/users/a",
				metadata: { plan: "pro" },
			},
		],
	},
};

const realFetch = globalThis.fetch;
let signedOut = false;
let lastInit: RequestInit | undefined;
beforeAll(() => {
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		lastInit = init;
		const url = new URL(
			typeof input === "string"
				? input
				: input instanceof URL
					? input.href
					: input.url,
			"http://localhost",
		);
		requests.push(url.pathname + url.search);
		if (signedOut) {
			return Response.json({ message: "Sign in" }, { status: 401 });
		}
		const entry = responses[url.pathname];
		const body = typeof entry === "function" ? entry(url) : entry;
		return new Response(JSON.stringify(body ?? { message: "not found" }), {
			status: body ? 200 : 404,
			headers: { "content-type": "application/json" },
		});
	}) as typeof fetch;
});
afterAll(() => {
	globalThis.fetch = realFetch;
});

async function settle() {
	for (let i = 0; i < 5; i++)
		await act(() => new Promise((r) => setTimeout(r, 10)));
}

test("renders the trace list and opens a trace", async () => {
	window.location.hash = "#/traces";
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	await act(async () =>
		root.render(<ObservabilityPortal baseUrl="/api/obs" />),
	);
	await settle();
	expect(container.textContent).toContain("support-chat");
	expect(container.textContent).toContain("Where is my order?");
	expect(
		requests.some((r) => r.startsWith("/api/obs/api/public/v2/traces?")),
	).toBe(true);

	const row = [...container.querySelectorAll("tr")].find((tr) =>
		tr.textContent?.includes("support-chat"),
	);
	await act(async () => (row as HTMLElement).click());
	await act(async () =>
		window.dispatchEvent(new HashChangeEvent("hashchange")),
	);
	await settle();
	expect(window.location.hash).toBe(`#/traces/${TRACE_ID}`);
	const items = [...container.querySelectorAll("[data-observation]")].map(
		(el) => el.textContent,
	);
	expect(items.some((t) => t?.includes("agent-run"))).toBe(true);
	expect(items.some((t) => t?.includes("llm-call"))).toBe(true);
	expect(container.textContent).toContain("query rejected");

	const generation = [...container.querySelectorAll("[data-observation]")].find(
		(el) => el.textContent?.includes("llm-call"),
	);
	await act(async () => (generation as HTMLElement).click());
	await settle();
	expect(container.textContent).toContain("gpt-4o");
	expect(container.textContent).toContain("It ships today.");
	await act(async () => root.unmount());
});

test("the theme switch saves the choice, and a host theme hides it", async () => {
	localStorage.removeItem("barnacle-theme");
	window.location.hash = "#/traces";
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	await act(async () =>
		root.render(<ObservabilityPortal baseUrl="/api/obs" />),
	);
	await settle();
	const portal = () => container.querySelector(".barnacle-hw");
	const toggle = () =>
		container.querySelector<HTMLButtonElement>(
			'[role="switch"][aria-label="Theme"]',
		);
	const system = window.matchMedia("(prefers-color-scheme: light)").matches
		? "light"
		: "dark";
	const other = system === "light" ? "dark" : "light";
	expect(portal()?.getAttribute("data-theme")).toBe(system);

	await act(async () => toggle()?.click());
	expect(portal()?.getAttribute("data-theme")).toBe(other);
	expect(localStorage.getItem("barnacle-theme")).toBe(other);

	await act(async () =>
		root.render(<ObservabilityPortal baseUrl="/api/obs" theme={system} />),
	);
	expect(portal()?.getAttribute("data-theme")).toBe(system);
	expect(toggle()).toBeNull();
	await act(async () => root.unmount());
	localStorage.removeItem("barnacle-theme");
});

test("shows an alias with its target, metadata on hover, and its URL on click", async () => {
	window.location.hash = "#/users";
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	await act(async () =>
		root.render(<ObservabilityPortal baseUrl="/api/obs" />),
	);
	await settle();
	expect(container.textContent).toContain("Ada (user-a)");

	const link = container.querySelector('[role="link"]') as HTMLElement;
	await act(async () =>
		link.parentElement?.dispatchEvent(
			new MouseEvent("mouseover", { bubbles: true }),
		),
	);
	expect(container.querySelector('[role="tooltip"]')?.textContent).toContain(
		"pro",
	);

	const opened: unknown[] = [];
	const realOpen = window.open;
	window.open = ((...args: unknown[]) => {
		opened.push(args[0]);
		return null;
	}) as typeof window.open;
	const hash = window.location.hash;
	await act(async () => link.click());
	window.open = realOpen;
	expect(opened).toEqual(["https://example.com/users/a"]);
	expect(window.location.hash).toBe(hash);
	await act(async () => root.unmount());
});

test("the MCP key opens the connection view only when the MCP server is on", async () => {
	const metadataPath = "/api/obs/.well-known/oauth-protected-resource/mcp";
	const mcpUrl = "http://localhost/api/obs/mcp";
	window.location.hash = "#/overview";
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	const mcpKey = () =>
		[
			...container.querySelectorAll<HTMLButtonElement>(
				'nav[aria-label="Observability sections"] button',
			),
		].find((b) => b.textContent?.includes("MCP"));

	await act(async () =>
		root.render(<ObservabilityPortal baseUrl="/api/obs" />),
	);
	await settle();
	expect(mcpKey()).toBeUndefined();
	await act(async () => root.unmount());

	responses[metadataPath] = { resource: mcpUrl };
	const second = createRoot(container);
	await act(async () =>
		second.render(<ObservabilityPortal baseUrl="/api/obs/" />),
	);
	await settle();
	await act(async () => mcpKey()?.click());
	await act(async () =>
		window.dispatchEvent(new HashChangeEvent("hashchange")),
	);
	await settle();
	expect(window.location.hash).toBe("#/connect");
	expect(container.textContent).toContain(mcpUrl);
	await act(async () => second.unmount());
	delete responses[metadataPath];
});

test("the brand screen replaces the Overview key and leads home", async () => {
	window.location.hash = "#/traces";
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	const keys = () =>
		[
			...container.querySelectorAll<HTMLButtonElement>(
				'nav[aria-label="Observability sections"] button',
			),
		].map((b) => b.textContent);
	const screen = () => container.querySelector<HTMLButtonElement>("h1 button");

	await act(async () =>
		root.render(<ObservabilityPortal baseUrl="/api/obs/" />),
	);
	await settle();
	expect(keys()).not.toContain("Overview");
	expect(screen()?.getAttribute("aria-current")).toBeNull();
	await act(async () => screen()?.click());
	await act(async () =>
		window.dispatchEvent(new HashChangeEvent("hashchange")),
	);
	await settle();
	expect(window.location.hash).toBe("#/overview");
	expect(screen()?.getAttribute("aria-current")).toBe("page");
	await act(async () => root.unmount());

	const untitled = createRoot(container);
	await act(async () =>
		untitled.render(<ObservabilityPortal baseUrl="/api/obs/" title={null} />),
	);
	await settle();
	expect(screen()).toBeNull();
	expect(keys()).toContain("Overview");
	await act(async () => untitled.unmount());
});

test("a signed-out user gets a link to the sign-in route", async () => {
	signedOut = true;
	window.location.hash = "#/overview";
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	await act(async () =>
		root.render(<ObservabilityPortal baseUrl="/api/obs/" />),
	);
	await settle();
	const link = [...container.querySelectorAll("a")].find(
		(a) => a.textContent === "Sign in",
	);
	expect(link?.getAttribute("href")).toBe(
		`/api/obs/signin?returnTo=${encodeURIComponent(window.location.href)}`,
	);
	await act(async () => root.unmount());
	signedOut = false;
});

const livePath = "/api/obs/api/public/v2/live";
const liveSnapshot = (now: Date, rest: Record<string, unknown>) => ({
	cursor: `${now.toISOString()}~${now.toISOString()}`,
	serverTime: now.toISOString(),
	snapshot: true,
	settings: {
		intervalMs: 60_000,
		windowMs: 15 * 60_000,
		maxRows: 20,
		idleMs: 60_000,
		transport: "poll",
	},
	groupBy: "session",
	keys: ["session-1"],
	rows: [],
	truncated: false,
	activeRows: 1,
	aliases: [],
	...rest,
});

test("the live view shows a row per session with its traces, and pins a row", async () => {
	const now = new Date();
	responses[livePath] = liveSnapshot(now, {
		traces: [
			{
				id: TRACE_ID,
				name: "support-chat",
				userId: "user-a",
				sessionId: "session-1",
				environment: "default",
				tags: [],
				timestamp: new Date(now.getTime() - 3000).toISOString(),
				endTime: null,
				latencyMs: null,
				level: "DEFAULT",
				observationCount: 1,
				totalTokens: 0,
				totalCost: null,
				updatedAt: now.toISOString(),
				ended: false,
				observations: [],
			},
		],
		rows: [
			{ key: "session-10", lastSeen: now.toISOString(), traces: 4, errors: 1 },
		],
		activeRows: 2,
		aliases: [
			{
				id: "alias-1",
				target: "session-1",
				alias: "Refund chat",
				url: null,
				metadata: null,
			},
		],
	});
	window.location.hash = "#/timeline";
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	await act(async () =>
		root.render(<ObservabilityPortal baseUrl="/api/obs" />),
	);
	await settle();
	expect(
		requests.some((r) => r.startsWith(`${livePath}?groupBy=session`)),
	).toBe(true);
	const rows = container.querySelector('[aria-label="Live rows"]');
	expect(rows?.textContent).toContain("session-1");
	expect(rows?.textContent).toContain("Refund chat (session-1)");
	// A target matches whole ids only.
	expect(rows?.textContent).not.toContain("(session-1)0");
	expect(rows?.textContent).toContain("session-10");
	const clip = container.querySelector<HTMLElement>(".hw-live-clip");
	expect(clip?.getAttribute("data-running")).toBe("");
	expect(clip?.style.getPropertyValue("--t0")).not.toBe("");
	const pin = container.querySelector<HTMLButtonElement>(
		'[aria-label="Pin session-1"]',
	);
	await act(async () => pin?.click());
	expect(pin?.getAttribute("aria-pressed")).toBe("true");
	await act(async () => root.unmount());
	delete responses[livePath];
});

test("the row detail keeps sequential steps in one lane", async () => {
	const now = new Date();
	const at = (ms: number) =>
		new Date(now.getTime() - 10_000 + ms).toISOString();
	const step = (id: string, from: number, to: number) => ({
		...observation(id, "root", id, "SPAN"),
		startTime: at(from),
		endTime: at(to),
		updatedAt: at(to),
	});
	responses[livePath] = liveSnapshot(now, {
		traces: [
			{
				...base,
				timestamp: at(0),
				endTime: at(6000),
				updatedAt: at(6000),
				ended: true,
				observations: [
					{ ...step("root", 0, 6000), parentObservationId: null },
					step("step 1", 0, 2000),
					step("step 2", 2015, 4000),
					step("step 3", 4012, 6000),
				],
			},
		],
	});
	const width = Object.getOwnPropertyDescriptor(
		HTMLElement.prototype,
		"clientWidth",
	);
	Object.defineProperty(HTMLElement.prototype, "clientWidth", {
		configurable: true,
		get: () => 1000,
	});
	window.location.hash = "#/timeline";
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	await act(async () =>
		root.render(<ObservabilityPortal baseUrl="/api/obs" />),
	);
	await settle();
	await act(async () =>
		container
			.querySelector<HTMLButtonElement>('[aria-label="Unfold session-1"]')
			?.click(),
	);
	const tops = ["step 1", "step 2", "step 3"].map(
		(name) =>
			container.querySelector<HTMLElement>(`[title="${name} · SPAN"]`)?.style
				.top,
	);
	expect(tops[0]).toBeTruthy();
	expect(new Set(tops).size).toBe(1);
	await act(async () => root.unmount());
	if (width) Object.defineProperty(HTMLElement.prototype, "clientWidth", width);
	delete responses[livePath];
});

test("the environment filter shows only when there is a choice", async () => {
	window.location.hash = "#/traces";
	const container = document.createElement("div");
	document.body.appendChild(container);
	const has = (text: string) => container.textContent?.includes(text);
	const mount = async () => {
		const root = createRoot(container);
		await act(async () =>
			root.render(<ObservabilityPortal baseUrl="/api/obs/" />),
		);
		await settle();
		return root;
	};

	let root = await mount();
	expect(has("Range")).toBe(true);
	expect(has("Environment")).toBe(false);
	await act(async () => root.unmount());

	const metrics = responses["/api/obs/api/public/v2/metrics"];
	responses["/api/obs/api/public/v2/metrics"] = {
		data: [
			{ environment: "default", count_count: 1 },
			{ environment: "staging", count_count: 1 },
		],
	};
	root = await mount();
	expect(has("Environment")).toBe(true);
	await act(async () => root.unmount());
	responses["/api/obs/api/public/v2/metrics"] = metrics;
	container.remove();
});

test("the Export key downloads the traces of the current filters", async () => {
	window.location.hash = "#/traces?q=name%3Achat%20level%3AERROR";
	const container = document.createElement("div");
	document.body.appendChild(container);
	const exportKey = () =>
		container.querySelector(
			'[aria-label="Export traces as JSON"]',
		) as HTMLElement;

	let root = createRoot(container);
	await act(async () =>
		root.render(<ObservabilityPortal baseUrl="/api/obs" />),
	);
	await settle();
	const href = new URL(
		exportKey().getAttribute("href") ?? "",
		"http://localhost",
	);
	expect(exportKey().tagName).toBe("A");
	expect(href.pathname).toBe("/api/obs/api/public/export/traces");
	expect(href.searchParams.get("q")).toBe("name:chat level:ERROR");
	expect(href.searchParams.get("fromTimestamp")).toBeTruthy();
	await act(async () => root.unmount());

	// A link cannot send headers, so the key fetches the file.
	const exportPath = "/api/obs/api/public/export/traces";
	responses[exportPath] = { data: [], truncated: false };
	const saved: string[] = [];
	const click = HTMLAnchorElement.prototype.click;
	HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
		saved.push(this.download);
	};
	root = createRoot(container);
	await act(async () =>
		root.render(
			<ObservabilityPortal
				baseUrl="/api/obs"
				requestInit={{ headers: { authorization: "Bearer t" } }}
			/>,
		),
	);
	await settle();
	expect(exportKey().tagName).toBe("BUTTON");
	await act(async () => exportKey().click());
	await settle();
	expect(requests.some((r) => r.startsWith(`${exportPath}?q=`))).toBe(true);
	expect(lastInit?.headers).toEqual({ authorization: "Bearer t" });
	expect(saved).toEqual(["traces.json"]);
	HTMLAnchorElement.prototype.click = click;
	delete responses[exportPath];
	await act(async () => root.unmount());
	container.remove();
});

test("shows scores on a trace, its observations, and a session", async () => {
	const scoresPath = "/api/obs/api/public/v3/scores";
	const sessionPath = "/api/obs/api/public/v2/sessions/session-1";
	const score = (
		id: string,
		name: string,
		value: number | boolean | string,
		subject: Record<string, string>,
		comment: string | null = null,
	) => ({
		id,
		projectId: "barnacle",
		name,
		value,
		dataType:
			typeof value === "boolean"
				? "BOOLEAN"
				: typeof value === "number"
					? "NUMERIC"
					: "CATEGORICAL",
		source: "API",
		timestamp: "2026-01-01T00:00:03.000Z",
		environment: "default",
		createdAt: "2026-01-01T00:00:03.000Z",
		updatedAt: "2026-01-01T00:00:03.000Z",
		comment,
		configId: null,
		metadata: {},
		subject,
	});
	const traceScores = [
		score(
			"s1",
			"helpful",
			false,
			{ kind: "trace", id: TRACE_ID },
			"Wrong order number",
		),
		score("s2", "accuracy", 0.25, {
			kind: "observation",
			id: "g1",
			traceId: TRACE_ID,
		}),
	];
	const sessionScores = [
		score("s3", "resolved", "no", { kind: "session", id: "session-1" }),
	];
	responses[scoresPath] = (url: URL) => ({
		data: url.searchParams.get("sessionId")
			? sessionScores
			: url.searchParams.get("traceId")
				? traceScores
				: [...traceScores, ...sessionScores],
		meta: { limit: 100 },
	});
	const trace = responses[`/api/obs/api/public/v2/traces/${TRACE_ID}`] as {
		input: unknown;
		output: unknown;
	};
	responses[sessionPath] = {
		id: "session-1",
		traceCount: 1,
		userIds: ["user-a"],
		firstSeen: base.timestamp,
		lastSeen: base.endTime,
		durationMs: 2000,
		totalTokens: 15,
		totalCost: 0.0012,
		errorCount: 0,
		traces: [{ ...base, input: trace.input, output: trace.output }],
		tracesTruncated: false,
		aliases: [],
	};

	window.location.hash = "#/traces";
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	await act(async () =>
		root.render(<ObservabilityPortal baseUrl="/api/obs" />),
	);
	await settle();
	const listRow = [...container.querySelectorAll("tr")].find((tr) =>
		tr.textContent?.includes("support-chat"),
	);
	const reading = (scope: ParentNode, name: string) =>
		scope.querySelector<HTMLElement>(`[data-score="${name}"]`);
	expect(listRow && reading(listRow, "helpful")?.textContent).toBe(
		"helpfulFalse",
	);
	expect(listRow && reading(listRow, "accuracy")?.textContent).toBe(
		"accuracy0.25",
	);

	const readings = () =>
		[...container.querySelectorAll("button[data-score]")].map((el) =>
			el.getAttribute("data-score"),
		);
	const openReading = async (name: string, scope: ParentNode = container) => {
		await act(async () => reading(scope, name)?.click());
		await settle();
	};
	window.location.hash = `#/traces/${TRACE_ID}`;
	await act(async () =>
		window.dispatchEvent(new HashChangeEvent("hashchange")),
	);
	await settle();
	expect(
		requests.some(
			(r) =>
				r.startsWith(`${scoresPath}?`) &&
				r.includes(`traceId=${TRACE_ID}`) &&
				r.includes("fields=details%2Csubject"),
		),
	).toBe(true);
	const panelRows = () =>
		[
			...container.querySelectorAll('ul[aria-label="Scores"] li[data-score]'),
		].map((el) => el.getAttribute("data-score"));
	expect(panelRows()).toEqual(["accuracy", "helpful"]);
	expect(readings()).toEqual([]);
	const comment = [...container.querySelectorAll("button")].find(
		(b) => b.textContent === "Wrong order number",
	);
	expect(comment?.getAttribute("aria-expanded")).toBe("false");
	await act(async () => comment?.click());
	expect(comment?.getAttribute("aria-expanded")).toBe("true");
	expect(comment?.parentElement?.textContent).toContain("API");
	const onObservation = [...container.querySelectorAll("button")].find(
		(b) => b.textContent === "on llm-call",
	);
	await act(async () => onObservation?.click());
	await act(async () =>
		window.dispatchEvent(new HashChangeEvent("hashchange")),
	);
	await settle();
	expect(window.location.hash).toContain("obs=g1");
	const inspected = [...container.querySelectorAll("li[data-score]")]
		.filter((el) => !el.closest('ul[aria-label="Scores"]'))
		.map((el) => el.getAttribute("data-score"));
	expect(inspected).toEqual(["accuracy"]);
	expect(container.textContent).toContain("0.25");

	window.location.hash = "#/sessions/session-1";
	await act(async () =>
		window.dispatchEvent(new HashChangeEvent("hashchange")),
	);
	await settle();
	expect(panelRows()).toEqual(["resolved"]);
	expect(readings()).toEqual(["helpful", "accuracy"]);
	const turn = container.querySelector("ol li");
	expect(turn && reading(turn, "helpful")?.textContent).toContain("False");
	if (turn) await openReading("accuracy", turn);
	expect(document.body.textContent).toContain("on observation");

	const scoresKey = [
		...container.querySelectorAll<HTMLButtonElement>(
			'nav[aria-label="Observability sections"] button',
		),
	].find((b) => b.textContent?.includes("Scores"));
	await act(async () => scoresKey?.click());
	await act(async () =>
		window.dispatchEvent(new HashChangeEvent("hashchange")),
	);
	await settle();
	const scoreRows = [...container.querySelectorAll("[data-score-row]")];
	expect(scoreRows.map((el) => el.getAttribute("data-score-row"))).toEqual([
		"helpful",
		"accuracy",
		"resolved",
	]);
	await act(async () => (scoreRows[1] as HTMLElement).click());
	await act(async () =>
		window.dispatchEvent(new HashChangeEvent("hashchange")),
	);
	await settle();
	expect(window.location.hash).toBe(`#/traces/${TRACE_ID}?obs=g1`);
	await act(async () => root.unmount());
	delete responses[scoresPath];
	delete responses[sessionPath];
});
