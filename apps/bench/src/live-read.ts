import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createBarnacle } from "@barnacle/core";
import pg from "pg";
import { summarize } from "./stats.ts";

/**
 * Times live timeline reads on a large traces table: old traces plus a
 * 15-minute window of recent traces at several rates, with and without the
 * `updated_at` index. Each read uses a new service, so no read comes from the
 * live cache. It uses its own database, `bench_live`.
 *
 *   bun src/live-read.ts --history 200000
 */
const { values } = parseArgs({
	options: {
		history: { type: "string", default: "200000" },
		rates: { type: "string", default: "1,20,200" },
		runs: { type: "string", default: "12" },
	},
});

const ADMIN_URL =
	process.env.BENCH_DATABASE_URL ??
	"postgres://postgres:bench@127.0.0.1:55432/bench";
const LIVE_URL = ADMIN_URL.replace(/\/[^/]+$/, "/bench_live");
const RUNS = Number(values.runs);
const WINDOW_S = 15 * 60;

const MIGRATION = readFileSync(
	new URL("../../../packages/core/migrations/postgres.sql", import.meta.url),
	"utf8",
);

const admin = new pg.Pool({ connectionString: ADMIN_URL, max: 1 });
const [exists] = (
	await admin.query("select 1 from pg_database where datname = 'bench_live'")
).rows;
if (!exists) await admin.query("create database bench_live");
await admin.end();

const pool = new pg.Pool({ connectionString: LIVE_URL, max: 8 });
const q = async <T = Record<string, unknown>>(text: string) =>
	(await pool.query(text)).rows as T[];

const iso = (expr: string) =>
	`to_char((${expr}) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** Traces: `count` rows with `updated_at` from `age` ago; ids start at `offset`. */
function traceInsert(count: number, offset: number, age: string) {
	return `
insert into barnacle_traces (id, name, user_id, session_id, environment, tags, metadata, input, output,
  timestamp, end_time, latency_ms, level, observation_count, input_tokens, output_tokens, total_tokens,
  total_cost, created_at, updated_at)
select 't' || i, (array['support-agent','checkout-flow','search','summarize','classify','router'])[1 + (i % 6)],
  'user-' || (i % 2000), 'sess-' || (i / 5), 'production', '["stable"]'::jsonb, '{"tier":"free"}'::jsonb,
  jsonb_build_object('text', array_to_string(array(select md5(random()::text || i) from generate_series(1, 20)), ' ')),
  jsonb_build_object('text', array_to_string(array(select md5(random()::text || i) from generate_series(1, 8)), ' ')),
  u, u, 1500, case when random() < 0.02 then 'ERROR' else 'DEFAULT' end, 15, 4000, 600, 4600, 0.012, u, u
from (select i, ${iso(`now() - ${age}`)} as u from generate_series(${offset + 1}, ${offset + count}) i) s`;
}

/** 15 observations for each recent trace. */
const OBSERVATION_INSERT = (since: string) => `
insert into barnacle_observations (id, trace_id, parent_observation_id, type, name, environment, start_time,
  end_time, level, input_tokens, output_tokens, total_tokens, created_at, updated_at)
select t.id || '-' || k, t.id, case when k = 0 then null else t.id || '-0' end,
  (array['AGENT','GENERATION','TOOL','GENERATION','TOOL','SPAN'])[1 + (k % 6)],
  'step-' || k, 'production', t.timestamp, t.end_time, 'DEFAULT', 300, 40, 340, t.updated_at, t.updated_at
from barnacle_traces t, generate_series(0, 14) k
where t.updated_at > '${since}'`;

type Probe = { name: string; path: string };
const since = () => new Date(Date.now() - 2000).toISOString();
const PROBES: (() => Probe)[] = [
	() => ({ name: "snapshot, by session", path: "" }),
	() => ({ name: "snapshot, by user", path: "groupBy=user" }),
	() => ({ name: "snapshot, by name", path: "groupBy=name" }),
	() => ({ name: "snapshot, errors first", path: "errorsFirst=1" }),
	() => ({ name: "snapshot, q=name:checkout", path: "q=name:checkout" }),
	() => ({ name: "delta (2 s)", path: `since=${since()}` }),
	() => ({
		name: "delta (2 s), 20 keys",
		path: `since=${since()}&${Array.from({ length: 20 }, (_, i) => `keys=sess-${i}`).join("&")}`,
	}),
];

const AUTH = `Basic ${Buffer.from("pk-bench:sk-bench").toString("base64")}`;
const quiet = { info() {}, warn() {}, error: console.error, debug() {} };

async function once(probe: Probe) {
	const barnacle = createBarnacle({
		database: { connection: pool, provider: "pg" },
		config: { apiKey: { publicKey: "pk-bench", secretKey: "sk-bench" } },
		logger: quiet,
	});
	const handler = barnacle.createHandler({ basePath: "" });
	const start = performance.now();
	const res = await handler.handle(
		new Request(`http://bench/api/public/v2/live?${probe.path}`, {
			headers: { authorization: AUTH },
		}),
	);
	const text = await res.text();
	const ms = performance.now() - start;
	if (res.status !== 200)
		throw new Error(`${probe.path}: ${res.status} ${text}`);
	const body = JSON.parse(text);
	return { ms, kb: text.length / 1024, traces: body.traces.length };
}

async function time(make: () => Probe) {
	await once(make());
	const ms: number[] = [];
	let last = { kb: 0, traces: 0 };
	for (let i = 0; i < RUNS; i++) {
		const r = await once(make());
		ms.push(r.ms);
		last = r;
	}
	const s = summarize(ms);
	return {
		p50: Math.round(s.p50 * 10) / 10,
		p95: Math.round(s.p95 * 10) / 10,
		kb: Math.round(last.kb),
		traces: last.traces,
	};
}

const history = Number(values.history);
const results = [];
for (const rate of values.rates.split(",").map(Number)) {
	const recent = rate * WINDOW_S;
	process.stderr.write(
		`[live-read] seeding ${history} old + ${recent} recent traces...\n`,
	);
	const seedStart = performance.now();
	await q("drop schema public cascade; create schema public;");
	await pool.query(MIGRATION);
	await q(
		traceInsert(
			history,
			0,
			"interval '30 days' - random() * interval '29 days'",
		),
	);
	await q(
		traceInsert(recent, history, `random() * interval '${WINDOW_S} seconds'`),
	);
	await q(
		OBSERVATION_INSERT(
			new Date(Date.now() - 2 * WINDOW_S * 1000).toISOString(),
		),
	);
	await q("vacuum analyze");
	process.stderr.write(
		`seeded in ${Math.round(performance.now() - seedStart)} ms\n`,
	);
	for (const index of [true, false]) {
		if (!index)
			await q(
				"drop index barnacle_traces_updated_at_idx; analyze barnacle_traces",
			);
		const probes: Record<string, Awaited<ReturnType<typeof time>>> = {};
		for (const make of PROBES) probes[make().name] = await time(make);
		const row = { ratePerS: rate, recentTraces: recent, index, probes };
		results.push(row);
		process.stderr.write(`${JSON.stringify(row)}\n`);
	}
}
const [size] = await q<{ mb: string }>(
	"select round(pg_relation_size('barnacle_traces') / 1048576.0) as mb",
);

const resultFile = new URL("../results/live/read.json", import.meta.url);
mkdirSync(new URL("./", resultFile), { recursive: true });
writeFileSync(
	resultFile,
	JSON.stringify(
		{ history, runs: RUNS, tracesHeapMb: Number(size?.mb), results },
		null,
		2,
	),
);
await pool.end();
