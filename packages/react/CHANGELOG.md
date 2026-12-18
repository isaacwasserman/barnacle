# @barnacle/react

## 0.8.0

### Minor Changes

- 1092b9c: The portal has a new look: a rack of studio hardware, with brushed-metal panels, keys, knobs, switches, LEDs, and glass displays. A WebGL2 canvas gives the keys, knobs, and switches light and depth; without WebGL2 the portal uses CSS only.

  Breaking for custom styles: the portal root is now `.barnacle-hw`, not `.barnacle`, and you change its colors and fonts with `--hw-*` variables. The `--bn-*` variables no longer change the portal. The `ObservabilityPortal` props do not change.

### Patch Changes

- @barnacle/core@0.8.0

## 0.7.1

### Patch Changes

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

- Updated dependencies [b64d198]
- Updated dependencies [48a0520]
  - @barnacle/core@0.7.0

## 0.6.0

### Minor Changes

- c2ee591: When the MCP server is on, the portal header has a menu button at the right end. Its "Connect MCP" item opens a view with the MCP server URL. The portal reads the URL from `<baseUrl>/.well-known/oauth-protected-resource`; when that answers `404`, the menu button does not show.

### Patch Changes

- @barnacle/core@0.6.0

## 0.5.0

### Minor Changes

- 068e08d: Track cached input tokens and their cost. Ingestion reads cache reads and writes from the OTel GenAI, AI SDK, and OpenInference attributes and stores them as `input_cache_read` and `input_cache_creation`, or as `input_cache_creation_5m` and `input_cache_creation_1h` when the AI SDK's Anthropic provider metadata has the TTL split. `input` now holds only uncached tokens. `ModelPrice` takes `prices` per usage type, as Langfuse model prices do, and `inputPerToken` and `outputPerToken` are optional. A cache type without a price uses the input price. The `observations` metrics view has the measures `cacheReadTokens` and `cacheWriteTokens`. `barnacle.backfillCacheUsage()` applies this to observations stored before. The portal shows cached tokens in the overview and on each observation.
- 9bb2786: Read the tools that are available to an LLM call from `gen_ai.tool.definitions` (OpenTelemetry GenAI), `ai.prompt.tools` (Vercel AI SDK), and `llm.tools.*` (OpenInference). They go into the observation input in the `{ messages, tools }` shape that Langfuse SDKs log. The Pretty view of the input shows a list of the tools above the messages; you can collapse the list, and you can expand each tool to see its schema.

  The portal detail panels are more compact: each input, output, usage, and metadata section can collapse, the Pretty and JSON tabs are icons, and the Copy JSON button is an icon. The Copy JSON button is no longer cut off at the right edge of the trace details panel.

### Patch Changes

- 4d3d822: A long figure value, such as a user id, now wraps on a narrow screen. Before, it went past the right edge of the page.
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

- 4a6e6bf: Publish `@barnacle/react` again. Version 0.3.1 is not on npm because two publish jobs uploaded it at the same time, and npm does not accept that version number again. This release has no code changes from 0.3.1.
  - @barnacle/core@0.3.2

## 0.3.1

### Patch Changes

- 015177c: Update the README: fix the `createBarnacle` example (`logger` placement, ingestion modes, model price regex), add the search syntax and ingestion mode sections, and show new portal screenshots.
- Updated dependencies [015177c]
  - @barnacle/core@0.3.1

## 0.3.0

### Minor Changes

- 0bd535d: Redesign `ObservabilityPortal` with its own pixel style. The portal no longer follows the host app's shadcn theme or the `.dark` class. It has its own dark and light themes: by default it follows the system setting and shows a theme switch, and the new `theme` prop sets the theme from the host.

  - Breaking: the `@barnacle/react/theme.css` and `@barnacle/react/theme-vars.css` exports are removed. Import `@barnacle/react/styles.css` instead.
  - Breaking: the `--bn-type-*` and `--bn-status-*` variables are replaced by a new set of `--bn-*` variables. Set them in a `.barnacle` rule.
  - The stylesheet now includes the Sixtyfour, Atkinson Hyperlegible Next, and Red Hat Mono fonts.
  - The default `title` is now "Barnacle".
  - The traces list has a level filter, and the overview shows a per-trace-name table and errors per day.
  - The trace view shows each tool call on one line with its result below it, renders basic Markdown in messages, shows the output of a generation above its input, and folds earlier chat history.
  - The trace header and the generation panel show the time to first token, labeled "TTFT". Total time is labeled "Duration" in all views.
  - On wide screens, a drag handle sets the width of the trace details panel. The portal saves the width in `localStorage`.
  - The session view, the trace panel, and each observation panel have a "Copy JSON" button that copies the full record from the read API.
  - The trace view works on narrow screens and uses shorter rows for traces with more than 20 observations.
  - The header has a new mark: a barnacle reaching up into a trace. Its colors are the new `--bn-logo-*` variables.
  - The time range is now part of the views that use it (overview, traces, sessions, and users) instead of the header. The range stays the same when you move between views.
  - The `lucide-react` dependency is removed.

- 5cbb7f8: Add aliases. `barnacle.registerAlias({ target, alias, url?, metadata? })` stores a readable name for an id in the new `barnacle_aliases` table. Read API responses return the aliases that match their data, and the portal shows each alias with its target, its metadata on hover, and its URL on click.

### Patch Changes

- 9cba285: The header mark has a taller shell that gets narrower toward the top.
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

- fe69104: Add the Barnacle banner to the README.
- e4023d7: Fix indentation in README code examples.
- Updated dependencies [51462e8]
- Updated dependencies [b05d452]
- Updated dependencies [fe69104]
- Updated dependencies [e4023d7]
  - @barnacle/core@0.2.0
