import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createBarnacle } from "@barnacle/core";
import pg from "pg";
import { summarize } from "./stats.ts";

/**
 * Times read API requests on a large traces table, with and without each
 * Postgres change from `setup/`. It uses its own database (`bench_read`),
 * because `run.ts` drops the `bench` schema on each scenario.
 *
 *   bun src/read.ts --traces 200000 --seed
 */
const { values } = parseArgs({
	options: {
		traces: { type: "string", default: "200000" },
		seed: { type: "boolean", default: false },
		runs: { type: "string", default: "15" },
	},
});

const ADMIN_URL =
	process.env.BENCH_DATABASE_URL ??
	"postgres://postgres:bench@127.0.0.1:55432/bench";
const READ_URL = ADMIN_URL.replace(/\/[^/]+$/, "/bench_read");
const RUNS = Number(values.runs);

const MIGRATION = readFileSync(
	new URL("../../../packages/core/migrations/postgres.sql", import.meta.url),
	"utf8",
);
const setupSql = (name: string) =>
	readFileSync(new URL(`../setup/${name}.sql`, import.meta.url), "utf8");

const admin = new pg.Pool({ connectionString: ADMIN_URL, max: 1 });
const [exists] = (
	await admin.query("select 1 from pg_database where datname = 'bench_read'")
).rows;
if (!exists) await admin.query("create database bench_read");
await admin.end();

const pool = new pg.Pool({ connectionString: READ_URL, max: 4 });
const q = async <T = Record<string, unknown>>(text: string) =>
	(await pool.query(text)).rows as T[];

/** Random text from a word list, so it compresses like prose, not like a repeated string. */
const SEED_SQL = `
drop schema public cascade;
create schema public;
${MIGRATION}
create or replace function bench_words(n int, extra text) returns text language sql volatile as $$
  select array_to_string(array(
    select (array['the','customer','order','account','please','help','with','my','payment','shipping',
      'delivery','address','refund','return','product','question','support','agent','tool','search',
      'result','article','policy','update','status','tracking','number','email','password','reset',
      'billing','plan','upgrade','downgrade','cancel','subscription','warranty','repair','exchange',
      'size','color','stock','price','discount','coupon','code','store','location','hours','phone',
      'thanks','hello','issue','problem','error','message','screen','login','mobile','app','website',
      'card','bank','transfer','receipt','total','tax','fee','late','early','today','tomorrow','week',
      'month','year','time','date','name','first','last','new','old','good','bad','fast','slow'])
      [1 + floor(random() * 88)::int]
    from generate_series(1, n)), ' ') || extra
$$;
insert into barnacle_traces
select
  gen_random_uuid()::text,
  case when r1 < 0.001 then 'refund-escalation'
    else (array['support-agent','checkout-flow','search','summarize','classify','router'])[1 + (i % 6)] end,
  'user-' || (i % 20000),
  'sess-' || (i / 5),
  'production', null, null,
  case when r2 < 0.002 then '["vip","beta"]'::jsonb when r2 < 0.05 then '["beta"]'::jsonb else '["stable"]'::jsonb end,
  jsonb_build_object('region', (array['us','eu','ap'])[1 + (i % 3)], 'tier', 'free'),
  jsonb_build_object('messages', jsonb_build_array(
    jsonb_build_object('role', 'system', 'content', bench_words(150, '')),
    jsonb_build_object('role', 'user', 'content', bench_words(220,
      case when r3 < 0.001 then ' chargeback' when r3 < 0.1 then ' invoice' else '' end)))),
  jsonb_build_object('role', 'assistant', 'content', bench_words(140, '')),
  ts, ts, 1500, 'DEFAULT', 15, 4000, 600, 4600, 0.012, ts, ts
from (
  select i, random() as r1, random() as r2, random() as r3,
    to_char((timestamp '2026-12-01' - random() * interval '60 days'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ts
  from generate_series(1, ${Number(values.traces)}) as i
) s;
`;

type Probe = {
	name: string;
	/** A read API path, or raw SQL for a change that needs new query code. */
	path?: string;
	sql?: string;
};

const PROBES: Probe[] = [
	{ name: "list page 1", path: "/api/public/v2/traces" },
	{ name: "list page 200", path: "/api/public/v2/traces?page=200" },
	{
		name: "list last 24h",
		path: "/api/public/v2/traces?fromTimestamp=2026-11-30T00:00:00Z",
	},
	{
		name: "free text, rare (refund-esc)",
		path: "/api/public/v2/traces?q=refund-esc",
	},
	{ name: "free text, user id", path: "/api/public/v2/traces?q=user-1234" },
	{ name: "name:, rare", path: "/api/public/v2/traces?q=name:escalation" },
	{ name: "name:, common", path: "/api/public/v2/traces?q=name:checkout" },
	{ name: "input:, rare", path: "/api/public/v2/traces?q=input:chargeback" },
	{ name: "input:, common", path: "/api/public/v2/traces?q=input:invoice" },
	{ name: "tags=vip (LIKE, today)", path: "/api/public/v2/traces?tags=vip" },
	{
		name: "tags=vip (@>, new code), rows",
		sql: `select * from barnacle_traces where tags @> '["vip"]' order by timestamp desc, id limit 50`,
	},
	{
		name: "tags=vip (@>, new code), count",
		sql: `select count(*) from barnacle_traces where tags @> '["vip"]'`,
	},
];

/** The `input:` probes take seconds each; only the input index can change them. */
const isInputProbe = (probe: Probe) => probe.name.startsWith("input:");
const VARIANTS: { name: string; setup: string[]; inputProbes: boolean }[] = [
	{ name: "baseline", setup: [], inputProbes: true },
	{ name: "ts-id-index", setup: ["ts-id-index"], inputProbes: false },
	{ name: "trgm-search", setup: ["trgm-search"], inputProbes: false },
	{ name: "trgm-input", setup: ["trgm-input"], inputProbes: true },
	{ name: "tags-gin", setup: ["tags-gin"], inputProbes: false },
];

const barnacle = createBarnacle({
	database: { connection: pool, provider: "pg" },
	config: {
		auth: { api: { getSession: async () => null } },
		apiKey: { publicKey: "pk-bench", secretKey: "sk-bench" },
	},
	logger: { info() {}, warn() {}, error: console.error, debug() {} },
});
const handler = barnacle.createHandler({ basePath: "" });
const AUTH = `Basic ${Buffer.from("pk-bench:sk-bench").toString("base64")}`;

async function once(probe: Probe): Promise<number> {
	const start = performance.now();
	if (probe.sql) await pool.query(probe.sql);
	else {
		const res = await handler.handle(
			new Request(`http://bench${probe.path}`, {
				headers: { authorization: AUTH },
			}),
		);
		if (res.status !== 200)
			throw new Error(`${probe.path}: ${res.status} ${await res.text()}`);
		await res.arrayBuffer();
	}
	return performance.now() - start;
}

/** Runs a probe `RUNS` times, or fewer when it is slow: at least 3 runs or 5 s. */
async function time(probe: Probe) {
	const warm = await once(probe);
	if (warm < 1000) await once(probe);
	const ms: number[] = [];
	const start = performance.now();
	while (
		ms.length < RUNS &&
		(ms.length < 3 || performance.now() - start < 5000)
	)
		ms.push(await once(probe));
	const s = summarize(ms);
	return {
		runs: ms.length,
		p50: Math.round(s.p50 * 10) / 10,
		p95: Math.round(s.p95 * 10) / 10,
	};
}

const INDEXES = `select indexrelname as name, pg_relation_size(indexrelid) as bytes
  from pg_stat_user_indexes where relname = 'barnacle_traces'`;

if (values.seed) {
	process.stderr.write(`seeding ${values.traces} traces...\n`);
	const start = performance.now();
	await pool.query(SEED_SQL);
	await q("vacuum analyze barnacle_traces");
	process.stderr.write(
		`seeded in ${Math.round(performance.now() - start)} ms\n`,
	);
}

const MIGRATION_INDEXES = [
	"barnacle_traces_pkey",
	"barnacle_traces_timestamp_idx",
	"barnacle_traces_session_id_idx",
	"barnacle_traces_user_id_idx",
];
// A run that was stopped can leave a variant's indexes behind.
for (const row of await q<{ name: string }>(INDEXES))
	if (!MIGRATION_INDEXES.includes(row.name))
		await q(`drop index "${row.name}"`);
await q(
	"create index if not exists barnacle_traces_timestamp_idx on barnacle_traces (timestamp)",
);
const baseIndexes = new Set(MIGRATION_INDEXES);
const results = [];
for (const variant of VARIANTS) {
	process.stderr.write(`[read] ${variant.name}...\n`);
	const buildStart = performance.now();
	for (const name of variant.setup) await pool.query(setupSql(name));
	const buildMs = Math.round(performance.now() - buildStart);
	await q("analyze barnacle_traces");
	const indexes = (await q<{ name: string; bytes: string }>(INDEXES))
		.filter((row) => !baseIndexes.has(row.name))
		.map((row) => ({
			name: row.name,
			mb: Math.round(Number(row.bytes) / 1048576),
		}));
	const probes: Record<string, Awaited<ReturnType<typeof time>>> = {};
	for (const probe of PROBES)
		if (variant.inputProbes || !isInputProbe(probe))
			probes[probe.name] = await time(probe);
	results.push({ variant: variant.name, buildMs, indexes, probes });
	process.stderr.write(`${JSON.stringify(results.at(-1))}\n`);
	// Each variant starts from the base table, so only one change is measured.
	if (variant.setup.includes("ts-id-index"))
		await q(
			"drop index barnacle_traces_timestamp_id_idx; create index barnacle_traces_timestamp_idx on barnacle_traces (timestamp)",
		);
	for (const row of await q<{ name: string }>(INDEXES))
		if (!baseIndexes.has(row.name)) await q(`drop index "${row.name}"`);
}

/**
 * lz4 against the default pglz: a copy of the table whose JSON values are
 * written again (a plain INSERT … SELECT keeps the old compression).
 */
async function compression() {
	process.stderr.write("[read] lz4...\n");
	await q("drop table if exists bench_lz4");
	await q("create table bench_lz4 (like barnacle_traces including defaults)");
	await q(
		"alter table bench_lz4 alter column input set compression lz4, alter column output set compression lz4",
	);
	await q(`insert into bench_lz4 select id, name, user_id, session_id, environment, release, version, tags, metadata,
		input::text::jsonb, output::text::jsonb, timestamp, end_time, latency_ms, level, observation_count,
		input_tokens, output_tokens, total_tokens, total_cost, created_at, updated_at from barnacle_traces`);
	await q("vacuum analyze bench_lz4");
	const scan = (table: string) => ({
		name: table,
		sql: `select count(*) from ${table} where lower(cast(input as text)) like '%chargeback%'`,
	});
	const sizes = await q<{ table: string; mb: string }>(
		`select relname as table, round(pg_total_relation_size(oid) / 1048576.0) as mb
		 from pg_class where relname in ('barnacle_traces', 'bench_lz4')`,
	);
	const out = {
		sizesMb: Object.fromEntries(sizes.map((s) => [s.table, Number(s.mb)])),
		inputScanPglz: await time(scan("barnacle_traces")),
		inputScanLz4: await time(scan("bench_lz4")),
	};
	await q("drop table bench_lz4");
	return out;
}

const lz4 = await compression();
process.stderr.write(`${JSON.stringify(lz4)}\n`);

const resultFile = new URL("../results/pg-tuning/read.json", import.meta.url);
mkdirSync(new URL("./", resultFile), { recursive: true });
writeFileSync(
	resultFile,
	JSON.stringify(
		{ traces: Number(values.traces), runs: RUNS, results, lz4 },
		null,
		2,
	),
);
await pool.end();
