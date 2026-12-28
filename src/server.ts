import { DefaultsCollection, type Flag, type FlagManager, type FlagValue } from '@zenmanage/sdk';
import { buildBootstrapPayload } from './bootstrap';
import { createServerClient } from './client';
import { loadedFlags } from './loaded-flags';
import { readFlag } from './read';
import type {
  BootstrapPayload,
  ServerBootstrapInput,
  ServerFlagInput,
  ServerFlagsInput,
  VueFlagsRuntime,
  WidenFlagValue,
} from './types';

export { mergeDefaults } from './defaults';
export { clearServerClients, createServerClient } from './client';

export function createServerRuntime(options: ServerFlagsInput): VueFlagsRuntime {
  const client = createServerClient(options);

  // Every call gets its own copy of the client's manager, so one request's context and defaults
  // never reach another's. With `@zenmanage/sdk` 5.1.0 or later the copy shares the client's
  // rules and their expiry, so the rules are parsed once per cache lifetime. Earlier versions
  // make each copy read the shared cache and parse the rules itself, on every call.
  let manager = client.flags().withDefaults(options.defaults ?? new DefaultsCollection());

  if (options.context) {
    manager = manager.withContext(options.context);
  }

  return { client, manager };
}

export function createServerManager(options: ServerFlagsInput): FlagManager {
  return createServerRuntime(options).manager;
}

export async function getServerFlag(input: ServerFlagInput): Promise<Flag> {
  const manager = createServerManager(input);
  return manager.single(input.key, input.defaultValue);
}

/**
 * Evaluates every flag. When the rules can't be loaded, the list holds what `manager.all()` in
 * `@zenmanage/sdk` answers then: your `defaults`, or nothing with version 5.3.2 or earlier.
 */
export async function getServerFlags(input: ServerFlagsInput): Promise<Flag[]> {
  const manager = createServerManager(input);
  return manager.all();
}

export async function preloadServerFlags(input: ServerFlagsInput): Promise<FlagManager> {
  const manager = createServerManager(input);
  await manager.all();
  return manager;
}

/**
 * Evaluates a flag and returns its value as the type of `fallback`: a boolean, number or
 * string, or a JSON object or array. A literal fallback (`'control'`, `false`) gives the
 * widened type (`string`, `boolean`), so the result can be compared with other values. A flag of
 * another type isn't converted: it reads as `false`, `0`, `''`, `{}` or `[]`.
 *
 * `fallback` is also the default, for a flag that doesn't exist or when the API can't be
 * reached. A `defaultValue` in `input`, or an entry for the key in `input.defaults`, is more
 * specific and wins over it.
 */
export async function getFlagValue<T extends FlagValue>(
  input: ServerFlagInput,
  fallback: T
): Promise<WidenFlagValue<T>> {
  // The SDK prefers an inline default over a defaults collection, so the fallback only goes in
  // when nothing else would supply one. Otherwise it would override the collection's entry.
  const hasOwnDefault = input.defaultValue !== undefined || input.defaults?.has(input.key) === true;
  const flag = await getServerFlag(hasOwnDefault ? input : { ...input, defaultValue: fallback });

  return readFlag(flag, fallback);
}

/**
 * Evaluates flags on the server and packages them for the browser's plugin. Pass `keys` to
 * send only the flags the page reads. The payload holds only flags from the rules, never your
 * `defaults`, so it is empty when no rules could be loaded.
 */
export async function getBootstrapPayload(input: ServerBootstrapInput): Promise<BootstrapPayload> {
  const flags = await loadedFlags(createServerManager(input));
  const wanted = input.keys ? new Set(input.keys) : null;

  return buildBootstrapPayload(
    flags.filter((flag) => wanted === null || wanted.has(flag.getKey())),
    { context: input.includeContext ? input.context : undefined }
  );
}
