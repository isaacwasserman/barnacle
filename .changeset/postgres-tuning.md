---
"@barnacle/core": minor
---

Postgres: ingestion commits with `synchronous_commit = off`, which makes each write about 5x faster. Tag filters use `@>`. The new optional `migrations/postgres-search-indexes.sql` adds trigram and GIN indexes for trace search and tag filters.
