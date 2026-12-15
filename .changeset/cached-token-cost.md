---
"@barnacle/core": minor
"@barnacle/react": minor
---

Track cached input tokens and their cost. Ingestion reads cache reads and writes from the OTel GenAI, AI SDK, and OpenInference attributes and stores them as `input_cache_read` and `input_cache_creation`, or as `input_cache_creation_5m` and `input_cache_creation_1h` when the AI SDK's Anthropic provider metadata has the TTL split. `input` now holds only uncached tokens. `ModelPrice` takes `prices` per usage type, as Langfuse model prices do, and `inputPerToken` and `outputPerToken` are optional. A cache type without a price uses the input price. The `observations` metrics view has the measures `cacheReadTokens` and `cacheWriteTokens`. `barnacle.backfillCacheUsage()` applies this to observations stored before. The portal shows cached tokens in the overview and on each observation.
