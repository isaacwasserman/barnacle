# @barnacle/core

## 0.9.2

### Patch Changes

- 65699d6: On Postgres and MySQL, keys inside JSON values stay as they were sent. Before, reads changed `input_cache_read` to `inputCacheRead`, so `queue` mode lost cached tokens and their cost. If your code reads the changed keys from the API, use the original keys.

## 0.9.1

### Patch Changes

- 8c59554: Show the hardware UI in the README.

## 0.9.0

### Minor Changes

- 1cee0e9: A `modelPrices` entry can have a `cost` function, for pricing that a price per token cannot express, such as a higher price for long prompts. The new `priceUsage` export prices a usage from a price map. Cache writes with any TTL, such as `input_cache_creation_330s`, now count as input tokens.
- 11acc24: Removed `backfillCacheUsage()`. If you still have observations from before Barnacle read cache usage, run it on the earlier version before you upgrade.

## 0.8.0

### Minor Changes

- 47c1992: New live timeline endpoints: `GET /api/public/v2/live` (a snapshot, or the changes after a cursor) and `GET /api/public/v2/live/stream` (server-sent events). Configure them with `config.live`, or turn them off with `live: false`. The server reads the database at most once per `intervalMs` for each filter, however many viewers there are. Each live trace has `ended`: `true` when its root span has arrived. With `from` and `to`, `GET /api/public/v2/live` returns a snapshot of a time range in the past, at most `windowMs` long. Each live response has `aliases`: those of its row keys and of its traces' names, users and sessions.

  New `config.reads` limits for the read API, MCP and the live timeline: at most `maxConnections` read queries at a time in each process (default 4), and a statement timeout on Postgres and MySQL (`statementTimeoutMs`, default 10 000 ms). Ingestion has no limit.

  New `config.limits` size limits: a request body limit on every endpoint but ingestion (413), a size limit on each stored value and string at ingestion (a larger value becomes `{"barnacle.cut": {bytes, preview}}`), count limits on the observations of a trace and the traces of a session, and a response size limit. Trace detail gets `observationsTruncated` and session detail gets `tracesTruncated`. Session stats now count all traces of the session, not only the first 500.

  Needs a migration: a new index on `barnacle_traces (updated_at)`. On MySQL, `updated_at` also changes to `varchar(255)`. See "Upgrading to the live timeline" in the README.

- abd1970: The portal shows scores and user feedback. A new Scores section lists every score, newest first, with a filter by name, and opens the trace, observation, or session of a score. Each score shows as its name and its value: True or False, a number, or a chip for a category. The traces list shows each trace's scores. Trace and session pages show their scores in a Scores screen below the summary, one line for each score with its value, its comment, and the observation it is on; a click on a comment shows all of it with the score's time, source, and metadata. An observation's inspector lists its scores, and each turn of a session shows its trace's scores in its title bar. `@barnacle/core/client` exports the `Score` type. Keys on a glass display, such as Copy JSON, the Pretty and JSON keys, and the fold keys of the timeline, are flat lit patches, not 3D keys.
- 57f65be: Add `GET /api/public/export/traces`: a streamed JSON file of the traces that the trace list filters select, each with its observations. The new `limits.maxExportBytes` (default 1 GiB) limits its size.
- 363342d: Add user feedback through Langfuse's scores API: `POST /api/public/scores` (a batch or one score), `GET /api/public/v3/scores`, and `DELETE /api/public/scores/{id}`. A score is on a trace, an observation, or a session. `deleteTracesBefore` also deletes the scores of the deleted traces.

  Run the migration again (or regenerate the Drizzle schema) to create the new `barnacle_scores` table.

## 0.7.1

### Patch Changes

- 141ed06: Depend on futonic 0.4.2. The OAuth consent page now shows each scope one time.

## 0.7.0

### Minor Changes

- 48a0520: Barnacle no longer depends on better-auth, and it is now the OAuth server for its MCP clients.

  - `createBarnacle` takes an `identity` provider and a `baseUrl` (the public URL of the mount). `@barnacle/core/identity` exports `betterAuth` and `session`, and `@barnacle/core/oidc` exports `oidc` for a remote OpenID Connect host. Without `identity`, only the key pair can read.
  - `canAccess(identity)` gets `{ subject, email?, name?, claims }`. It decides access for the portal and for MCP.
  - MCP clients register with Barnacle, the user signs in through `identity` and allows the client on a consent page, and Barnacle issues the access token. `canAccess` runs again at each token refresh.
  - `GET <basePath>/signin` sends the browser to the host's sign-in page. The portal links to it when the user is not signed in.
  - `createHandler()` takes its base path from `baseUrl`.

  Breaking changes:

  - `config.auth` is removed. Pass `identity: betterAuth(auth, { signInUrl })`.
  - `canAccess(user, { session })` is now `canAccess(identity)`. For better-auth, the user's fields are in `identity.claims`.
  - `mcp.authorizationServers`, `mcp.scopes` and `mcp.verifyToken` are removed. Set `mcp: { secret }` and `baseUrl`.
  - Two new tables, `barnacle_oauth_records` and `barnacle_oauth_identities`. Run the new part of the SQL migration, or generate a Drizzle migration.
  - The protected resource metadata moved to `<basePath>/.well-known/oauth-protected-resource/mcp`.
  - The types `AuthLike`, `AuthUser`, `AuthSession`, `CanAccessContext`, `SessionUser` and `SessionRecord` are removed.
  - `@barnacle/core` now depends on `oidc-provider`, which runs on Node only.

### Patch Changes

- b64d198: Depend on futonic 0.4.1.

## 0.6.0

## 0.5.0

### Minor Changes

- 068e08d: Track cached input tokens and their cost. Ingestion reads cache reads and writes from the OTel GenAI, AI SDK, and OpenInference attributes and stores them as `input_cache_read` and `input_cache_creation`, or as `input_cache_creation_5m` and `input_cache_creation_1h` when the AI SDK's Anthropic provider metadata has the TTL split. `input` now holds only uncached tokens. `ModelPrice` takes `prices` per usage type, as Langfuse model prices do, and `inputPerToken` and `outputPerToken` are optional. A cache type without a price uses the input price. The `observations` metrics view has the measures `cacheReadTokens` and `cacheWriteTokens`. `barnacle.backfillCacheUsage()` applies this to observations stored before. The portal shows cached tokens in the overview and on each observation.
- fdaa9f1: The MCP server requires user OAuth access tokens and no longer accepts the key pair. Turn it on with the new `mcp` config: `authorizationServers`, optional `scopes`, and `verifyToken`, which checks a token from your authorization server and returns its user. Without `mcp`, `<basePath>/mcp` answers `404`. Barnacle serves the OAuth protected resource metadata (RFC 9728) at `<basePath>/.well-known/oauth-protected-resource`. The token's user must pass `canAccess`, which gets `session: undefined` for an MCP request, so the type of `session` is now `AuthSession | undefined`.
- 14e9a09: A trace's level now comes only from its root observations. A failed child, such as a tool call, no longer marks the full trace as ERROR. Traces stored before this change keep their level.
- 9bb2786: Read the tools that are available to an LLM call from `gen_ai.tool.definitions` (OpenTelemetry GenAI), `ai.prompt.tools` (Vercel AI SDK), and `llm.tools.*` (OpenInference). They go into the observation input in the `{ messages, tools }` shape that Langfuse SDKs log. The Pretty view of the input shows a list of the tools above the messages; you can collapse the list, and you can expand each tool to see its schema.

  The portal detail panels are more compact: each input, output, usage, and metadata section can collapse, the Pretty and JSON tabs are icons, and the Copy JSON button is an icon. The Copy JSON button is no longer cut off at the right edge of the trace details panel.

## 0.4.0

### Minor Changes

- f677e5f: `canAccess` now gets the full better-auth user (including `emailVerified`, `image`, timestamps, and the host's additional fields) and a second argument `{ session }`. Barnacle infers both types from the `auth` instance. Callbacks such as `({ email }) => ...` continue to work.
- 3eb5bdb: Postgres: ingestion commits with `synchronous_commit = off`, which makes each write about 5x faster. Tag filters use `@>`. The new optional `migrations/postgres-search-indexes.sql` adds trigram and GIN indexes for trace search and tag filters.

## 0.3.2

## 0.3.1

### Patch Changes

- 015177c: Update the README: fix the `createBarnacle` example (`logger` placement, ingestion modes, model price regex), add the search syntax and ingestion mode sections, and show new portal screenshots.

## 0.3.0

### Minor Changes

- 5cbb7f8: Add aliases. `barnacle.registerAlias({ target, alias, url?, metadata? })` stores a readable name for an id in the new `barnacle_aliases` table. Read API responses return the aliases that match their data, and the portal shows each alias with its target, its metadata on hover, and its URL on click.

### Patch Changes

- 0bd535d: Read more OpenTelemetry GenAI attributes from the Vercel AI SDK: `gen_ai.system_instructions` becomes a system message at the start of the input, `gen_ai.tool.call.arguments` and `gen_ai.tool.call.result` become the input and output of tool observations, and `gen_ai.client.operation.time_to_first_chunk` sets the time to first token.
- 9e8a6ca: Find the aliases of a trace or session with one indexed lookup of its tokens, not a text scan for each alias. A detail page now takes milliseconds with any number of aliases. A target must be a whole token (letters, digits, `_.@-`) or a whole string value, and at most 255 characters. Blobs (strings of 1 KB or more with no whitespace) and text after the first 64 KB of a string are not searched.

## 0.2.1

### Patch Changes

- 13131d6: Release all `@barnacle/*` packages with the same version.

## 0.2.0

### Minor Changes

- b05d452: Add `createInProcessSpanExporter` in `@barnacle/core/otel`. It is an OpenTelemetry span exporter that gives spans to the Barnacle handler in the same process, without a network request.

### Patch Changes

- 51462e8: Update `futonic` to 0.3.0.
- fe69104: Add the Barnacle banner to the README.
- e4023d7: Fix indentation in README code examples.
