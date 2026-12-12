# Roadmap

Barnacle is an observability platform. Evaluations, datasets, and prompt management are out of scope.

## Planned

- **OTLP protobuf ingestion.** Accept `application/x-protobuf` bodies on `/api/public/otel/v1/traces`. Many OpenTelemetry exporters send protobuf by default; today Barnacle answers `415`.
- **Data export.** Let portal users download traces and observations (for example as JSON Lines or CSV) for the current search and time range.
