import type { Flag, FlagManager, FlagValue } from '@zenmanage/sdk';
import {
  computed,
  getCurrentInstance,
  onBeforeUnmount,
  onMounted,
  onServerPrefetch,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter,
} from 'vue';
import type { DefaultsCollection } from '@zenmanage/sdk';
import { useInjectedZenmanageRuntime } from './context';
import { internalsOf } from './internal';
import { readFlag, readPayloadValue } from './read';
import type { UseFlagResult, UseVariantResult, WidenFlagValue, ZenmanageRuntime } from './types';

interface Resolution<T> {
  key: string;
  manager: FlagManager;
  flag: Flag | null;
  value: T;
  error: Error | null;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

export function useZenmanage(): ZenmanageRuntime {
  return useInjectedZenmanageRuntime();
}

/**
 * What a read falls back to. With `fromCollection` the value is a plugin `defaults` entry and
 * isn't sent to the SDK, which answers a missing flag from the same entry on its own.
 */
interface Fallback<T extends FlagValue> {
  value: T;
  fromCollection: boolean;
}

/**
 * `resolveFallback` decides how the flag is read and what shows until it lands. It runs inside
 * a computed, so it follows the key and the plugin's configured `defaults`. With
 * `fromCollection` the returned `flag` and usage reports carry the entry as it is.
 */
function useEvaluation<T extends FlagValue>(
  key: MaybeRefOrGetter<string>,
  resolveFallback: (key: string, configured: DefaultsCollection | undefined) => Fallback<T>
): UseFlagResult<WidenFlagValue<T>> {
  const runtime = useZenmanage();
  const { evaluated, live, loadVerified, configuredDefaults, seedManager, checkLoad } =
    internalsOf(runtime);
  const currentKey = computed(() => toValue(key));
  const fallback = computed(() => resolveFallback(currentKey.value, configuredDefaults()));
  const defaultValue = computed(() => fallback.value.value);
  const resolution = shallowRef<Resolution<WidenFlagValue<T>> | null>(null);
  let evaluation = 0;
  let isDisposed = false;

  async function evaluate(): Promise<void> {
    // Wait for the plugin's preload so every composable reads from the warm cache instead of
    // each triggering its own rules fetch. If the preload failed, `isLoading` is false and the
    // composable settles on its default with the plugin's error surfaced.
    if (runtime.isLoading.value) {
      return;
    }

    evaluation += 1;
    const current = evaluation;
    const evaluatedKey = currentKey.value;
    const manager = runtime.manager;
    const { value: fallbackValue, fromCollection } = fallback.value;

    try {
      const flag = await manager.single(evaluatedKey, fromCollection ? undefined : fallbackValue);

      // The read may have loaded the rules (`preload: false`, or `cacheTtl` has passed)
      checkLoad(manager);

      if (current === evaluation && !isDisposed) {
        const value = readFlag(flag, fallbackValue);
        evaluated.set(evaluatedKey, value);
        resolution.value = { key: evaluatedKey, manager, flag, value, error: null };
      }
    } catch (error) {
      checkLoad(manager);

      if (current === evaluation && !isDisposed) {
        resolution.value = {
          key: evaluatedKey,
          manager,
          flag: null,
          value: fallbackValue as WidenFlagValue<T>,
          error: toError(error),
        };
      }
    }
  }

  // A result only counts for the key and manager that produced it. After either changes, the
  // previous result is ignored (never shown for the wrong key or context) until the new one
  // lands. A `revision` bump keeps the last value on screen while re-evaluating.
  const settled = computed(() => {
    const result = resolution.value;

    return result !== null && result.key === currentKey.value && result.manager === runtime.manager
      ? result
      : null;
  });

  // What the server evaluated for this key, while it's the best answer there is: the server's
  // value, read as the server read it (see `readPayloadValue`), until the browser's rules have loaded and its own evaluation replaces it. Without it
  // the browser would render the default first and swap, which doesn't match the server's
  // HTML. If the rules never load, or a load fails, the server's value stays. It applies only
  // to the manager it was evaluated for: after the context changes it's another user's answer.
  const seed = computed(() => {
    const flags = runtime.bootstrap?.flags;

    // A key the payload doesn't hold, even one every object inherits, such as `constructor`,
    // has no own property to read.
    const candidate =
      flags === undefined
        ? undefined
        : (Object.getOwnPropertyDescriptor(flags, currentKey.value)?.value as
            | FlagValue
            | undefined);

    if (candidate === undefined || runtime.manager !== seedManager) {
      return undefined;
    }

    // The SDK answers with no flags, rather than an error, when it can't reach the API. From
    // `@zenmanage/sdk` 5.2.0 it also keeps the reason, so an empty list from a load that worked
    // is an environment with no flags: the browser shows the caller's default, and a later failed
    // reload doesn't bring the server's value back. An earlier SDK can't say, so there an empty
    // list keeps the server's value, as does a load that failed.
    const loaded = live.value;
    const rulesLoaded = loaded !== null && (loaded.size > 0 || loadVerified());
    return rulesLoaded && settled.value !== null
      ? undefined
      : readPayloadValue(candidate, defaultValue.value);
  });

  const value = computed(() => {
    if (seed.value !== undefined) {
      return seed.value as WidenFlagValue<T>;
    }

    return settled.value ? settled.value.value : (defaultValue.value as WidenFlagValue<T>);
  });

  const isLoading = computed(
    () => seed.value === undefined && (runtime.isLoading.value || settled.value === null)
  );
  const error = computed(() => runtime.error.value ?? settled.value?.error ?? null);
  const flag = computed(() => settled.value?.flag ?? null);

  watch(
    [
      currentKey,
      () => runtime.manager,
      runtime.revision,
      runtime.isLoading,
      defaultValue,
      () => fallback.value.fromCollection,
    ],
    () => {
      void evaluate();
    }
  );

  if (getCurrentInstance()) {
    // The server awaits this before it renders, so the HTML carries the real value.
    onServerPrefetch(async () => {
      await runtime.whenReady();
      await evaluate();
    });
    onMounted(() => {
      void evaluate();
    });
    onBeforeUnmount(() => {
      isDisposed = true;
    });
  } else {
    void evaluate();
  }

  return {
    key: currentKey,
    value,
    flag,
    isLoading,
    error,
    refresh: runtime.refresh,
  };
}

export function useFlag<T extends FlagValue>(
  key: MaybeRefOrGetter<string>,
  defaultValue: T
): UseFlagResult<WidenFlagValue<T>> {
  const fallback: Fallback<T> = { value: defaultValue, fromCollection: false };

  return useEvaluation(key, () => fallback);
}

/**
 * A read whose caller may name no default. A named one wins, as an inline default does in
 * `@zenmanage/sdk`. Otherwise the plugin's `defaults` entry applies, then `builtIn`.
 */
function useOptionalDefault<T extends boolean | string>(
  key: MaybeRefOrGetter<string>,
  defaultValue: MaybeRefOrGetter<T | undefined>,
  builtIn: T,
  readEntry: (entry: FlagValue) => T
): UseFlagResult<WidenFlagValue<T>> {
  return useEvaluation<T>(key, (currentKey, configured) => {
    // `configured` holds only what the app configured: the bootstrap payload's entries aren't
    // defaults for other reads (see `RuntimeInternals.configuredDefaults`).
    const named = toValue(defaultValue);

    if (named !== undefined) {
      return { value: named, fromCollection: false };
    }

    const entry = configured?.get(currentKey);

    return entry === undefined
      ? { value: builtIn, fromCollection: false }
      : { value: readEntry(entry), fromCollection: true };
  });
}

/**
 * The read behind `useBooleanFlag` and `FlagGate`. Only a boolean `true` entry turns it on.
 * `defaultValue` may be a getter, so a gate follows its prop.
 */
export function useGateFlag(
  key: MaybeRefOrGetter<string>,
  defaultValue?: MaybeRefOrGetter<boolean | undefined>
): UseFlagResult<boolean> {
  return useOptionalDefault<boolean>(key, defaultValue, false, (entry) => entry === true);
}

export function useBooleanFlag(
  key: MaybeRefOrGetter<string>,
  defaultValue?: boolean
): UseFlagResult<boolean> {
  return useGateFlag(key, defaultValue);
}

export function useVariant(
  key: MaybeRefOrGetter<string>,
  defaultVariant?: string
): UseVariantResult {
  const result = useOptionalDefault<string>(key, defaultVariant, 'control', (entry) =>
    typeof entry === 'string' ? entry : ''
  );

  return {
    key: result.key,
    variant: result.value,
    flag: result.flag,
    isLoading: result.isLoading,
    error: result.error,
    refresh: result.refresh,
  };
}

export function useConfig<T extends FlagValue>(
  key: MaybeRefOrGetter<string>,
  defaultValue: T
): UseFlagResult<WidenFlagValue<T>> {
  return useFlag<T>(key, defaultValue);
}
