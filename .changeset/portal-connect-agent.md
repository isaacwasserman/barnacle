---
"@barnacle/react": minor
---

When the MCP server is on, the portal header has a menu button at the right end. Its "Connect MCP" item opens a view with the MCP server URL. The portal reads the URL from `<baseUrl>/.well-known/oauth-protected-resource`; when that answers `404`, the menu button does not show.
