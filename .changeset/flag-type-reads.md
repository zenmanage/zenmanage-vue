---
'@zenmanage/vue': major
---

**Breaking:** `@zenmanage/sdk` 4.0.0 or newer is now required, and a flag read as another type is no longer converted. This applies to the composables, `FlagGate` and `getFlagValue()`, which read a flag as the type of the default you pass.

| Flag value | Read as                         | Before   | Now     |
| ---------- | ------------------------------- | -------- | ------- |
| `42`       | boolean (`useBooleanFlag(key)`) | `true`   | `false` |
| `"on"`     | boolean                         | `true`   | `false` |
| `true`     | string (`useVariant(key)`)      | `"true"` | `""`    |
| `42`       | string                          | `"42"`   | `""`    |
| `true`     | number (`useConfig(key, 100)`)  | `1`      | `0`     |
| `"42"`     | number                          | `42`     | `0`     |

A boolean read is `true` only for a boolean flag that is on. For every other flag type it is `false`, even when your default is `true`, so `<FlagGate>` stays closed (and an inverted one renders). A flag that doesn't exist still gives your default.

An array default now always gives an array. A flag that holds no array reads as `[]`, where it used to give `{}` or the flag's JSON object.

**Check this before upgrading.** Look for flags you read with a default of another type than the flag's own, and change the default or the flag so they match.

`getServerFlag()`, `getServerFlags()` and `useFlag().flag` hand you the `@zenmanage/sdk` flag, whose `asBool()`, `asString()` and `asNumber()` changed too. In particular, `asBool()` is now `true` for every string, number and JSON flag, including `0` and `""`. Use `isEnabled()` to read a boolean flag. See the `@zenmanage/sdk` 4.0.0 changelog.
