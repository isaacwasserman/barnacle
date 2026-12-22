---
"@barnacle/core": minor
---

Add `GET /api/public/export/traces`: a streamed JSON file of the traces that the trace list filters select, each with its observations. The new `limits.maxExportBytes` (default 1 GiB) limits its size.
