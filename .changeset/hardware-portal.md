---
"@barnacle/react": minor
---

The portal has a new look: a rack of studio hardware, with brushed-metal panels, keys, knobs, switches, LEDs, and glass displays. A WebGL2 canvas gives the keys, knobs, and switches light and depth; without WebGL2 the portal uses CSS only.

Breaking for custom styles: the portal root is now `.barnacle-hw`, not `.barnacle`, and you change its colors and fonts with `--hw-*` variables. The `--bn-*` variables no longer change the portal. The `ObservabilityPortal` props do not change.
