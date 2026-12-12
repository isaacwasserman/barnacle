## Comments
Write few comments. Well-named identifiers and clear structure must carry the meaning.

Acceptable uses:
- A short docstring on a function or type when its purpose is not clear from its signature.
- A short inline comment for something that is not obvious: a hidden constraint, a workaround, an ordering requirement.

Do not write comments that repeat the code, narrate a procedure step by step, or record change history.

## README
A change to the consumer-facing interface (exports, config, endpoints, React props, CSS files) must also update the root `README.md`. Each `packages/*/README.md` is a copy that `prepack` makes; do not edit it.

## Styling
React components use only shadcn theme tokens (`bg-background`, `text-muted-foreground`, `border-border`, ...) and the `--bn-*` tokens in `theme-vars.css`. Do not use raw Tailwind palette classes, hex colors, or `dark:` variants in `.tsx` files. `packages/react/src/design-system.test.ts` enforces this.
