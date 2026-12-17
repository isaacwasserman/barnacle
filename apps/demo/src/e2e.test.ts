import { afterAll, beforeAll, expect, test } from "bun:test";
import { LangfuseAPIClient } from "@langfuse/core";
import { type App, createApp } from "./host/server";
import { setupLangfuse } from "./langfuse-sdk";
import { sendSampleTraces, supportTrace } from "./sample-traces";

let app: App;
const KEYS = { publicKey: "pk-lf-demo", secretKey: "sk-lf-demo" };

let server: ReturnType<typeof Bun.serve>;
let sdk: ReturnType<typeof setupLangfuse>;
let viewerHeaders: Headers;
let outsiderHeaders: Headers;
let unverifiedHeaders: Headers;

beforeAll(async () => {
	app = await createApp({
		canAccess: (identity) =>
			identity.claims.emailVerified === true &&
			!!identity.email?.endsWith("@acme.test"),
		mcpSecret: "an-e2e-mcp-secret-of-at-least-32-chars",
		modelPrices: [
			{
				match: "claude-haiku-5-5",
				inputPerToken: 0.1e-6,
				outputPerToken: 0.5e-6,
			},
		],
	});
	server = Bun.serve({ port: 0, fetch: (request) => app.fetch(request) });
	sdk = setupLangfuse({
		baseUrl: `http://localhost:${server.port}${app.mount}`,
		...KEYS,
		environment: "e2e",
	});
	const helpers = (await (app.auth as any).$context).test;
	const viewer = await helpers.saveUser(
		helpers.createUser({ email: "viewer@acme.test", name: "Viewer" }),
	);
	const outsider = await helpers.saveUser(
		helpers.createUser({ email: "outsider@example.com", name: "Outsider" }),
	);
	const unverified = await helpers.saveUser(
		helpers.createUser({
			email: "unverified@acme.test",
			name: "Unverified",
			emailVerified: false,
		}),
	);
	viewerHeaders = await helpers.getAuthHeaders({ userId: viewer.id });
	unverifiedHeaders = await helpers.getAuthHeaders({ userId: unverified.id });
	outsiderHeaders = await helpers.getAuthHeaders({ userId: outsider.id });
});

afterAll(async () => {
	await sdk.shutdown();
	server.stop(true);
	app.close();
});

async function read<T = any>(path: string, headers: Headers = viewerHeaders) {
	const response = await app.fetch(
		new Request(`http://localhost${app.mount}${path}`, { headers }),
	);
	return { status: response.status, body: (await response.json()) as T };
}

test("the official Langfuse SDK sends traces that the read API shows", async () => {
	await supportTrace({
		userId: "alice",
		sessionId: "chat-1",
		question: "How do I reset my password?",
	});
	await supportTrace({
		userId: "alice",
		sessionId: "chat-1",
		question: "Thanks!",
		fail: true,
	});
	await sdk.flush();

	const list = await read("/api/public/v2/traces");
	expect(list.status).toBe(200);
	expect(list.body.meta.totalItems).toBe(2);
	const [failed, ok] = list.body.data;
	expect(ok).toMatchObject({
		name: "support-agent",
		userId: "alice",
		sessionId: "chat-1",
		environment: "e2e",
		level: "DEFAULT",
		observationCount: 5,
		tags: ["support", "demo"],
	});
	expect(ok.inputPreview).toContain("How do I reset my password?");
	expect(failed.level).toBe("ERROR");

	const detail = await read(`/api/public/v2/traces/${ok.id}`);
	expect(detail.body.input).toEqual({
		question: "How do I reset my password?",
	});
	const byName = Object.fromEntries(
		detail.body.observations.map((o: any) => [o.name, o]),
	);
	expect(byName["support-agent"].type).toBe("AGENT");
	expect(byName["screen-input"].type).toBe("GUARDRAIL");
	expect(byName["search-docs"].type).toBe("RETRIEVER");
	expect(byName["lookup-account"].type).toBe("TOOL");
	expect(byName.answer).toMatchObject({
		type: "GENERATION",
		model: "claude-haiku-5-5",
		modelParameters: { effort: "low", max_tokens: 1024 },
		parentObservationId: byName["support-agent"].id,
		inputTokens: 147,
		outputTokens: 48,
	});
	expect(byName.answer.input[1]).toEqual({
		role: "user",
		content: "How do I reset my password?",
	});
	expect(byName.answer.totalCost).toBeCloseTo(147 * 0.1e-6 + 48 * 0.5e-6, 12);
	expect(detail.body.totalCost).toBeCloseTo(byName.answer.totalCost, 12);

	const failedDetail = await read(`/api/public/v2/traces/${failed.id}`);
	const tool = failedDetail.body.observations.find(
		(o: any) => o.name === "lookup-account",
	);
	expect(tool).toMatchObject({
		level: "ERROR",
		statusMessage: "Account service timed out after 5s",
	});

	const session = await read("/api/public/v2/sessions/chat-1");
	expect(session.body.traceCount).toBe(2);
});

test("bulk traces roll up into users and search", async () => {
	await sendSampleTraces(6);
	await sdk.flush();
	const users = await read("/api/public/v2/users");
	expect(users.body.data.map((u: any) => u.id).sort()).toEqual([
		"alice",
		"user-1",
		"user-2",
		"user-3",
	]);
	const search = await read(
		`/api/public/v2/traces?q=${encodeURIComponent("level:ERROR")}`,
	);
	expect(search.body.meta.totalItems).toBe(2);
});

test("canAccess gets the better-auth user as an identity", async () => {
	const path = "/api/public/v2/users";
	expect((await read(path, new Headers())).status).toBe(401);
	expect((await read(path, outsiderHeaders)).status).toBe(403);
	expect((await read(path, unverifiedHeaders)).status).toBe(403);
	expect((await read(path)).status).toBe(200);
});

test("MCP clients find Barnacle's OAuth server and sign in through better-auth", async () => {
	const origin = `http://localhost:${server.port}`;
	const resource = `http://localhost:3000${app.mount}/mcp`;
	const unauthorized = await fetch(`${origin}${app.mount}/mcp`, {
		method: "POST",
	});
	expect(unauthorized.status).toBe(401);
	expect(unauthorized.headers.get("www-authenticate")).toContain(
		"resource_metadata=",
	);
	const metadata = await fetch(
		`${origin}/.well-known/oauth-protected-resource${app.mount}/mcp`,
	);
	expect(await metadata.json()).toMatchObject({
		resource,
		authorization_servers: [`http://localhost:3000${app.mount}/oauth`],
	});

	const signIn = await fetch(
		`${origin}${app.mount}/signin?returnTo=${encodeURIComponent("/x")}`,
		{ redirect: "manual" },
	);
	expect(signIn.headers.get("location")).toBe(
		`${origin}/?returnTo=${encodeURIComponent(`${origin}/x`)}`,
	);
});

test("Langfuse's own API client reads observations, metrics, and projects", async () => {
	const api = new LangfuseAPIClient({
		environment: `http://localhost:${server.port}${app.mount}`,
		username: KEYS.publicKey,
		password: KEYS.secretKey,
	});
	const projects = await api.projects.get();
	expect(projects.data[0]?.id).toBe("barnacle");

	const generations = await api.observations.getMany({
		type: "GENERATION",
		fields: "core,basic,usage,model",
		limit: 5,
	});
	expect(generations.data).toHaveLength(5);
	expect(generations.data[0]).toMatchObject({
		type: "GENERATION",
		model: "claude-haiku-5-5",
		projectId: "barnacle",
	});
	const next = await api.observations.getMany({
		type: "GENERATION",
		limit: 5,
		cursor: generations.meta.cursor,
	});
	expect(next.data.length).toBeGreaterThan(0);

	const allGenerations = await api.observations.getMany({
		type: "GENERATION",
		limit: 1000,
	});
	const metrics = await api.metrics.metrics({
		query: JSON.stringify({
			view: "observations",
			dimensions: [{ field: "providedModelName" }],
			metrics: [
				{ measure: "count", aggregation: "count" },
				{ measure: "totalCost", aggregation: "sum" },
				{ measure: "latency", aggregation: "p95" },
			],
			filters: [
				{ column: "type", operator: "=", value: "GENERATION", type: "string" },
			],
			fromTimestamp: new Date(0).toISOString(),
			toTimestamp: new Date().toISOString(),
		}),
	});
	expect(metrics.data).toEqual([
		expect.objectContaining({
			providedModelName: "claude-haiku-5-5",
			count_count: allGenerations.data.length,
		}),
	]);
});

test("ingestion refuses wrong keys", async () => {
	const response = await app.fetch(
		new Request(`http://localhost${app.mount}/api/public/otel/v1/traces`, {
			method: "POST",
			headers: {
				authorization: `Basic ${btoa("pk-lf-demo:wrong")}`,
				"content-type": "application/json",
			},
			body: "{}",
		}),
	);
	expect(response.status).toBe(401);
});
