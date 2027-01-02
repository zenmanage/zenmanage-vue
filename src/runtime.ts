import {
  DefaultsCollection,
  type Context,
  type FlagManager,
  type FlagValue,
  type Zenmanage,
} from '@zenmanage/sdk';
import {
  effectScope,
  isRef,
  computed,
  ref,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter,
} from 'vue';
import {
  buildBootstrapPayload,
  contextFromBootstrapPayload,
  defaultsFromBootstrapPayload,
  readBootstrapPayloadFromDocument,
  peekValue,
} from './bootstrap';
import { createPluginClient } from './client';
import { describeDefaults, mergeDefaults } from './defaults';
import { registerInternals } from './internal';
import { loadedFlags } from './loaded-flags';
import {
  DEFAULT_BOOTSTRAP_ELEMENT_ID,
  type BootstrapPayload,
  type RuntimeBootstrapOptions,
  type ZenmanagePluginOptions,
  type ZenmanageRuntime,
} from './types';

/**
 * Clients whose rules have loaded at least once. `@zenmanage/sdk` keeps loaded rules when a later
 * load fails, and every manager made from the client shares them, so a new context or new defaults
 * still has rules to answer from. A list of flags alone can't say so: rules may hold no flags.
 */
const clientsWithRules = new WeakSet<Zenmanage>();

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Why the manager's last rules load failed, or `null` if it didn't. `all()` and `single()` serve
 * defaults instead of throwing when the rules can't be loaded, so this is the only way to see it.
 * A mock manager in an app's tests may have no `getLoadError()`: then this returns `undefined`
 * ("it can't say") rather than `null` ("it didn't fail").
 */
function loadErrorOf(manager: FlagManager): Error | null | undefined {
  const { getLoadError } = manager as Partial<FlagManager>;

  return getLoadError ? (getLoadError.call(manager) ?? null) : undefined;
}

function isReactive(source: MaybeRefOrGetter<unknown>): boolean {
  return isRef(source) || typeof source === 'function';
}

function describeContext(context: Context | undefined): string {
  return context === undefined ? '' : JSON.stringify(context);
}

function resolveBootstrap(options: ZenmanagePluginOptions): BootstrapPayload | null {
  if (options.bootstrap !== undefined) {
    return options.bootstrap;
  }

  return readBootstrapPayloadFromDocument(
    options.bootstrapElementId ?? DEFAULT_BOOTSTRAP_ELEMENT_ID
  );
}

export function createRuntime(options: ZenmanagePluginOptions): ZenmanageRuntime {
  const client = options.client ?? createPluginClient(options);
  const preloadEnabled = options.preload !== false;
  const bootstrap = resolveBootstrap(options);
  const bootstrapDefaults = defaultsFromBootstrapPayload(bootstrap);

  // Without an explicit context the browser evaluates for the user the server evaluated for.
  // Only when no `context` option was given at all: a ref that becomes undefined (a user
  // logging out) means "no context", not "the server's user".
  const currentContext = (): Context | undefined =>
    options.context === undefined
      ? contextFromBootstrapPayload(bootstrap)
      : toValue(options.context);
  // The server's values are answers for the user it rendered for: the context the payload carries,
  // or, when it carries none, the one this page started with. Once the context is anything else
  // (someone else signed in) they would hand that user the previous user's targeted answers
  // whenever the rules can't load or hold no such flag, so they are dropped, and they stay
  // dropped if the context later goes back, because by then they are stale.
  const seedContextSignature = describeContext(
    contextFromBootstrapPayload(bootstrap) ?? currentContext()
  );
  let bootstrapLapsed = false;
  const currentDefaults = (): DefaultsCollection | undefined => {
    if (!bootstrapLapsed && describeContext(currentContext()) !== seedContextSignature) {
      bootstrapLapsed = true;
    }

    return mergeDefaults(
      toValue(options.defaults),
      bootstrapLapsed ? undefined : bootstrapDefaults
    );
  };

  // The manager is copied even without a context or defaults, so this app's context and defaults
  // never reach the client's own manager, which other callers of the same client share. The copy
  // shares the client's rules, their expiry and the wait after a failed load.
  const buildManager = (): FlagManager => {
    let manager = client.flags().withDefaults(currentDefaults() ?? new DefaultsCollection());
    const context = currentContext();

    if (context) {
      manager = manager.withContext(context);
    }

    return manager;
  };

  const manager = shallowRef<FlagManager>(buildManager());
  const isReady = ref(!preloadEnabled);
  const isLoading = ref(preloadEnabled);
  const error = ref<Error | null>(null);
  const revision = ref(0);

  /** Which flags the loaded rules contain, to tell "the live value" from "fell back to a default". */
  const live = shallowRef<ReadonlySet<string> | null>(null);
  const evaluated = new Map<string, FlagValue>();
  /**
   * The manager whose rules have loaded and been reported as working, at least once. Once set it
   * stays: a later failed reload or refresh keeps serving the rules already in memory, so it must
   * not bring a server-rendered value back. Another manager (a new context) starts unverified.
   */
  const verifiedLoad = shallowRef<FlagManager | null>(null);
  let sequence = 0;
  // The SDK keeps returning the same error object until a later attempt replaces it, so the same
  // object seen again (a re-prime during the pause after a failure) is not a new failure.
  let lastReported: Error | null = null;
  let initialLoad: Promise<void> = Promise.resolve();

  function report(failure: Error): void {
    if (failure !== lastReported) {
      lastReported = failure;
      options.onError?.(failure);
    }
  }

  /**
   * Remembers that the rules loaded without a failure. Only a manager with `getLoadError()` can
   * vouch for that, so a mock without it never counts: its empty list can't be told apart from a
   * failed load.
   */
  function verifyLoad(target: FlagManager): void {
    if (loadErrorOf(target) === null) {
      clientsWithRules.add(client);
      verifiedLoad.value = target;
    }
  }

  /**
   * Reads the SDK's load error after a read that may have loaded the rules: a composable's first
   * read when `preload` is off, or a reload once `cacheTtl` has passed. `error` and `onError`
   * then follow the SDK, once per failure, and `error` clears once a load succeeds. A failure here
   * leaves `isReady` alone, because only a failed preload makes it `false`: composables already
   * show their defaults, or the old rules the SDK keeps serving. A load that works makes a
   * runtime whose preload failed ready again.
   */
  function checkLoad(target: FlagManager): void {
    const loadError = loadErrorOf(target);

    // Another context's load, or a mock manager that can't say: nothing to learn from it
    if (target !== manager.value || loadError === undefined) {
      return;
    }

    if (loadError) {
      error.value = loadError;
      report(loadError);
    } else if (error.value !== null && !isLoading.value) {
      // A load that works: the failure is over, and a provider whose preload failed is ready again
      error.value = null;
      lastReported = null;
      isReady.value = true;
      verifyLoad(target);
    }
  }

  // Resolves whatever happens: the SDK serves defaults instead of throwing when it can't load
  // rules, and a load that fails, whether it throws or the SDK reports it afterwards, is reported
  // through `error` and `onError`.
  function load(): Promise<void> {
    sequence += 1;
    const current = sequence;
    const target = manager.value;

    live.value = null;
    error.value = null;

    if (!preloadEnabled) {
      isLoading.value = false;
      isReady.value = true;
      return Promise.resolve();
    }

    isLoading.value = true;
    isReady.value = false;

    return loadedFlags(target).then(
      (flags) => {
        if (current !== sequence) {
          return;
        }

        live.value = new Set(flags.map((flag) => flag.getKey()));
        isLoading.value = false;

        // The load failed, and the SDK serves what it has: older rules, or else the defaults
        const loadError = loadErrorOf(target);

        if (loadError) {
          error.value = loadError;
          // With rules from an earlier load the runtime is ready all the same
          isReady.value = flags.length > 0 || clientsWithRules.has(client);
          report(loadError);
          return;
        }

        lastReported = null;
        isReady.value = true;
        verifyLoad(target);
      },
      (loadError: unknown) => {
        if (current !== sequence) {
          return;
        }

        const resolved = toError(loadError);
        live.value = new Set();
        error.value = resolved;
        isLoading.value = false;
        isReady.value = false;
        report(resolved);
      }
    );
  }

  initialLoad = load();

  const scope = effectScope(true);

  // `context` and `defaults` are often built inline (`() => Context.single('user', id.value)`),
  // so compare them by content: a new-but-equal object must not replace the flag manager,
  // which would put every mounted composable back into its loading state.
  if (isReactive(options.context) || isReactive(options.defaults)) {
    scope.run(() => {
      const signature = computed(
        () => `${describeContext(currentContext())}|${describeDefaults(currentDefaults())}`
      );

      watch(
        signature,
        () => {
          manager.value = buildManager();
          initialLoad = load();
        },
        { flush: 'sync' }
      );
    });
  }

  // A background refresh deliberately doesn't set `isLoading`: composables keep serving their
  // last value while rules re-fetch, so gated UI doesn't unmount and remount on every refresh.
  async function refresh(): Promise<void> {
    const target = manager.value;

    try {
      await target.refreshRules();
      const flags = await loadedFlags(target);

      // The context changed while this ran: the new manager's own load is the one that counts.
      if (target !== manager.value) {
        return;
      }

      live.value = new Set(flags.map((flag) => flag.getKey()));
      isReady.value = true;
      error.value = null;
      lastReported = null;
      verifyLoad(target);
      revision.value += 1;
    } catch (refreshError) {
      // A rejection that isn't an Error is wrapped by the SDK too, and it is that object it will
      // keep returning from `getLoadError()`: using it keeps this one failure from being reported
      // a second time by the next read.
      const resolved =
        refreshError instanceof Error
          ? refreshError
          : (loadErrorOf(target) ?? toError(refreshError));

      if (target === manager.value) {
        error.value = resolved;
        report(resolved);
      }

      throw resolved;
    }
  }

  async function preload(): Promise<void> {
    initialLoad = load();
    await initialLoad;

    if (error.value) {
      throw error.value;
    }
  }

  async function getBootstrapPayload(
    payloadOptions: RuntimeBootstrapOptions = {}
  ): Promise<BootstrapPayload> {
    await initialLoad;

    let flags: Record<string, FlagValue>;

    if (payloadOptions.keys) {
      const wanted = new Set(payloadOptions.keys);
      const loaded = await loadedFlags(manager.value);
      flags = Object.fromEntries(
        loaded
          .filter((flag) => wanted.has(flag.getKey()))
          .map((flag) => [flag.getKey(), peekValue(flag)])
      );
    } else {
      // What the page displayed, including flags answered from a default: the browser has to
      // start from the same values or hydration won't match.
      flags = Object.fromEntries(evaluated);
    }

    return buildBootstrapPayload(flags, {
      context: payloadOptions.includeContext ? currentContext() : undefined,
    });
  }

  const runtime: ZenmanageRuntime = {
    client,
    get manager() {
      return manager.value;
    },
    get context() {
      return currentContext();
    },
    get defaults() {
      return currentDefaults();
    },
    bootstrap,
    isReady,
    isLoading,
    error,
    revision,
    preload,
    refresh,
    whenReady: () => initialLoad,
    getBootstrapPayload,
    dispose: () => scope.stop(),
  };

  registerInternals(runtime, {
    evaluated,
    live,
    loadVerified: () => verifiedLoad.value === manager.value,
    configuredDefaults: () => toValue(options.defaults),
    seedManager: manager.value,
    checkLoad,
  });

  return runtime;
}
