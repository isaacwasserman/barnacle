---
"@barnacle/core": patch
---

Find the aliases of a trace or session with one indexed lookup of its tokens, not a text scan for each alias. A detail page now takes milliseconds with any number of aliases. A target must be a whole token (letters, digits, `_.@-`) or a whole string value, and at most 255 characters. Blobs (strings of 1 KB or more with no whitespace) and text after the first 64 KB of a string are not searched.
