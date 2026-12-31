---
"@barnacle/core": patch
"@barnacle/drizzle": patch
---

On Postgres and MySQL, keys inside JSON values stay as they were sent. Before, reads changed `input_cache_read` to `inputCacheRead`, so `queue` mode lost cached tokens and their cost. If your code reads the changed keys from the API, use the original keys.
