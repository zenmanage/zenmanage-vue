# Zenmanage Vue SDK

[![npm version](https://badge.fury.io/js/@zenmanage%2Fvue.svg)](https://www.npmjs.com/package/@zenmanage/vue)
[![Build Status](https://github.com/zenmanage/zenmanage-vue/actions/workflows/ci.yml/badge.svg)](https://github.com/zenmanage/zenmanage-vue)
[![Codacy Badge](https://app.codacy.com/project/badge/Grade/8f8886eaf6e84a0aa71d5cc608d473db)](https://app.codacy.com/gh/zenmanage/zenmanage-vue/dashboard?utm_source=gh&utm_medium=referral&utm_content=&utm_campaign=Badge_grade)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue.svg)](https://www.typescriptlang.org/)

Vue 3 plugin, composables, and server-rendering helpers for Zenmanage feature flags.

This package extends [`@zenmanage/sdk`](https://www.npmjs.com/package/@zenmanage/sdk) and adds Vue-native primitives:

- `createZenmanagePlugin(options)` for app-level setup
- `useFlag(key, defaultValue)`, `useBooleanFlag`, `useVariant`, and `useConfig`
- `FlagGate` conditional rendering component
- Server rendering for Vite SSR and Nuxt, with hydration that matches the server HTML

## Why This Package

- Minimal wrapper around [`@zenmanage/sdk`](https://www.npmjs.com/package/@zenmanage/sdk)
- Typed composables for booleans, strings, numbers, and JSON
- Keys, context, and defaults can be refs: change one and every flag re-evaluates
- Explicit loading and error states, so you decide how to handle both
- Works in Nuxt and Vite SSR without a flash of the default value

## Installation

```bash
npm install @zenmanage/vue @zenmanage/sdk vue
```

Requires Vue 3.4 or newer, `@zenmanage/sdk` 5.3.0 or newer, and Node.js 22 or newer for server rendering and builds.

## Key Compatibility

- Browser/client runtime: use client keys prefixed with `cli_`
- Server/node runtime: use server keys prefixed with `srv_`
- Mobile keys (`mob_`) are not valid for this package

`@zenmanage/sdk` checks the key against the runtime it's running in, so a `cli_` key throws in Node.js and a `srv_` key throws in a browser. Never ship a `srv_` key to the browser. See [Server-Side Rendering](#server-side-rendering) if you render on the server.

## Quick Start

```ts
import { createApp, defineComponent, h } from 'vue';
import { createZenmanagePlugin, useFlag } from '@zenmanage/vue';

const App = defineComponent({
  setup() {
    const { value: enabled, isLoading } = useFlag('new-checkout-button', false);

    return () =>
      isLoading.value
        ? h('button', { disabled: true }, 'Loading...')
        : h('button', enabled.value ? 'Checkout (New)' : 'Checkout');
  },
});

const app = createApp(App);

app.use(createZenmanagePlugin({ environmentToken: 'cli_your_client_key_here' }));

app.mount('#app');
```

In a single-file component:

```vue
<script setup lang="ts">
import { useFlag } from '@zenmanage/vue';

const { value: enabled, isLoading } = useFlag('new-checkout-button', false);
</script>

<template>
  <button v-if="isLoading" disabled>Loading...</button>
  <button v-else>{{ enabled ? 'Checkout (New)' : 'Checkout' }}</button>
</template>
```

The composables return refs, so a template reads `enabled` and a script reads `enabled.value`.

## Plugin

```ts
app.use(
  createZenmanagePlugin({
    environmentToken: 'cli_your_client_key_here',
    cacheTtl: 3600,
    enableUsageReporting: true,
    preload: true,
    onError: (error) => console.error(error),
  })
);
```

Options:

- `client?`: existing `Zenmanage` client. When set, `environmentToken` and the other client options are ignored
- `environmentToken?`: token used to create an internal client
- `apiEndpoint?`: custom API base URL
- `cacheTtl?`: cache TTL in seconds (60 on a server unless you set it)
- `enableUsageReporting?`: usage reporting toggle
- `logger?`: custom logger
- `context?`: base `Context` to evaluate with. A ref or getter works
- `defaults?`: `DefaultsCollection` fallback values, used by reads that don't name a default of their own. A ref or getter works. See [Plugin Defaults](#plugin-defaults)
- `preload?`: load every flag when the plugin is created (default: `true`)
- `bootstrap?`: what the server evaluated, for the first render in the browser. See [Server-Side Rendering](#server-side-rendering)
- `bootstrapElementId?`: id of the `<script>` tag to read the server's payload from
- `onError?`: called once for each failed preload or refresh (a failed preload needs `@zenmanage/sdk` 5.2.0 or later)

Pass either `client` or `environmentToken`. Without one, `createZenmanagePlugin` throws.

The internal client identifies itself to the API as `zenmanage-vue`. If you pass your own `client`, it reports whatever agent you configured on it.

`createZenmanagePlugin` returns `{ install, runtime }`. The runtime has `client`, `manager`, `isReady`, `isLoading`, `error`, `refresh()`, and `whenReady()`. Inside a component, get it with `useZenmanage()`, or read `$zenmanage` in a template.

## Composables

### `useFlag(key, defaultValue)`

Resolves and evaluates a single flag. The type of `defaultValue` decides how the flag is read: boolean, string, number, or a JSON object or array.

```ts
const { value, flag, isLoading, error, refresh } = useFlag('checkout-v2', false);
```

- `value` is the default until the flag resolves, and again if evaluation fails
- `isLoading` is `true` until the first value for that key lands
- `error` is set when evaluation failed or a `refresh()` failed. `value` falls back to your default in that case
- `refresh()` re-fetches rules from the API. Every mounted composable re-evaluates and keeps showing its last value while it does

`useFlag('k', false).value.value` is typed `boolean`, and `useFlag('k', 'control').value.value` is `string`. Not the literals `false` and `'control'`.

#### Flag types

Read each flag with a default of its own type. A flag of another type isn't converted:

| Default you pass | Flag of that type | Flag of any other type |
| ---------------- | ----------------- | ---------------------- |
| boolean          | its value         | `false`                |
| string           | its value         | `''`                   |
| number           | its value         | `0`                    |
| JSON object      | its value         | `{}`                   |
| array            | its array         | `[]`                   |

An array default always gives an array: a JSON flag that holds an object reads as `[]` too.

So `useVariant` on a boolean flag gives `''`, not `'true'`, and `useBooleanFlag` on a number flag is `false`, even with a default of `true`. Your default applies when the flag doesn't exist or can't be loaded.

`flag` is the `@zenmanage/sdk` flag itself. To read a boolean from it, use `isEnabled()`: its `asBool()` is `true` for every string, number and JSON flag.

`key` can be a ref or a getter. When it changes, the composable re-evaluates and never shows the old key's value for the new one.

```ts
const section = ref('billing');
const { value: limit } = useFlag(() => `${section.value}-limit`, 100);
```

#### JSON flags

Pass an object or array as the default to read a JSON flag. Type it with a generic when the default doesn't say enough:

```ts
const { value: ui } = useFlag('ui-config', { theme: 'light', pageSize: 20 });
const { value: steps } = useFlag<string[]>('onboarding-steps', []);
```

### `useBooleanFlag(key, defaultValue?)`

`useFlag(key, false)`, for the common case. Without a `defaultValue`, the default is the [plugin's `defaults`](#plugin-defaults) entry for the key, or `false` if there is none.

### `useVariant(key, defaultVariant?)`

Convenience composable for A/B variants. Returns `variant` in place of `value`. Without a `defaultVariant`, the default is the [plugin's `defaults`](#plugin-defaults) entry for the key, or `'control'` if there is none.

```ts
const { variant } = useVariant('checkout-flow', 'control');
```

### `useConfig(key, defaultValue)`

`useFlag` for remote config: strings, numbers, and JSON.

```ts
const timeout = useConfig('api-timeout-ms', 5000);
const copy = useConfig('hero-copy', 'Welcome');
```

### `FlagGate`

Declarative conditional rendering. The default slot renders while the flag is on; `disabled` renders when it's off and `loading` while it resolves. Use it with boolean flags: a flag of another type counts as off.

```vue
<FlagGate flag-key="beta-chat">
  <BetaChat />
  <template #disabled><LegacyChat /></template>
  <template #loading><ChatSkeleton /></template>
</FlagGate>
```

Props: `flagKey`, `defaultValue`, and `invert`. Without a `defaultValue`, the default is the [plugin's `defaults`](#plugin-defaults) entry for the key, or `false` if there is none.

### Plugin Defaults

A default covers a flag that doesn't exist, or can't be loaded. You can name one on each read, or collect them on the plugin:

```ts
import { DefaultsCollection } from '@zenmanage/sdk';

app.use(
  createZenmanagePlugin({
    environmentToken: 'cli_your_client_key_here',
    defaults: DefaultsCollection.fromObject({
      'checkout-flow': 'one-page',
      'beta-chat': true,
    }),
  })
);
```

A default named on the read wins over the collection, as it does in `@zenmanage/sdk`:

| Read                                                   | Default for a missing flag               |
| ------------------------------------------------------ | ---------------------------------------- |
| `useFlag(key, defaultValue)`, `useConfig`              | `defaultValue`, always                   |
| `useVariant(key)`                                      | the collection's entry, else `'control'` |
| `useVariant(key, 'a')`                                 | `'a'`                                    |
| `useBooleanFlag(key)`, `FlagGate` (no default)         | the collection's entry, else `false`     |
| `useBooleanFlag(key, true)`, `FlagGate` with a default | the default you gave                     |
| `useZenmanage().manager.single(key)`                   | the collection's entry, else it throws   |

The same value shows while the flag loads. An entry is read like a flag of its own type: for `useVariant`, an entry that isn't a string reads as `""`, and only a boolean `true` entry turns `useBooleanFlag` or `FlagGate` on (or off, with `invert`).

Only the entries you configure count. A server [bootstrap payload](#server-side-rendering) starts the page off, until the rules load, but its values aren't defaults for `useVariant`, `useBooleanFlag` or `FlagGate`: a flag the loaded rules don't hold gives your entry, else `'control'` or `false`, for any user.

## Usage Patterns

### Context-Based Targeting

```ts
import { Attribute, Context } from '@zenmanage/sdk';

const context = new Context('user', user.name, user.id, [new Attribute('plan', [user.plan])]);

app.use(createZenmanagePlugin({ environmentToken: 'cli_your_client_key_here', context }));
```

When the user can change, pass a ref or getter. Every flag re-evaluates, and composables report `isLoading` until the new values land:

```ts
const context = computed(() => new Context('user', user.value.name, user.value.id));

app.use(createZenmanagePlugin({ environmentToken: 'cli_your_client_key_here', context }));
```

`context` and `defaults` are compared by content, so a new-but-equal object doesn't restart loading.

The API can list the identifiers that rules and segments target as hashes, so a client key can't be used to read a list of your users' emails or IDs. Pass the identifier as it is, and don't hash it yourself: `@zenmanage/sdk` hashes the context's identifier the same way before it compares, so the rules match as they do without hashing. That holds in the browser and for server rendering, and for the context the server sends to the browser with `includeContext`. It needs `@zenmanage/sdk` 5.3.0 or later, which is why this package requires it. Hashing hides the list, not the people on it: the salt travels with the rules, so someone who already has an email or ID can check it against the file, and guessable identifiers (emails, sequential IDs) can be tested offline. Random IDs hold up; don't treat hashed identifiers as confidential.

### A/B Testing with `useVariant`

```ts
const { variant, isLoading } = useVariant('checkout-flow', 'control');
```

### When The API Is Unreachable

`@zenmanage/sdk` falls back to your defaults. Composables and `FlagGate` resolve to their default and nothing throws while rendering, so a flag outage doesn't take your UI down. That's the default named on the read, or, for `useVariant`, `useBooleanFlag` and `FlagGate` without one, the entry in the plugin's [`defaults`](#plugin-defaults).

The failed load is reported: `error` is set on the runtime and every composable, loading ends, `onError` is called once for that failure, and `runtime.isReady` stays `false`. The same holds when a read is what loads the rules: with `preload: false`, or once `cacheTtl` has passed. A failed load there sets `error` and calls `onError` once, and `isReady` isn't changed: only a failed preload makes it `false`, because composables already show their defaults, or the old rules the SDK keeps serving. `error` clears when a later load succeeds, and a runtime whose preload failed is ready again. A failed `refresh()` also sets `error`, calls `onError` and rethrows, and leaves `isReady` as it was. This needs `@zenmanage/sdk` 5.2.0 or later. With an earlier version a failed load isn't reported.

`refresh()` also throws, so you can show a retry:

```ts
const { refresh, error } = useZenmanage();

if (error.value) {
  await refresh().catch(() => undefined);
}
```

## Server-Side Rendering

On the server, composables load their flags while Vue renders (`onServerPrefetch`), so the HTML carries the real values. Three things to know:

- The server needs a `srv_` key, read from a server-only environment variable. The browser needs a `cli_` key.
- On the server the plugin shares one client between requests, so the rules are fetched once, not once per request. With `@zenmanage/sdk` 5.1.0 or later they are also parsed once per cache lifetime; with earlier versions every request parses them again. Server clients cache rules for 60 seconds unless you set `cacheTtl`.
- The browser has to start from the same values, or hydration mismatches. After rendering, ask the runtime for the flags the page read and give them to the browser's plugin.

```ts
// Server, once per request
const plugin = createZenmanagePlugin({
  environmentToken: process.env.ZENMANAGE_SERVER_KEY!,
  context,
});
app.use(plugin);
const html = await renderToString(app);
const bootstrap = buildBootstrapScript(await plugin.runtime.getBootstrapPayload());
// Put `bootstrap` in the page after the app markup.

// Browser, with a cli_ key
app.use(createZenmanagePlugin({ environmentToken: 'cli_your_client_key_here' }));
```

The browser's plugin reads that `<script>` tag by itself. The payload holds only the flags the page read, and the context only if you ask for it with `getBootstrapPayload({ includeContext: true })`. The browser starts from the server's values, then switches to its own once its rules load, including rules that hold no flags: your defaults show then. If they never load, or the load fails, the server's values stay. A server value of another type than your default shows as the server read it: `false`, `0`, `''`, `{}` or `[]`. Telling the two apart needs `@zenmanage/sdk` 5.2.0 or later: with an earlier version, rules with no flags also keep the server's values.

See [docs/SSR.md](docs/SSR.md) for Vite SSR and Nuxt in full.

## Examples

See [examples/README.md](examples/README.md) for runnable examples matching the core SDK use-cases:

- `simple-flags.ts`
- `context-based-flags.ts`
- `ab-testing.ts`
- `defaults.ts`
- `caching.ts`
- `percentage-rollouts.ts`
- `json-flags.ts`
- `flag-gate.ts`

And the framework setups:

- `vite-app.ts`
- `vite-ssr-server.ts` and `vite-ssr-client.ts`
- `nuxt-plugin.ts`

## Development

```bash
npm install
npm run validate
```

Useful commands:

- `npm run lint`
- `npm run type-check`
- `npm run test:coverage`
- `npm run build`
- `npm run test:smoke`

## Smoke App

A local integration smoke app lives in `examples/smoke-app`. It installs the packed package into a copy of the app and runs the real `@zenmanage/sdk` against a faked API, covering:

- the plugin and every composable
- `FlagGate`
- server rendering and hydration

Run it with:

```bash
npm run test:smoke
```

`SMOKE_VUE_VERSION=3.4 npm run test:smoke` runs it on another Vue version. Vue 3.4 is the oldest this package supports.

## Releases

Releases go out through Changesets via:

- `.changeset/config.json`
- `.github/workflows/release.yml`

See [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

## License

MIT
