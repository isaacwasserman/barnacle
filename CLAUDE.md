## Comments
Write few comments. Well-named identifiers and clear structure must carry the meaning.

Acceptable uses:
- A short docstring on a function or type when its purpose is not clear from its signature.
- A short inline comment for something that is not obvious: a hidden constraint, a workaround, an ordering requirement.

Do not write comments that repeat the code, narrate a procedure step by step, or record change history.

## README
A change to the consumer-facing interface (exports, config, endpoints, React props, CSS files) must also update the root `README.md`. Each `packages/*/README.md` is a copy that `prepack` makes; do not edit it.

## Styling
The portal uses the hardware skin in `packages/react/src/hardware/`: the `--hw-*` tokens and the `hw-*` classes in `hardware.css`. Shared React components use only those classes, the Barnacle color and font utilities that `theme.css` maps from the `--bn-*` tokens (`bg-ground`, `text-dim`, `border-line`, ...), and Tailwind layout utilities. Do not use raw Tailwind palette classes, hex colors, `dark:` variants, rounded corners, drop shadows, `uppercase`, or letter spacing in `.tsx` files. Write uppercase labels, letter spacing, round parts, and shadows only in `hardware.css`. Use `font-mono` only for ids and JSON. `packages/react/src/design-system.test.ts` enforces most of these rules.

In a part that turns or moves (knob grip, needle, fader cap), keep the light and shadow layers fixed, so the light always comes from the top left.
