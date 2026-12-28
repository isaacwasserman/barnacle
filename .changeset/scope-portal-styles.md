---
"@barnacle/react": patch
---

`@barnacle/react/styles.css` no longer changes the styles of the host page. Before, its Tailwind utilities (`.hidden`, `.flex`, `.fixed`, and others) were global and outside a CSS layer, so they won over the host's own Tailwind utilities on the whole page, and its theme variables (`--spacing`, `--text-*`) replaced the host's on `:root`. Now every rule applies only inside the portal's `.barnacle-hw` root, with the same specificity as before. The popovers and the preview drawer, which render outside the root, have their own `.barnacle-hw` box. You can import the stylesheet statically again, also on pages that do not show the portal.
