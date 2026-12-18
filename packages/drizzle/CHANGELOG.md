# @barnacle/drizzle

## 0.8.0

### Patch Changes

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
