import { createBarnacle } from "@barnacle/core";
import pg from "pg";
import { LatencyLog, MemorySampler } from "./stats.ts";

/**
 * The host application: Barnacle on Postgres behind Bun.serve. It also serves
 * a null OTLP endpoint (answers `{}` and stores nothing) and a stats endpoint.
 */
const port = Number(process.env.BENCH_PORT ?? 0);
const extraConfig = JSON.parse(process.env.BENCH_BARNACLE_CONFIG ?? "{}");

const pool = new pg.Pool({
	connectionString: process.env.BENCH_DATABASE_URL,
	max: 10,
});
const barnacle = createBarnacle({
	database: { connection: pool, provider: "pg" },
	config: {
		auth: { api: { getSession: async () => null } },
		apiKey: { publicKey: "pk-bench", secretKey: "sk-bench" },
		...extraConfig,
	},
	logger: { info() {}, warn() {}, error: console.error, debug() {} },
});
const handler = barnacle.createHandler({ basePath: "/api/observability" });
if (process.env.BENCH_WORKER === "1") barnacle.ingestion.startWorker();

let cpuStart = process.cpuUsage();
let wallStart = performance.now();
const memory = new MemorySampler();
const ingest = new LatencyLog();
let nullRequests = 0;

const server = Bun.serve({
	port,
	idleTimeout: 120,
	async fetch(req) {
		const url = new URL(req.url);
		if (url.pathname === "/null/api/public/otel/v1/traces") {
			await req.arrayBuffer();
			nullRequests++;
			return Response.json({});
		}
		if (url.pathname === "/stats/reset") {
			cpuStart = process.cpuUsage();
			wallStart = performance.now();
			memory.reset();
			ingest.reset();
			nullRequests = 0;
			return Response.json({ ok: true });
		}
		if (url.pathname === "/stats") {
			const cpu = process.cpuUsage(cpuStart);
			return Response.json({
				wallMs: performance.now() - wallStart,
				cpuMs: (cpu.user + cpu.system) / 1000,
				memory: memory.summary(),
				ingest: ingest.summary(),
				nullRequests,
			});
		}
		if (url.pathname.startsWith("/api/observability")) {
			const start = performance.now();
			const res = await handler.handle(req);
			if (url.pathname.endsWith("/otel/v1/traces")) {
				ingest.add(performance.now() - start, res.status);
			}
			return res;
		}
		return new Response("not found", { status: 404 });
	},
});

console.log(JSON.stringify({ ready: true, port: server.port }));
