---
'@zenmanage/vue': minor
---

The plugin's `defaults` collection now applies to `useVariant`, `useBooleanFlag` and `FlagGate` when you don't give them a default of their own. Before, their built-in `'control'` and `false` always won, so the collection never reached them. Values from a server bootstrap payload join the collection, so they reach these reads too.

If you pass `defaults` to `createZenmanagePlugin`, check its entries before upgrading: for a flag that doesn't exist or can't be loaded, `useVariant(key)` now gives the entry instead of `'control'`, and a `true` entry now turns `useBooleanFlag(key)` and `FlagGate` on (or off, with `invert`).

`useFlag` and `useConfig` are unchanged: the default you pass to them wins over the collection, as in `@zenmanage/sdk`. The README now says so.
