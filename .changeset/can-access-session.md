---
"@barnacle/core": minor
---

`canAccess` now gets the full better-auth user (including `emailVerified`, `image`, timestamps, and the host's additional fields) and a second argument `{ session }`. Barnacle infers both types from the `auth` instance. Callbacks such as `({ email }) => ...` continue to work.
