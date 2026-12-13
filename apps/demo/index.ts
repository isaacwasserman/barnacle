import { createApp } from "./src/host/server";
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
		? (user) => !!user.email && adminEmails.includes(user.email)
		: undefined,
	modelPrices: [
		{ match: /^gpt-4o-mini/, inputPerToken: 0.15e-6, outputPerToken: 0.6e-6 },
		{ match: /^gpt-4o/, inputPerToken: 2.5e-6, outputPerToken: 10e-6 },
	],
});

const server = Bun.serve({
	port,
	routes: { "/": ui },
	fetch: (request) => app.fetch(request),
	development: process.env.NODE_ENV !== "production" && { hmr: true },
});

console.log(`Barnacle demo at ${server.url}`);
console.log("  portal:    /");
console.log(`  langfuse:  LANGFUSE_BASE_URL=${baseURL}${app.mount}`);
console.log(`  openapi:   ${app.mount}/reference`);
