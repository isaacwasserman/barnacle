---
"@barnacle/react": patch
---

Refine the hardware skin so that all parts follow one style:

- The Overview **Totals** panel has a vintage VU meter for the error rate, in place of the error percentage under **Errors**.
- The light theme is brushed silver. In it, glass displays (tables, timelines, the inspector) stay dark, as the LCDs do.
- Tags are square legend tabs in the panel font, not rounded pills. The MCP page text sits on the endpoint display.
- The main unit of each page is held by rack ears. Units that share a row share one pair of ears. Secondary panels and status panels are held by screws and line up between the ears.
- All parts take their light from the top left and cast their shadows down and to the right, in CSS and in the WebGL light rig.
- Lamps follow one rule. A lamp in a latched key is amber. A status lamp is green for OK or live, amber for busy or warning, and red for an error. An empty display has its lamp off.
