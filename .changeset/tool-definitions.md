---
"@barnacle/core": minor
"@barnacle/react": minor
---

Read the tools that are available to an LLM call from `gen_ai.tool.definitions` (OpenTelemetry GenAI), `ai.prompt.tools` (Vercel AI SDK), and `llm.tools.*` (OpenInference). They go into the observation input in the `{ messages, tools }` shape that Langfuse SDKs log. The Pretty view of the input shows a list of the tools above the messages; you can collapse the list, and you can expand each tool to see its schema.

The portal detail panels are more compact: each input, output, usage, and metadata section can collapse, the Pretty and JSON tabs are icons, and the Copy JSON button is an icon. The Copy JSON button is no longer cut off at the right edge of the trace details panel.
