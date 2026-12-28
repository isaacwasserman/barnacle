---
"@barnacle/react": patch
---

The portal's interface is now built from one internal component library, so the same part looks and works the same on every page. There is no change to the exports, the props, or the `--hw-*` variables. Visible changes:

- Every panel spans the full width.
- Titles, column labels, keys, and help text are printed on the panel, so the screens hold only data.
- Text uses one five-step type scale.
- Numbered and bulleted lists in Markdown messages show their markers.
- Column labels line up with right-aligned values.
- The Timeline preview has a metal panel behind its display.
