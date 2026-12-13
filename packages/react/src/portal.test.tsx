import { afterAll, beforeAll, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/app" });
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ObservabilityPortal } = await import("./portal.js");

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
	},
	[`/api/obs/api/public/v2/traces/${TRACE_ID}`]: {
		...base,
		input: "Where is my order?",
		output: "It ships today.",
		metadata: null,
		observations: [
			observation("a1", null, "agent-run", "AGENT"),
			observation("g1", "a1", "llm-call", "GENERATION"),
		],
	},
};

const realFetch = globalThis.fetch;
beforeAll(() => {
	globalThis.fetch = (async (input: RequestInfo | URL) => {
		const url = new URL(
			typeof input === "string"
				? input
				: input instanceof URL
					? input.href
					: input.url,
			"http://localhost",
		);
		requests.push(url.pathname + url.search);
		const body = responses[url.pathname];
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
	const portal = () => container.querySelector(".barnacle");
	const toggle = () =>
		container.querySelector<HTMLButtonElement>(
			'button[aria-label^="Switch to"]',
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
