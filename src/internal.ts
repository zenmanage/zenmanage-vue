import type { DefaultsCollection, FlagManager, FlagValue } from '@zenmanage/sdk';
import type { ShallowRef } from 'vue';
import type { ZenmanageRuntime } from './types';

/**
 * Bookkeeping the composables share with their runtime. Kept out of the public runtime type:
 * it isn't API.
 */
export interface RuntimeInternals {
  /** The flags the composables have read, for `runtime.getBootstrapPayload()`. */
  evaluated: Map<string, FlagValue>;
  /**
   * Which flags the loaded rules contain, or `null` until they have loaded. Never a default the
   * SDK served because they couldn't load (see `loadedFlags`). Tells "the live value" apart from
   * "the SDK fell back to the default because nothing loaded".
   */
  live: ShallowRef<ReadonlySet<string> | null>;
  /**
   * Whether the current manager's rules have loaded without a failure, as an SDK that reports
   * failures (`getLoadError()`, `@zenmanage/sdk` 5.2.0) can say. Stays true after a later failed
   * reload: the rules already in memory keep answering. Without it an empty `live` can't be told
   * apart from a load that failed. Reads the manager on every call, so it follows a context
   * change inside a computed.
   */
  loadVerified: () => boolean;
  /**
   * The `defaults` the app configured, without the entries taken from a bootstrap payload. Those
   * are the server's answers to its own reads, for the user it rendered for, so a read that names
   * no default doesn't fall back to them: the payload only seeds what shows until the rules load.
   * Reads the option on every call, so a ref or getter is followed inside a computed.
   */
  configuredDefaults: () => DefaultsCollection | undefined;
  /**
   * The manager the bootstrap payload was evaluated for. Once the context or defaults change
   * the runtime has another one, and the server's values no longer apply to it.
   */
  seedManager: FlagManager;
  /**
   * Call after a read that may have loaded the rules (`manager.single()`), with the manager that
   * made it. Reports a failed load through `error` and `onError`, and clears `error` once a load
   * has succeeded.
   */
  checkLoad: (manager: FlagManager) => void;
}

const internals = new WeakMap<ZenmanageRuntime, RuntimeInternals>();

export function registerInternals(runtime: ZenmanageRuntime, value: RuntimeInternals): void {
  internals.set(runtime, value);
}

export function internalsOf(runtime: ZenmanageRuntime): RuntimeInternals {
  const value = internals.get(runtime);

  if (!value) {
    throw new Error('This Zenmanage runtime was not created by createZenmanagePlugin().');
  }

  return value;
}
