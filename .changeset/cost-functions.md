---
"@barnacle/core": minor
---

A `modelPrices` entry can have a `cost` function, for pricing that a price per token cannot express, such as a higher price for long prompts. The new `priceUsage` export prices a usage from a price map. Cache writes with any TTL, such as `input_cache_creation_330s`, now count as input tokens.
