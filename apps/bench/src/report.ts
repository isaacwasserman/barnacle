import { readFileSync, readdirSync } from "node:fs";

/** Prints one Markdown table per scenario, one row per results file. */
const dir = new URL("../results/", import.meta.url);
const files = readdirSync(dir)
	.filter((f) => f.endsWith(".json") && !f.startsWith("smoke"))
	.sort();
type Metrics = Record<string, number | null>;
type Result = {
	scenario: string;
	agent: Metrics;
	host: Metrics;
	worker: Metrics | null;
	storage: Metrics;
	database: Metrics | null;
};
type Run = { variant: string; results: Result[] };

const runs: Run[] = files.map((f) =>
	JSON.parse(readFileSync(new URL(f, dir), "utf8")),
);

const columns: [string, (r: Result) => unknown][] = [
	["loop p50 / p95 ms", (r) => `${r.agent.loopP50Ms} / ${r.agent.loopP95Ms}`],
	[
		"flush p50 / p95 ms",
		(r) =>
			r.agent.flushP50Ms === null
				? "–"
				: `${r.agent.flushP50Ms} / ${r.agent.flushP95Ms}`,
	],
	["final flush ms", (r) => r.agent.finalFlushMs],
	["agent CPU ms", (r) => r.agent.cpuMs],
	["host CPU ms", (r) => r.host.cpuMs],
	["host +RSS MB", (r) => r.host.addedRssMb],
	["host +heap MB", (r) => r.host.addedHeapMb],
	[
		"worker process CPU ms / +RSS MB",
		(r) => (r.worker ? `${r.worker.cpuMs} / ${r.worker.addedRssMb}` : "–"),
	],
	["ingest req", (r) => r.host.ingestRequests],
	[
		"ingest p50 / p95 ms",
		(r) => `${r.host.ingestP50Ms} / ${r.host.ingestP95Ms}`,
	],
	["5xx", (r) => r.host.ingestFailures],
	["spans", (r) => r.agent.spansEnded],
	["lost", (r) => r.storage.lost],
	["store lag ms", (r) => r.storage.lagMs],
	[
		"traces / inconsistent",
		(r) =>
			r.database?.traces === undefined
				? "–"
				: `${r.database.traces} / ${r.database.inconsistentTraces}`,
	],
	["DB stmts", (r) => r.database?.statements ?? "–"],
	["DB exec ms", (r) => r.database?.execMs ?? "–"],
	["DB CPU ms", (r) => r.database?.containerCpuMs ?? "–"],
	["WAL MB", (r) => r.database?.walMb ?? "–"],
	[
		"commits / rollbacks",
		(r) =>
			r.database ? `${r.database.commits} / ${r.database.rollbacks}` : "–",
	],
];

const scenarios = [
	...new Set(runs.flatMap((run) => run.results.map((r) => r.scenario))),
];
for (const scenario of scenarios) {
	const rows = runs.flatMap((run) =>
		run.results
			.filter((r) => r.scenario === scenario)
			.map((r) => ({ variant: run.variant, r })),
	);
	console.log(`\n### ${scenario}\n`);
	console.log(`| metric | ${rows.map((row) => row.variant).join(" | ")} |`);
	console.log(`|---|${rows.map(() => "---").join("|")}|`);
	for (const [label, get] of columns) {
		console.log(`| ${label} | ${rows.map((row) => get(row.r)).join(" | ")} |`);
	}
}
