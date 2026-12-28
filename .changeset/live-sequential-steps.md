---
"@barnacle/react": patch
---

In the Timeline, an unfolded row no longer puts each step of a trace in a new lane when the step starts just after the one before it ends. Steps that run one after the other share a lane, so they no longer look parallel.
