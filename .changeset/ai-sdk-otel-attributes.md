---
"@barnacle/core": patch
---

Read more OpenTelemetry GenAI attributes from the Vercel AI SDK: `gen_ai.system_instructions` becomes a system message at the start of the input, `gen_ai.tool.call.arguments` and `gen_ai.tool.call.result` become the input and output of tool observations, and `gen_ai.client.operation.time_to_first_chunk` sets the time to first token.
