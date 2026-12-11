---
'@zenmanage/vue': patch
---

On a server-rendered page, a value in the server's payload that has another type than your default now shows what the server showed: `false`, `0`, `''`, `{}` or `[]`. Before, the composables and `FlagGate` ignored the value and showed your default until the rules loaded, and kept it if they never did, so the first render differed from the server's HTML.
