---
"@barnacle/react": patch
---

Redesign the chat messages in the portal's Input and Output views:

- User messages are boxes on the right. Assistant messages are plain text on the left.
- The system prompt shows three lines until you open it. The tool list is closed and shows one summary line.
- Each tool call and its result are one framed unit, with the result below the call. Tool errors are red.
- Reasoning parts (OpenTelemetry GenAI, AI SDK, Anthropic `thinking` and `redacted_thinking`, OpenAI `summary`, and `reasoning_content`) show as dim text. When the provider does not send the text, they show "Reasoning not shown". Before, they showed as raw JSON.
