---
"@barnacle/react": minor
---

Redesign `ObservabilityPortal` with its own pixel style. The portal no longer follows the host app's shadcn theme or the `.dark` class. It has its own dark and light themes: by default it follows the system setting and shows a theme switch, and the new `theme` prop sets the theme from the host.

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
