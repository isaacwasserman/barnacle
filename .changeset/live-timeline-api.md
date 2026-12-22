---
"@barnacle/core": minor
"@barnacle/drizzle": minor
---

New live timeline endpoints: `GET /api/public/v2/live` (a snapshot, or the changes after a cursor) and `GET /api/public/v2/live/stream` (server-sent events). Configure them with `config.live`, or turn them off with `live: false`. The server reads the database at most once per `intervalMs` for each filter, however many viewers there are. Each live trace has `ended`: `true` when its root span has arrived. With `from` and `to`, `GET /api/public/v2/live` returns a snapshot of a time range in the past, at most `windowMs` long. Each live response has `aliases`: those of its row keys and of its traces' names, users and sessions.

New `config.reads` limits for the read API, MCP and the live timeline: at most `maxConnections` read queries at a time in each process (default 4), and a statement timeout on Postgres and MySQL (`statementTimeoutMs`, default 10 000 ms). Ingestion has no limit.

New `config.limits` size limits: a request body limit on every endpoint but ingestion (413), a size limit on each stored value and string at ingestion (a larger value becomes `{"barnacle.cut": {bytes, preview}}`), count limits on the observations of a trace and the traces of a session, and a response size limit. Trace detail gets `observationsTruncated` and session detail gets `tracesTruncated`. Session stats now count all traces of the session, not only the first 500.

Needs a migration: a new index on `barnacle_traces (updated_at)`. On MySQL, `updated_at` also changes to `varchar(255)`. See "Upgrading to the live timeline" in the README.
