import { createApp } from "./src/host/server";
import gallery from "./src/ui/gallery.html";
import ui from "./src/ui/index.html";

const port = Number(process.env.PORT ?? 3000);
const baseURL = process.env.BASE_URL ?? `http://localhost:${port}`;
const adminEmails = process.env.ADMIN_EMAILS?.split(",").map((s) => s.trim());

const app = await createApp({
	dbPath: process.env.DB_PATH ?? "barnacle-demo.db",
	baseURL,
	apiKey: {
		publicKey: process.env.LANGFUSE_PUBLIC_KEY ?? "pk-lf-demo",
		secretKey: process.env.LANGFUSE_SECRET_KEY ?? "sk-lf-demo",
	},
	canAccess: adminEmails
		? (identity) => !!identity.email && adminEmails.includes(identity.email)
		: undefined,
	mcpSecret:
		process.env.BARNACLE_MCP_SECRET ??
		"demo-mcp-secret-change-me-in-production",
	modelPrices: [
		{
			match: /^claude-haiku-5-5/,
			inputPerToken: 0.1e-6,
			outputPerToken: 0.5e-6,
		},
		{ match: /^claude-sonnet-5-5/, inputPerToken: 2e-6, outputPerToken: 10e-6 },
	],
});

const SAMPLE_USERS = [
	["user-1", "Ada Lovelace", "pro"],
	["user-2", "Grace Hopper", "team"],
	["user-3", "Alan Turing", "free"],
] as const;
for (const [target, alias, plan] of SAMPLE_USERS) {
	await app.barnacle.registerAlias({
		target,
		alias,
		url: `https://example.com/admin/users/${target}`,
		metadata: { plan },
	});
}

const server = Bun.serve({
	port,
	routes: { "/": ui, "/gallery": gallery },
	fetch: (request) => app.fetch(request),
	development: process.env.NODE_ENV !== "production" && { hmr: true },
});

console.log(`Barnacle demo at ${server.url}`);
console.log("  portal:    /");
console.log("  gallery:   /gallery");
console.log(`  langfuse:  LANGFUSE_BASE_URL=${baseURL}${app.mount}`);
console.log(`  openapi:   ${app.mount}/reference`);
console.log(`  mcp:       ${baseURL}${app.mount}/mcp`);
