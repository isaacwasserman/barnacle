---
"@barnacle/core": minor
---

The MCP server requires user OAuth access tokens and no longer accepts the key pair. Turn it on with the new `mcp` config: `authorizationServers`, optional `scopes`, and `verifyToken`, which checks a token from your authorization server and returns its user. Without `mcp`, `<basePath>/mcp` answers `404`. Barnacle serves the OAuth protected resource metadata (RFC 9728) at `<basePath>/.well-known/oauth-protected-resource`. The token's user must pass `canAccess`, which gets `session: undefined` for an MCP request, so the type of `session` is now `AuthSession | undefined`.
