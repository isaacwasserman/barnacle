## Comments
Write few comments. Well-named identifiers and clear structure must carry the meaning.

Acceptable uses:
- A short docstring on a function or type when its purpose is not clear from its signature.
- A short inline comment for something that is not obvious: a hidden constraint, a workaround, an ordering requirement.

Do not write comments that repeat the code, narrate a procedure step by step, or record change history.

## README
A change to the consumer-facing interface (exports, config, endpoints, React props, CSS files) must also update the root `README.md`. Each `packages/*/README.md` is a copy that `prepack` makes; do not edit it.

## Styling
The design system is in `packages/react/src/ui/`: shadcn-style components (`Button`, `Label`, `Table`, `Popover`, ...) and the hardware skin, the `--hw-*` tokens and the `hw-*` classes in `ui/hardware.css`. `ui/reset.css` is the element reset; it loads before the Tailwind utilities, so a utility always wins. Rules for the portal views only go in `portal/portal.css`. `ui/catalog.tsx` shows each component; the demo serves it at `/gallery`. Add a new component or variant to it. Static text (titles, column labels, help text) and controls (keys, LCDs) go on the panel; the glass holds only data: use `Screen` `title`/`meta`, `TableScreen`, and `Screen` `head` only for a header that comes from data. In a `ScreenGroup` (one display for a small space) a screen's title is a bar on the glass.

Views use the `ui` components, not the skin classes of those components or Radix primitives. Other `.tsx` files use only the color and font utilities that `theme.css` maps from the `--hw-*` tokens (`bg-glass`, `text-dim`, `border-line`, `text-cost`, ...) and Tailwind layout utilities. Set text size only with the type scale: `text-title`, `text-body`, `text-data`, `text-meta`, `text-tick`. Do not use raw Tailwind palette classes, hex colors, `dark:` variants, rounded corners, drop shadows, `uppercase`, or letter spacing in `.tsx` files. Write uppercase labels, letter spacing, round parts, and shadows only in the CSS files. Use `font-mono` only for ids and JSON. `packages/react/src/design-system.test.ts` enforces most of these rules.

In a part that turns or moves (knob grip, needle, fader cap), keep the light and shadow layers fixed, so the light always comes from the top left.
