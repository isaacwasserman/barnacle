# @barnacle/react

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
