# @zenmanage/vue

## [Unreleased]

### Minor Changes

- This package now needs `@zenmanage/sdk` 5.4.0 or later, so the peer dependency range is `^5.4.0` (it was `^5.3.0`). Update both together. (ZEN-2336)
- When a `refresh()` fails, composables and `FlagGate` keep the values from the rules they already have. Before, they could fall back to your defaults. This comes with `@zenmanage/sdk` 5.4.0. (ZEN-2336)
- `isReady` stays `true` when the context or defaults change after a failed `refresh()`, because the rules from the earlier load still work. Before, it became `false`, which could hide content you show only when it is `true`. `error` is still set. (ZEN-2336)
- `getServerFlags()` returns your `defaults` when the rules can't be loaded. Before, it returned an empty list. This comes with `@zenmanage/sdk` 5.4.0. (ZEN-2336)

## 2.5.2

### Patch Changes

- Ready for the versions of `@zenmanage/sdk` after 5.3.2, in which `all()` lists your defaults when the rules can't be loaded (up to 5.3.2 it lists nothing). The plugin took any list with flags in it for rules that had loaded. So on a server-rendered page whose browser can't load the rules, the server's values would have been replaced by your defaults, and `getBootstrapPayload()` on the server would have sent your `defaults` to the browser as flag values. Now the server's values stay on screen and the payload holds only flags from the rules, as before. Update this package before, or together with, `@zenmanage/sdk`. Nothing changes with 5.3.2 or earlier. (ZEN-2547)

## 2.5.1

### Patch Changes

- Updated the development dependencies `vite` (8.4.3 to 8.4.4), `eslint` (10.16.0 to 10.17.0), `@changesets/cli` (3.1.0 to 3.2.0) and `prettier` (3.10.2 to 3.10.3), and the `changesets/action` action (2.1.2 to 2.2.0) that publishing uses. These updates don't change the code or what you install.

## 2.5.0

### Minor Changes

- Rules on a user's identifier and segment membership keep matching when the API hashes identifiers in the flag JSON. Nothing changes in your code: pass the raw identifier in the plugin's `context` as before, in the browser, for server rendering and for the context the server sends with `includeContext`. This needs `@zenmanage/sdk` 5.3.0 or later, so the peer dependency range is now `^5.3.0` (it was `^4.0.0 || ^5.0.0`).

### Patch Changes

- Updated the development dependencies `@types/node` (26.6.11 to 26.6.12), `eslint-config-prettier` (10.1.9 to 10.2.0), `vite` (8.4.1 to 8.4.3), `@typescript-eslint/eslint-plugin` and `@typescript-eslint/parser` (8.74.0 to 8.76.0) and `jsdom` (31.0.1 to 31.3.0), and pinned the GitHub Actions that CI and publishing use by commit SHA. These updates don't change the code or what you install.

## 2.4.1

### Patch Changes

- Updated the development dependency `prettier` (3.8.3 to 3.10.2) and reformatted one line of the source to match it. These updates don't change what you install or how the SDK behaves.

## 2.4.0

### Changed

- 0b1cf80: The server's bootstrap values now stop being defaults once the context changes to another user. They were evaluated for the user the server rendered for, but the plugin kept them in the manager's defaults, so `runtime.manager.single(key)` could answer with the first user's value when the new load had no such flag or failed. They count only for the context the payload carries (or, when it carries none, the one the page started with), and once dropped they stay dropped, even if the context goes back. The `defaults` you configure are unaffected. Composables were never affected, because they pass their own default.
- 973fe1c: On a server-rendered page, a rules load that works and holds no flags now ends the server's value: the composables and `FlagGate` show your default, as they do for any other flag the rules don't hold. Before, the browser kept the server's value, because an empty list looked the same as a load that failed. A load that fails still keeps the server's value. This needs `@zenmanage/sdk` 5.2.0 or later: with an earlier version an empty list keeps the server's value, as before.
- 429bd78: On a server-rendered page, a value in the server's payload that has another type than your default now shows what the server showed: `false`, `0`, `''`, `{}` or `[]`. Before, the composables and `FlagGate` ignored the value and showed your default until the rules loaded, and kept it if they never did, so the first render differed from the server's HTML.

- Updated the development dependencies `jsdom` (26.1.0 to 31.0.1), `@types/node` (22.20.7 to 26.6.11), `vite` (8.4.0 to 8.4.1) and `vue` (3.5.46 to 3.5.47). These updates don't change the code or what you install.

## 2.3.0

### Minor Changes

- d233803: A failed rules load is now reported. When the API can't be reached, or answers with an error, the composables and `FlagGate` still resolve to their default and nothing throws while rendering, as before. But now `error` is set on the runtime and every composable, loading ends, and `onError` is called once for that failure. Before, `error` stayed `null` and `onError` was never called, so a failed load looked like an environment with no flags. `runtime.isReady` stays `false` after a failed load, and `runtime.preload()` rejects with the load error.

  The same holds when a read is what loads the rules: with `preload: false`, or once `cacheTtl` has passed. Only a failed preload sets `isReady` to `false`; a failed read or `refresh()` sets `error` and calls `onError` and leaves it as it was. `error` clears when a later load succeeds, and a runtime whose preload failed is ready again. This needs `@zenmanage/sdk` 5.2.0 or later: with an earlier version a failed load is not reported, as before.

## 2.2.0

### Minor Changes

- The plugin's `defaults` collection now applies to `useVariant`, `useBooleanFlag` and `FlagGate` when you don't give them a default of their own. Before, their built-in `'control'` and `false` always won, so the collection never reached them. Only the entries you configure count: a server bootstrap payload starts the page off until the rules load, but its values aren't defaults for these reads.

  If you pass `defaults` to `createZenmanagePlugin`, check its entries before upgrading: for a flag that doesn't exist or can't be loaded, `useVariant(key)` now gives the entry instead of `'control'`, and a `true` entry now turns `useBooleanFlag(key)` and `FlagGate` on (or off, with `invert`).

  `useFlag` and `useConfig` are unchanged: the default you pass to them wins over the collection, as in `@zenmanage/sdk`.

## 2.1.0

### Minor Changes

- Moved the development tools to new major versions: ESLint (8.57.1 to 10.16.0, with the lint rules now in the flat `eslint.config.js`) and Vite (6.4.6 to 8.4.0). This adds the development dependencies `@eslint/js` 10.0.1 and `globals` 17.15.0. These updates don't change the code or what you install.

### Patch Changes

- Updated the development dependencies `@typescript-eslint/eslint-plugin` and `@typescript-eslint/parser` (8.73.0 to 8.74.0), `@changesets/cli` (3.0.3 to 3.1.0) and `eslint-config-prettier` (10.1.8 to 10.1.9). This also clears a medium `glob` advisory and a low `minimatch` advisory in the development tree.

## 2.0.0

### Major Changes

- 5f585a4: **Breaking:** `@zenmanage/sdk` 4.0.0 or newer is now required, and a flag read as another type is no longer converted. This applies to the composables, `FlagGate` and `getFlagValue()`, which read a flag as the type of the default you pass.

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

- 3df4c21: **Breaking:** Node.js 22 or newer is now required. Node.js 18 and 20 have reached end of life and are no longer tested.

### Patch Changes

- `@zenmanage/sdk` 5 is now supported. The peer dependency range is `^4.0.0 || ^5.0.0`.
- 2368c7a: Build and type-check with TypeScript 7. The generated type declarations now list type-only exports in one `export type { ... }` block instead of inline `type` modifiers; the types themselves are the same. Development dependency updates: `vitest` and `@vitest/coverage-v8` 1 to 4, `vite` 6, `jsdom` 24 to 26, `@vue/test-utils`, `vue` (the copy used for tests), `eslint-plugin-prettier`, `postcss` and `ws`.

## 1.1.0

### Minor Changes

- 06afea7: Maintenance release. Development dependency updates: `@typescript-eslint/eslint-plugin` and `parser` 6 to 8, `eslint-config-prettier` 9 to 10, `@changesets/cli` 2 to 3, and the smoke app's `vitest` and `jsdom`. The release workflow now runs on Node 22. No changes to the public API or runtime behavior.

## 1.0.0

First public release. The API below is the 1.0 surface, and semantic versioning applies from here. The Changed, Removed, and Fixed entries are relative to the internal 0.1.0 snapshot.

### Added

- `createZenmanagePlugin`, `useFlag`, `useBooleanFlag`, `useVariant`, `useConfig`, `useZenmanage`, and the `FlagGate` component.
- JSON flags. Pass an object or array as the default to `useFlag` or `useConfig` and read the flag's JSON value.
- Reactive keys, context, and defaults. `useFlag` takes a ref or getter for the key, and the plugin's `context` and `defaults` options take a ref or getter. Changing any of them re-evaluates every mounted composable.
- The plugin identifies itself to the API as `zenmanage-vue/<version>` instead of the base SDK's `zenmanage-javascript`. This relies on `ConfigBuilder.withClientAgent()` from `@zenmanage/sdk` 3.5.0.
- Server rendering. Composables load their flags in `onServerPrefetch`, so the HTML carries the real values. `runtime.getBootstrapPayload()` hands the flags the page read to the browser, and the browser's plugin starts from them (as the `bootstrap` option, or from a `<script>` tag) so hydration matches the server HTML. Nuxt and Vite SSR examples are in `docs/SSR.md`.
- `getBootstrapPayload`, `clearServerClients`, and `createServerClient` for server code outside a component. On a server the plugin and these helpers share one client per configuration, so a request reuses the rules the one before it fetched. Server clients cache rules for 60 seconds unless you set `cacheTtl`.
- `runtime.revision`, `runtime.whenReady()`, `runtime.preload()`, and `runtime.dispose()`.
- The package ships separate type declarations for ESM and CJS (`index.d.ts` and `index.d.cts`) and is marked `sideEffects: false`.

### Changed

- `@zenmanage/sdk` 3.5.1 or newer is now required.
- `useFlag('k', false).value.value` is typed `boolean`, and `useFlag('k', 'control').value.value` is `string`. Before, the literal default leaked into the type.
- The composables don't evaluate until the plugin's preload finishes, so every composable reads from the same cache. Before, each one could trigger its own rules fetch.
- A result only counts for the key and context that produced it. Before, switching `key` showed the old key's value until the new one loaded, and a slow response for the old key could overwrite the new one.
- `refresh()` re-fetches rules from the API and re-evaluates every mounted composable. Before, it re-read the cache. A refresh doesn't set `isLoading`, so `FlagGate` keeps its content mounted while it runs.
- The plugin starts preloading when it is created, not when it is installed, and compares `context` and `defaults` by content, so an equal-but-new `Context` doesn't restart loading.
- `getFlagValue(input, fallback)` uses `fallback` as the default for a missing flag or an unreachable API, and returns JSON values for an object or array fallback.
- `useBooleanFlag`, `useVariant`, and `useConfig` accept the same reactive keys as `useFlag`, and `useConfig` reads JSON flags too.
- `runtime.manager`, `runtime.context`, and `runtime.defaults` are getters, so reading them inside an effect tracks changes. `isReady`, `isLoading`, and `error` are read-only refs.
- The composables' `value`, `isLoading`, and `error` are computed refs, and `key` is a ref.

### Removed

- `contextWithDefaults`. It only wrapped `DefaultsCollection.fromObject`.
- `docs/PUBLISHING_NEXT_STEPS.md`. Releases go out through Changesets; see `CONTRIBUTING.md`.

### Fixed

- A server-rendered page hydrated against the browser's defaults, so the HTML and the first client render didn't match. The bootstrap payload now seeds the first render.
- The bootstrap defaults passed to the SDK were ignored by every composable, because the SDK prefers an inline default.
- `buildBootstrapScript` accepted any element id, including one that could break out of the attribute. It now rejects ids that aren't valid HTML ids.
- `deserializeBootstrapPayload` accepted payloads with non-flag values. It now drops them.
- `getFlagValue` didn't use its fallback as the default, so a missing flag threw.
- The Nuxt example never handed the server's values to the browser.

## 0.1.0

### Added

- Initial Vue SDK package structure for Zenmanage.
- `createZenmanagePlugin` for app-level installation.
- `useFlag`, `useBooleanFlag`, `useVariant`, and `useConfig` composables.
- SSR helpers for server-side evaluation and hydration.
- Vite and Nuxt examples, CI pipeline, and publishing documentation.
