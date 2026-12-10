---
'@zenmanage/vue': minor
---

A failed rules load is now reported. When the API can't be reached, or answers with an error, the composables and `FlagGate` still resolve to their default and nothing throws while rendering, as before. But now `error` is set on the runtime and every composable, loading ends, and `onError` is called once for that failure. Before, `error` stayed `null` and `onError` was never called, so a failed load looked like an environment with no flags. `runtime.isReady` stays `false` after a failed load, and `runtime.preload()` rejects with the load error.

The same holds when a read is what loads the rules: with `preload: false`, or once `cacheTtl` has passed. Only a failed preload sets `isReady` to `false`; a failed read or `refresh()` sets `error` and calls `onError` and leaves it as it was. `error` clears when a later load succeeds, and a runtime whose preload failed is ready again. This needs `@zenmanage/sdk` 5.2.0 or later: with an earlier version a failed load is not reported, as before.
