---
"@barnacle/react": minor
"@barnacle/core": minor
---

The portal shows scores and user feedback. A new Scores section lists every score, newest first, with a filter by name, and opens the trace, observation, or session of a score. Each score shows as its name and its value: True or False, a number, or a chip for a category. The traces list shows each trace's scores. Trace and session pages show their scores in a Scores screen below the summary, one line for each score with its value, its comment, and the observation it is on; a click on a comment shows all of it with the score's time, source, and metadata. An observation's inspector lists its scores, and each turn of a session shows its trace's scores in its title bar. `@barnacle/core/client` exports the `Score` type. Keys on a glass display, such as Copy JSON, the Pretty and JSON keys, and the fold keys of the timeline, are flat lit patches, not 3D keys.
