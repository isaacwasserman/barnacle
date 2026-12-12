import { createBarnacle } from "@barnacle/core";
import pg from "pg";
import { MemorySampler } from "./stats.ts";

/** A separate worker process for `queue` mode. It prints its CPU and memory on SIGTERM. */
const pool = new pg.Pool({
	connectionString: process.env.BENCH_DATABASE_URL,
	max: 4,
});
const barnacle = createBarnacle({
	database: { connection: pool, provider: "pg" },
	config: {
		auth: { api: { getSession: async () => null } },
		apiKey: { publicKey: "pk-bench", secretKey: "sk-bench" },
		ingestion: { mode: "queue" },
	},
	logger: { info() {}, warn() {}, error: console.error, debug() {} },
});
const memory = new MemorySampler();
const cpuStart = process.cpuUsage();
const worker = barnacle.ingestion.startWorker({ pollIntervalMs: 100 });

process.on("SIGTERM", async () => {
	await worker.stop();
	const cpu = process.cpuUsage(cpuStart);
	await Bun.write(
		Bun.stdout,
		`${JSON.stringify({ cpuMs: (cpu.user + cpu.system) / 1000, memory: memory.summary() })}\n`,
	);
	process.exit(0);
});
console.log(JSON.stringify({ ready: true }));
