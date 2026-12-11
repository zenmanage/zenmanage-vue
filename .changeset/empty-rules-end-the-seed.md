---
'@zenmanage/vue': patch
---

On a server-rendered page, a rules load that works and holds no flags now ends the server's value: the composables and `FlagGate` show your default, as they do for any other flag the rules don't hold. Before, the browser kept the server's value, because an empty list looked the same as a load that failed. A load that fails still keeps the server's value. This needs `@zenmanage/sdk` 5.2.0 or later: with an earlier version an empty list keeps the server's value, as before.
