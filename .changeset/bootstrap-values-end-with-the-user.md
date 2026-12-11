---
'@zenmanage/vue': patch
---

The server's bootstrap values now stop being defaults once the context changes to another user. They were evaluated for the user the server rendered for, but the plugin kept them in the manager's defaults, so `runtime.manager.single(key)` could answer with the first user's value when the new load had no such flag or failed. The `defaults` you configure are unaffected. Composables were never affected, because they pass their own default.
