import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import pg from "pg";

/**
 * Runs agent scenarios against a host process and records agent, host and
 * Postgres metrics. Needs the Postgres container from the README.
 *
 *   bun src/run.ts --variant baseline --scenarios off,sdk-null,batched
 *
 * `--setup a,b` runs `setup/a.sql` and `setup/b.sql` after the migration.
 * `--viewers poll:10` or `--viewers sse:10` keeps live timeline viewers open
 * during the scenario; `--distinct` gives each viewer its own filter.
 */
const { values } = parseArgs({
	options: {
		variant: { type: "string", default: "dev" },
		scenarios: {
			type: "string",
			default: "off,sdk-null,batched,immediate,serverless",
		},
		config: { type: "string", default: "{}" },
		worker: { type: "boolean", default: false },
		"worker-process": { type: "boolean", default: false },
		scale: { type: "string", default: "1" },
		setup: { type: "string", default: "" },
		viewers: { type: "string", default: "" },
		distinct: { type: "boolean", default: false },
	},
});

const DATABASE_URL =
	process.env.BENCH_DATABASE_URL ??
	"postgres://postgres:bench@127.0.0.1:55432/bench";
const CONTAINER = process.env.BENCH_CONTAINER ?? "barnacle-bench-pg";
const scale = Number(values.scale);

type Scenario = {
	name: string;
	target: "off" | "null" | "barnacle";
	exportMode: "batched" | "immediate";
	procs: number;
	concurrency: number;
	loopsPerProc: number;
	flushEach: boolean;
};

const MODEL_DELAY_MS = 20;
const SCENARIOS: Record<string, Scenario> = {
	off: {
		name: "off",
		target: "off",
		exportMode: "batched",
		procs: 1,
		concurrency: 20,
		loopsPerProc: 1000,
		flushEach: false,
	},
	"sdk-null-immediate": {
		name: "sdk-null-immediate",
		target: "null",
		exportMode: "immediate",
		procs: 1,
		concurrency: 20,
		loopsPerProc: 1000,
		flushEach: false,
	},
	"sdk-null": {
		name: "sdk-null",
		target: "null",
		exportMode: "batched",
		procs: 1,
		concurrency: 20,
		loopsPerProc: 1000,
		flushEach: false,
	},
	batched: {
		name: "batched",
		target: "barnacle",
		exportMode: "batched",
		procs: 1,
		concurrency: 20,
		loopsPerProc: 1000,
		flushEach: false,
	},
	"batched-8x": {
		name: "batched-8x",
		target: "barnacle",
		exportMode: "batched",
		procs: 8,
		concurrency: 20,
		loopsPerProc: 1000,
		flushEach: false,
	},
	"batched-4x": {
		name: "batched-4x",
		target: "barnacle",
		exportMode: "batched",
		procs: 4,
		concurrency: 20,
		loopsPerProc: 1000,
		flushEach: false,
	},
	immediate: {
		name: "immediate",
		target: "barnacle",
		exportMode: "immediate",
		procs: 1,
		concurrency: 20,
		loopsPerProc: 1000,
		flushEach: false,
	},
	serverless: {
		name: "serverless",
		target: "barnacle",
		exportMode: "immediate",
		procs: 4,
		concurrency: 1,
		loopsPerProc: 100,
		flushEach: true,
	},
};

const MIGRATION = readFileSync(
	new URL("../../../packages/core/migrations/postgres.sql", import.meta.url),
	"utf8",
);

const db = new pg.Pool({ connectionString: DATABASE_URL, max: 2 });
const q = async <T = Record<string, unknown>>(text: string) =>
	(await db.query(`/* bench */ ${text}`)).rows as T[];

async function resetDatabase() {
	await q("drop schema public cascade");
	await q("create schema public");
	await q("create extension if not exists pg_stat_statements");
	await q(
		"do $$ begin execute format('alter database %I reset all', current_database()); end $$",
	);
	await db.query(MIGRATION);
	for (const name of values.setup.split(",").filter(Boolean))
		await db.query(
			readFileSync(new URL(`../setup/${name}.sql`, import.meta.url), "utf8"),
		);
	await q("checkpoint");
	await q("select pg_stat_statements_reset()");
	await q("select pg_stat_reset()");
}

async function containerCpuMs(): Promise<number> {
	const out =
		await Bun.$`podman exec ${CONTAINER} cat /sys/fs/cgroup/cpu.stat`.text();
	const usage = /usage_usec (\d+)/.exec(out)?.[1];
	return Number(usage ?? 0) / 1000;
}

async function dbSnapshot() {
	const [lsn] = await q<{ lsn: string }>("select pg_current_wal_lsn() as lsn");
	const [stat] = await q<Record<string, string>>(
		"select xact_commit, xact_rollback from pg_stat_database where datname = current_database()",
	);
	return {
		lsn: lsn?.lsn ?? "0/0",
		stat: stat ?? {},
		cpuMs: await containerCpuMs(),
	};
}

async function dbMetrics(before: Awaited<ReturnType<typeof dbSnapshot>>) {
	// Postgres publishes database statistics at most once a second.
	await Bun.sleep(1500);
	const after = await dbSnapshot();
	const [wal] = await q<{ bytes: string }>(
		`select pg_wal_lsn_diff('${after.lsn}', '${before.lsn}') as bytes`,
	);
	const [statements] = await q<Record<string, string>>(
		`select coalesce(sum(calls),0) as calls, coalesce(sum(total_exec_time),0) as exec_ms,
		 coalesce(sum(rows),0) as rows
		 from pg_stat_statements
		 where query not like '%/* bench */%' and dbid = (select oid from pg_database where datname = current_database())`,
	);
	const [live] = await q<Record<string, string>>(
		`select coalesce(sum(calls),0) as calls, coalesce(sum(total_exec_time),0) as exec_ms
		 from pg_stat_statements
		 where (query like '%"updated_at" >%'
		   or query like 'select "id", "trace_id", "parent_observation_id", "type", "name", "start_time"%')
		   and dbid = (select oid from pg_database where datname = current_database())`,
	);
	const top = await q<Record<string, string>>(
		`select calls, round(total_exec_time::numeric, 1) as exec_ms, left(regexp_replace(query, '\\s+', ' ', 'g'), 90) as query
		 from pg_stat_statements
		 where query not like '%/* bench */%' and dbid = (select oid from pg_database where datname = current_database())
		 order by total_exec_time desc limit 6`,
	);
	const [size] = await q<{ bytes: string }>(
		"select sum(pg_total_relation_size(c.oid)) as bytes from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'",
	);
	const [consistency] = await q<{ bad: string; traces: string }>(
		`select count(*) filter (where t.observation_count <> o.n or t.total_tokens <> o.tokens
		   or abs(coalesce(t.total_cost, 0) - o.cost) > 1e-9 or t.timestamp <> o.start) as bad,
		 count(*) as traces
		 from barnacle_traces t join (
		   select trace_id, count(*) as n, sum(total_tokens) as tokens,
		     coalesce(sum(total_cost), 0) as cost, min(start_time) as start
		   from barnacle_observations group by trace_id
		 ) o on o.trace_id = t.id`,
	);
	const [updates] = await q<{ upd: string; hot: string }>(
		"select coalesce(sum(n_tup_upd),0) as upd, coalesce(sum(n_tup_hot_upd),0) as hot from pg_stat_user_tables where relname in ('barnacle_traces', 'barnacle_observations')",
	);
	const delta = (key: string) =>
		Number(after.stat[key] ?? 0) - Number(before.stat[key] ?? 0);
	return {
		statements: Number(statements?.calls ?? 0),
		execMs: Math.round(Number(statements?.exec_ms ?? 0)),
		liveStatements: Number(live?.calls ?? 0),
		liveExecMs: Math.round(Number(live?.exec_ms ?? 0)),
		walMb: Math.round((Number(wal?.bytes ?? 0) / 1024 / 1024) * 10) / 10,
		commits: delta("xact_commit"),
		rollbacks: delta("xact_rollback"),
		containerCpuMs: Math.round(after.cpuMs - before.cpuMs),
		hotUpdatePct: Number(updates?.upd)
			? Math.round((Number(updates?.hot) / Number(updates?.upd)) * 100)
			: null,
		tableMb: Math.round((Number(size?.bytes ?? 0) / 1024 / 1024) * 10) / 10,
		traces: Number(consistency?.traces ?? 0),
		inconsistentTraces: Number(consistency?.bad ?? 0),
		topStatements: top,
	};
}

async function readLine(stream: ReadableStream<Uint8Array>): Promise<string> {
	const reader = stream.getReader();
	const decoder = new TextDecoder();
	let text = "";
	while (!text.includes("\n")) {
		const { value, done } = await reader.read();
		if (done) break;
		text += decoder.decode(value);
	}
	reader.releaseLock();
	return text.split("\n")[0] ?? "";
}

async function startHost() {
	const proc = Bun.spawn(
		["bun", new URL("./host.ts", import.meta.url).pathname],
		{
			env: {
				...process.env,
				BENCH_DATABASE_URL: DATABASE_URL,
				BENCH_BARNACLE_CONFIG: values.config,
				BENCH_WORKER: values.worker ? "1" : "0",
			},
			stdout: "pipe",
			stderr: "inherit",
		},
	);
	const ready = JSON.parse(await readLine(proc.stdout));
	return { proc, url: `http://127.0.0.1:${ready.port}` };
}

async function runAgents(scenario: Scenario, hostUrl: string) {
	const target =
		scenario.target === "off"
			? "off"
			: scenario.target === "null"
				? `${hostUrl}/null`
				: `${hostUrl}/api/observability`;
	const loops = Math.max(1, Math.round(scenario.loopsPerProc * scale));
	const procs = Array.from({ length: scenario.procs }, () =>
		Bun.spawn(["bun", new URL("./agent.ts", import.meta.url).pathname], {
			env: {
				...process.env,
				BENCH_TARGET: target,
				BENCH_EXPORT_MODE: scenario.exportMode,
				BENCH_LOOPS: String(loops),
				BENCH_CONCURRENCY: String(scenario.concurrency),
				BENCH_MODEL_DELAY_MS: String(MODEL_DELAY_MS),
				BENCH_FLUSH_EACH: scenario.flushEach ? "1" : "0",
			},
			stdout: "pipe",
			stderr: "inherit",
		}),
	);
	const outputs = await Promise.all(
		procs.map(async (p) => {
			const text = await new Response(p.stdout).text();
			const code = await p.exited;
			const last = text.trim().split("\n").at(-1);
			if (code !== 0 || !last)
				throw new Error(`agent exited with ${code}: ${text.slice(0, 500)}`);
			return JSON.parse(last);
		}),
	);
	return outputs;
}

async function observationCount(): Promise<number> {
	const [row] = await q<{ n: string }>(
		"select count(*) as n from barnacle_observations",
	);
	return Number(row?.n ?? 0);
}

/** Waits until every span is stored, or the count stops changing for 5 s. */
async function waitForStorage(expected: number) {
	const start = performance.now();
	let last = -1;
	let stableSince = performance.now();
	while (true) {
		const count = await observationCount();
		if (count >= expected) break;
		if (count !== last) {
			last = count;
			stableSince = performance.now();
		} else if (performance.now() - stableSince > 5000) break;
		await Bun.sleep(100);
	}
	return {
		lagMs: Math.round(performance.now() - start),
		stored: await observationCount(),
	};
}

const round = (n: number) => Math.round(n * 10) / 10;

async function startWorkerProcess() {
	const proc = Bun.spawn(
		["bun", new URL("./worker.ts", import.meta.url).pathname],
		{
			env: { ...process.env, BENCH_DATABASE_URL: DATABASE_URL },
			stdout: "pipe",
			stderr: "inherit",
		},
	);
	const reader = proc.stdout.getReader();
	const decoder = new TextDecoder();
	let text = "";
	while (!text.includes("\n")) {
		const { value, done } = await reader.read();
		if (done) break;
		text += decoder.decode(value);
	}
	return {
		async stop() {
			proc.kill("SIGTERM");
			let rest = "";
			for (;;) {
				const { value, done } = await reader.read();
				if (done) break;
				rest += decoder.decode(value);
			}
			await proc.exited;
			return JSON.parse(rest.trim().split("\n").at(-1) ?? "{}");
		},
	};
}

async function startViewers(hostUrl: string) {
	const proc = Bun.spawn(
		["bun", new URL("./viewer.ts", import.meta.url).pathname],
		{
			env: {
				...process.env,
				BENCH_HOST_URL: hostUrl,
				BENCH_VIEWERS: values.viewers,
				BENCH_DISTINCT: values.distinct ? "1" : "0",
			},
			stdout: "pipe",
			stderr: "inherit",
		},
	);
	const reader = proc.stdout.getReader();
	const decoder = new TextDecoder();
	let text = "";
	while (!text.includes("\n")) {
		const { value, done } = await reader.read();
		if (done) break;
		text += decoder.decode(value);
	}
	return {
		async stop() {
			proc.kill("SIGTERM");
			let rest = "";
			for (;;) {
				const { value, done } = await reader.read();
				if (done) break;
				rest += decoder.decode(value);
			}
			await proc.exited;
			return JSON.parse(rest.trim().split("\n").at(-1) ?? "{}");
		},
	};
}

async function runScenario(scenario: Scenario) {
	await resetDatabase();
	const host = await startHost();
	const worker = values["worker-process"]
		? await startWorkerProcess()
		: undefined;
	try {
		const before = await dbSnapshot();
		await fetch(`${host.url}/stats/reset`);
		const viewers = values.viewers ? await startViewers(host.url) : undefined;
		const agents = await runAgents(scenario, host.url);
		const spansEnded = agents.reduce((n, a) => n + a.spansEnded, 0);
		const storage =
			scenario.target === "barnacle"
				? await waitForStorage(spansEnded)
				: { lagMs: 0, stored: 0 };
		const viewerStats = await viewers?.stop();
		const hostStats = await (await fetch(`${host.url}/stats`)).json();
		const workerStats = await worker?.stop();
		// Closed sessions send their pending table statistics.
		host.proc.kill();
		await host.proc.exited;
		const database =
			scenario.target === "barnacle" ? await dbMetrics(before) : null;
		const loopP50 = agents.map((a) => a.loopMs.p50);
		const loopP95 = agents.map((a) => a.loopMs.p95);
		return {
			scenario: scenario.name,
			agent: {
				procs: scenario.procs,
				loops: agents.reduce((n, a) => n + a.loops, 0),
				spansEnded,
				exportErrors: agents.reduce((n, a) => n + a.exportErrors, 0),
				wallMs: Math.round(Math.max(...agents.map((a) => a.runWallMs))),
				loopP50Ms: round(Math.max(...loopP50)),
				loopP95Ms: round(Math.max(...loopP95)),
				flushP50Ms: agents[0]?.flushMs
					? round(Math.max(...agents.map((a) => a.flushMs.p50)))
					: null,
				flushP95Ms: agents[0]?.flushMs
					? round(Math.max(...agents.map((a) => a.flushMs.p95)))
					: null,
				finalFlushMs: round(Math.max(...agents.map((a) => a.finalFlushMs))),
				cpuMs: Math.round(agents.reduce((n, a) => n + a.totalCpuMs, 0)),
				addedRssMb: Math.max(...agents.map((a) => a.memory.addedRssMb)),
				peakRssMb: Math.max(...agents.map((a) => a.memory.peakRssMb)),
			},
			host: {
				cpuMs: Math.round(hostStats.cpuMs),
				...hostStats.memory,
				ingestRequests: hostStats.ingest.count + hostStats.nullRequests,
				ingestFailures: hostStats.ingest.failures,
				ingestP50Ms: round(hostStats.ingest.p50),
				ingestP95Ms: round(hostStats.ingest.p95),
				ingestMaxMs: round(hostStats.ingest.max),
			},
			worker: workerStats
				? {
						cpuMs: Math.round(workerStats.cpuMs),
						addedRssMb: workerStats.memory.addedRssMb,
					}
				: null,
			viewers: viewerStats ?? null,
			storage: {
				...storage,
				lost: scenario.target === "barnacle" ? spansEnded - storage.stored : 0,
			},
			database,
		};
	} finally {
		host.proc.kill();
		await host.proc.exited;
	}
}

const results = [];
for (const name of values.scenarios.split(",")) {
	const scenario = SCENARIOS[name];
	if (!scenario) throw new Error(`Unknown scenario: ${name}`);
	process.stderr.write(`[${values.variant}] ${name}...\n`);
	const result = await runScenario(scenario);
	results.push(result);
	process.stderr.write(`${JSON.stringify(result)}\n`);
}

const resultFile = new URL(
	`../results/${values.variant}.json`,
	import.meta.url,
);
mkdirSync(new URL("./", resultFile), { recursive: true });
writeFileSync(
	resultFile,
	JSON.stringify(
		{ variant: values.variant, config: JSON.parse(values.config), results },
		null,
		2,
	),
);
await db.end();
