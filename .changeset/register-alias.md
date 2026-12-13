---
"@barnacle/core": minor
"@barnacle/react": minor
---

Add aliases. `barnacle.registerAlias({ target, alias, url?, metadata? })` stores a readable name for an id in the new `barnacle_aliases` table. Read API responses return the aliases that match their data, and the portal shows each alias with its target, its metadata on hover, and its URL on click.
