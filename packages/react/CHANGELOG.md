# @barnacle/react

## 0.9.2

### Patch Changes

- Updated dependencies [65699d6]
  - @barnacle/core@0.9.2

## 0.9.1

### Patch Changes

- 8c59554: Show the hardware UI in the README.
- Updated dependencies [8c59554]
  - @barnacle/core@0.9.1

## 0.9.0

### Patch Changes

- 97c084b: The seven-segment displays no longer show `!` before a value when the segment font does not load.
- Updated dependencies [1cee0e9]
- Updated dependencies [11acc24]
  - @barnacle/core@0.9.0

## 0.8.0

### Minor Changes

- 1092b9c: The portal has a new look: a rack of studio hardware, with brushed-metal panels, keys, knobs, switches, LEDs, and glass displays. A WebGL2 canvas gives the keys, knobs, and switches light and depth; without WebGL2 the portal uses CSS only.

  Breaking for custom styles: the portal root is now `.barnacle-hw`, not `.barnacle`, and you change its colors and fonts with `--hw-*` variables. The `--bn-*` variables no longer change the portal. The `ObservabilityPortal` props do not change.

- 47c1992: New **Timeline** section in the portal (`#/timeline`): by default a live timeline of incoming traces that scrolls, with one row for each session, user, or trace name. Rows unfold to show the observations of each trace directly under it, and observations unfold one level at a time. A click on a row, trace, or observation shows a small copy of its page (a dense summary, the trace's tracks with an inspector, or the session's traces), as a popover or, on a phone, a drawer, with a key that opens the page in a new tab. The trace page's tracks and summary, and the session summary, have a compact form for it. The name column has a drag handle to change its width. It has a filter, sticky or newest rows, errors first, pins, and a count of the active rows. It streams over SSE or polls, as `config.live.transport` says, and it stops its requests when the page is hidden. Zoom with a fader or a pinch toward the point under it; drag or scroll sideways to look back in time. **Go to** centers the timeline on any date and time, and before the live window it shows history. Traces stay open up to the now line until their root span arrives. Row names, trace names, and preview titles show their aliases. An alias target now matches only a whole id, so `user-1` no longer shows its alias inside `user-10`. The Range knob moved from the header into the filter row of each section (the Totals panel on the Overview), and the Timeline has none. The Environment selector shows only when there are two or more environments. The Level keys have their label beside them. Also, on a phone the theme switch sits beside the nameplate. Observation tracks, live and in the trace view, show an icon for each observation type. On narrow screens, panels have no rack ears. New `--hw-name-0` to `--hw-name-7` variables set the trace name colors.
- abd1970: The portal shows scores and user feedback. A new Scores section lists every score, newest first, with a filter by name, and opens the trace, observation, or session of a score. Each score shows as its name and its value: True or False, a number, or a chip for a category. The traces list shows each trace's scores. Trace and session pages show their scores in a Scores screen below the summary, one line for each score with its value, its comment, and the observation it is on; a click on a comment shows all of it with the score's time, source, and metadata. An observation's inspector lists its scores, and each turn of a session shows its trace's scores in its title bar. `@barnacle/core/client` exports the `Score` type. Keys on a glass display, such as Copy JSON, the Pretty and JSON keys, and the fold keys of the timeline, are flat lit patches, not 3D keys.
- 57f65be: The traces view has an export key beside the trace count. It downloads the traces of the current search, level, time range and environment as one JSON file.

### Patch Changes

- d4de57c: Redesign the chat messages in the portal's Input and Output views:

  - User messages are boxes on the right. Assistant messages are plain text on the left.
  - The system prompt shows three lines until you open it. The tool list is closed and shows one summary line.
  - Each tool call and its result are one framed unit, with the result below the call. Tool errors are red.
  - Reasoning parts (OpenTelemetry GenAI, AI SDK, Anthropic `thinking` and `redacted_thinking`, OpenAI `summary`, and `reasoning_content`) show as dim text. When the provider does not send the text, they show "Reasoning not shown". Before, they showed as raw JSON.

- 92c8db0: Give the portal's list pages (traces, sessions, users, scores) one shared design:

  - The column labels are engraved on the panel above the screen. On the traces list a label sorts the list, and you can drag the edge of a column to resize it. The widths are kept in the browser.
  - Each row has a lamp at its left: red for an error, amber for a warning.
  - Rows are two lines high. The time column shows the clock time, with the full date in its tooltip.
  - The count of results is the last item on the filter row, with the export key next to it. The Level keys are gone: type `level:ERROR` in the search.
  - The LED meters in the list columns are gone.
  - The pager and the empty state use the same blue LCDs as the rest of the page. An empty list shows its message on the screen itself.

- e2b2871: Refine the hardware skin so that all parts follow one style:

  - The Overview **Totals** panel has a vintage VU meter for the error rate, in place of the error percentage under **Errors**.
  - The light theme is brushed silver. In it, glass displays (tables, timelines, the inspector) stay dark, as the LCDs do.
  - Tags are square legend tabs in the panel font, not rounded pills. The MCP page text sits on the endpoint display.
  - The main unit of each page is held by rack ears. Units that share a row share one pair of ears. Secondary panels and status panels are held by screws and line up between the ears.
  - All parts take their light from the top left and cast their shadows down and to the right, in CSS and in the WebGL light rig.
  - Lamps follow one rule. A lamp in a latched key is amber. A status lamp is green for OK or live, amber for busy or warning, and red for an error. An empty display has its lamp off.

- cde22ac: In the Timeline, an unfolded row no longer puts each step of a trace in a new lane when the step starts just after the one before it ends. Steps that run one after the other share a lane, so they no longer look parallel.
- 29a2583: On the Overview **Totals** panel, the error-rate meter takes the place of the **Errors** count. It is as wide and as high as the other counts, with its label on top. The range knob is vertically centered. The red LED on VU meters now shows at the top right of the face.
- f3d05e1: The Timeline preview shows its panels on one display, without a bezel and with hairlines between them. It no longer shows the "Arrangement" header, and its input and output sections are tighter.
- 691318c: `@barnacle/react/styles.css` no longer changes the styles of the host page. Before, its Tailwind utilities (`.hidden`, `.flex`, `.fixed`, and others) were global and outside a CSS layer, so they won over the host's own Tailwind utilities on the whole page, and its theme variables (`--spacing`, `--text-*`) replaced the host's on `:root`. Now every rule applies only inside the portal's `.barnacle-hw` root, with the same specificity as before. The popovers and the preview drawer, which render outside the root, have their own `.barnacle-hw` box. You can import the stylesheet statically again, also on pages that do not show the portal.
- 20e8a1f: The portal's interface is now built from one internal component library, so the same part looks and works the same on every page. There is no change to the exports, the props, or the `--hw-*` variables. Visible changes:

  - Every panel spans the full width.
  - Titles, column labels, keys, and help text are printed on the panel, so the screens hold only data.
  - Text uses one five-step type scale.
  - Numbered and bulleted lists in Markdown messages show their markers.
  - Column labels line up with right-aligned values.
  - The Timeline preview has a metal panel behind its display.

- Updated dependencies [47c1992]
- Updated dependencies [abd1970]
- Updated dependencies [57f65be]
- Updated dependencies [363342d]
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
