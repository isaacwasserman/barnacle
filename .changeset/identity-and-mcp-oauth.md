---
"@barnacle/core": minor
"@barnacle/drizzle": minor
"@barnacle/react": minor
---

Barnacle no longer depends on better-auth, and it is now the OAuth server for its MCP clients.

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
