# @barnacle/core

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
