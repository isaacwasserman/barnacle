# bench

Measures what Barnacle adds to a host application during ingestion.

- `src/agent.ts`: one agent process. It runs AI SDK 7 `generateText` loops with a mock model (20 ms for each call, 4 tool calls, then an answer: 15 spans for each loop). `@ai-sdk/otel` and `@langfuse/otel` export the spans.
- `src/host.ts`: the host application. Barnacle on Postgres behind `Bun.serve`, a null OTLP endpoint, and a stats endpoint (CPU, peak memory, ingest latency).
- `src/worker.ts`: a separate `queue` mode worker process.
- `src/run.ts`: resets the database, runs the scenarios, and writes `results/<variant>.json` (not committed). It records agent latency and CPU, host CPU and memory, lost spans, and Postgres statements, execution time, WAL bytes, and container CPU (`pg_stat_statements`, cgroup `cpu.stat`). It also checks that each trace's totals match its observations.
- `src/report.ts`: prints the results as Markdown tables.
- `src/read.ts`: seeds a large traces table in a separate `bench_read` database and times the read API with each index from `setup/`.
- `src/viewer.ts`: live timeline viewers (`poll:<n>` or `sse:<n>`) that `run.ts --viewers` keeps open during a scenario.
- `src/live-read.ts`: seeds old traces plus a 15-minute live window at several rates in a separate `bench_live` database, and times live reads with and without the `updated_at` index.
- `setup/*.sql`: Postgres changes to measure. `run.ts --setup a,b` runs `setup/a.sql` and `setup/b.sql` after the migration.

## Run

```sh
podman run -d --name barnacle-bench-pg -e POSTGRES_PASSWORD=bench -e POSTGRES_DB=bench \
  -p 55432:5432 --cpus 2 --memory 2g docker.io/library/postgres:17 \
  -c shared_preload_libraries=pg_stat_statements -c pg_stat_statements.track=all

bun run bench -- --variant inline
bun run bench -- --variant buffer --config '{"ingestion":{"mode":"buffer"}}'
bun run bench -- --variant queue --worker --config '{"ingestion":{"mode":"queue"}}'
bun run bench -- --variant queue-process --worker-process --config '{"ingestion":{"mode":"queue"}}'
bun src/report.ts

# Postgres changes (results in results/pg-tuning/)
bun src/run.ts --variant pg-tuning/2-fillfactor --scenarios batched,immediate,serverless --setup fillfactor
bun src/read.ts --traces 200000 --seed   # omit --seed to reuse the seeded table

# Live timeline (results in results/live/)
bun src/run.ts --variant live/sse-10 --scenarios batched --scale 3 --viewers sse:10
bun src/run.ts --variant live/poll-10-distinct --scenarios batched --scale 3 --viewers poll:10 --distinct
bun src/live-read.ts --history 200000
```

## Scenarios

| Scenario | Export | Load |
| --- | --- | --- |
| `off` | no telemetry | 1000 loops, 20 at a time |
| `sdk-null` | batched, to the null endpoint | same |
| `sdk-null-immediate` | one request for each span, to the null endpoint | same |
| `batched` | batched (SDK default), to Barnacle | same, about 2800 spans/s |
| `immediate` | one request for each span, to Barnacle | same |
| `serverless` | one request for each span, and a flush at the end of each loop | 4 processes, 1 loop at a time, 100 loops each |

`--scale 0.1` runs a tenth of the loops.
