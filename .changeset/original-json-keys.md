---
"@barnacle/core": patch
---

Barnacle now keeps the original keys inside JSON values on Postgres and MySQL. Before, a read changed keys such as `input_cache_read` to `inputCacheRead`:

- With `ingestion: { mode: "queue" }`, observations were stored with the changed keys, and cached tokens were missing from the token counts and the cost.
- In all ingestion modes, a trace that got spans in more than one batch was stored with changed keys in its `metadata`, `input` and `output`.
- The API returned changed keys in all JSON fields, such as `usageDetails`, `costDetails`, `modelParameters`, `metadata`, `input` and `output`.

If your code reads the changed keys from the API, change it to use the original keys. Rows that were stored with changed keys stay as they are.
