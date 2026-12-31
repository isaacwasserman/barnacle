# @barnacle/drizzle

## 0.9.2

### Patch Changes

- 65699d6: On Postgres and MySQL, keys inside JSON values stay as they were sent. Before, reads changed `input_cache_read` to `inputCacheRead`, so `queue` mode lost cached tokens and their cost. If your code reads the changed keys from the API, use the original keys.
- Updated dependencies [65699d6]
  - @barnacle/core@0.9.2

## 0.9.1

### Patch Changes

- 8c59554: Show the hardware UI in the README.
- Updated dependencies [8c59554]
  - @barnacle/core@0.9.1

## 0.9.0

### Patch Changes

- Updated dependencies [1cee0e9]
- Updated dependencies [11acc24]
  - @barnacle/core@0.9.0

## 0.8.0

### Minor Changes

- 47c1992: New live timeline endpoints: `GET /api/public/v2/live` (a snapshot, or the changes after a cursor) and `GET /api/public/v2/live/stream` (server-sent events). Configure them with `config.live`, or turn them off with `live: false`. The server reads the database at most once per `intervalMs` for each filter, however many viewers there are. Each live trace has `ended`: `true` when its root span has arrived. With `from` and `to`, `GET /api/public/v2/live` returns a snapshot of a time range in the past, at most `windowMs` long. Each live response has `aliases`: those of its row keys and of its traces' names, users and sessions.

  New `config.reads` limits for the read API, MCP and the live timeline: at most `maxConnections` read queries at a time in each process (default 4), and a statement timeout on Postgres and MySQL (`statementTimeoutMs`, default 10 000 ms). Ingestion has no limit.

  New `config.limits` size limits: a request body limit on every endpoint but ingestion (413), a size limit on each stored value and string at ingestion (a larger value becomes `{"barnacle.cut": {bytes, preview}}`), count limits on the observations of a trace and the traces of a session, and a response size limit. Trace detail gets `observationsTruncated` and session detail gets `tracesTruncated`. Session stats now count all traces of the session, not only the first 500.

  Needs a migration: a new index on `barnacle_traces (updated_at)`. On MySQL, `updated_at` also changes to `varchar(255)`. See "Upgrading to the live timeline" in the README.

### Patch Changes

- Updated dependencies [47c1992]
- Updated dependencies [abd1970]
- Updated dependencies [57f65be]
- Updated dependencies [363342d]
  - @barnacle/core@0.8.0

## 0.7.1

### Patch Changes

- 141ed06: Depend on futonic 0.4.2. The OAuth consent page now shows each scope one time.
- Updated dependencies [141ed06]
  - @barnacle/core@0.7.1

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
- Updated dependencies [b64d198]
- Updated dependencies [48a0520]
  - @barnacle/core@0.7.0

## 0.6.0

### Patch Changes

- @barnacle/core@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [068e08d]
- Updated dependencies [fdaa9f1]
- Updated dependencies [14e9a09]
- Updated dependencies [9bb2786]
  - @barnacle/core@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [f677e5f]
- Updated dependencies [3eb5bdb]
  - @barnacle/core@0.4.0

## 0.3.2

### Patch Changes

- @barnacle/core@0.3.2

## 0.3.1

### Patch Changes

- 015177c: Update the README: fix the `createBarnacle` example (`logger` placement, ingestion modes, model price regex), add the search syntax and ingestion mode sections, and show new portal screenshots.
- Updated dependencies [015177c]
  - @barnacle/core@0.3.1

## 0.3.0

### Patch Changes

- Updated dependencies [0bd535d]
- Updated dependencies [9e8a6ca]
- Updated dependencies [5cbb7f8]
  - @barnacle/core@0.3.0

## 0.2.1

### Patch Changes

- Updated dependencies [13131d6]
  - @barnacle/core@0.2.1

## 0.1.1

### Patch Changes

- 51462e8: Update `futonic` to 0.3.0.
- fe69104: Add the Barnacle banner to the README.
- e4023d7: Fix indentation in README code examples.
- Updated dependencies [51462e8]
- Updated dependencies [b05d452]
- Updated dependencies [fe69104]
- Updated dependencies [e4023d7]
  - @barnacle/core@0.2.0
