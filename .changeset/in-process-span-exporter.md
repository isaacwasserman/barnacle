---
"@barnacle/core": minor
---

Add `createInProcessSpanExporter` in `@barnacle/core/otel`. It is an OpenTelemetry span exporter that gives spans to the Barnacle handler in the same process, without a network request.
