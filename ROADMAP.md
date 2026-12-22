# Roadmap

Barnacle is an observability platform. Evaluations, datasets, and prompt management are out of scope.

## Planned

- **OTLP protobuf ingestion.** Accept `application/x-protobuf` bodies on `/api/public/otel/v1/traces`. Many OpenTelemetry exporters send protobuf by default; today Barnacle answers `415`.
