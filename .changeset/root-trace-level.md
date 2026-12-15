---
"@barnacle/core": minor
---

A trace's level now comes only from its root observations. A failed child, such as a tool call, no longer marks the full trace as ERROR. Traces stored before this change keep their level.
