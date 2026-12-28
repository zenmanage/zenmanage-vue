// @vitest-environment jsdom
import { DefaultsCollection, FlagManager, Zenmanage } from '@zenmanage/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, ref } from 'vue';
import { createZenmanagePlugin } from '../src/plugin';
import { useFlag } from '../src/composables';
import { flag, installFakeApi } from './fakeApi';
import { CLIENT_KEY, mountComposable, settled } from './helpers';

/**
 * The SDK serves defaults instead of throwing when it can't load the rules, and keeps the reason in
 * `getLoadError()`. The plugin reads it after each load and after each read that may have loaded
 * the rules, so a failed load shows as `error` and `onError` instead of looking like an
 * environment with no flags.
 */

const CACHE_TTL = 60;
/** More than the SDK's pause after a failed load (30 seconds), and than `CACHE_TTL`. */
const PAST_TTL_MS = (CACHE_TTL + 1) * 1000;
const PAST_PAUSE_MS = 31_000;

/** Fake `Date` for the SDK's TTL and pause, which are compared with the clock. */
function useClock(): { advance: (ms: number) => void } {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  return { advance: (ms) => vi.setSystemTime(Date.now() + ms) };
}

function installed(options: Partial<Parameters<typeof createZenmanagePlugin>[0]> = {}) {
  const plugin = createZenmanagePlugin({
    environmentToken: CLIENT_KEY,
    enableUsageReporting: false,
    cacheTtl: CACHE_TTL,
    ...options,
  });
  createApp({ render: () => null }).use(plugin);
  return plugin.runtime;
}

/** A plugin whose API is unreachable, so its first load fails. */
async function offlineRuntime(options: Partial<Parameters<typeof createZenmanagePlugin>[0]> = {}) {
  installFakeApi([flag('promo', false)]).goOffline();
  const onError = vi.fn();
  const runtime = installed({ onError, ...options });
  await runtime.whenReady();

  return { runtime, onError };
}

describe('a failed rules load', () => {
  const clock = useClock();

  it('sets error, ends loading and calls onError once, while the default is served', async () => {
    installFakeApi([flag('promo', false)]).goOffline();
    const onError = vi.fn();

    const { result, plugin } = mountComposable(() => useFlag('promo', true), { onError });
    await settled(result);

    expect(result.value.value).toBe(true);
    expect(result.error.value?.message).toContain('fetch failed');
    expect(plugin.runtime.error.value).toBe(result.error.value);
    expect(plugin.runtime.isLoading.value).toBe(false);
    expect(plugin.runtime.isReady.value).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(plugin.runtime.error.value);
  });

  it('does not call onError again when a re-load meets the same failure', async () => {
    const { runtime, onError } = await offlineRuntime();
    const first = runtime.error.value;

    // Inside the SDK's pause after a failure the same error object comes back
    await expect(runtime.preload()).rejects.toBe(first);
    await expect(runtime.preload()).rejects.toBe(first);

    expect(first).toBeInstanceOf(Error);
    expect(runtime.error.value).toBe(first);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('reports a new failure once the SDK has tried again', async () => {
    const { runtime, onError } = await offlineRuntime();
    const first = runtime.error.value;

    clock.advance(PAST_PAUSE_MS);
    await expect(runtime.preload()).rejects.toThrow();

    expect(runtime.error.value).not.toBe(first);
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it('clears error and becomes ready when a later load succeeds', async () => {
    const { runtime, onError } = await offlineRuntime();
    expect(runtime.error.value).not.toBeNull();

    installFakeApi([flag('promo', false)]);
    clock.advance(PAST_PAUSE_MS);
    await expect(runtime.preload()).resolves.toBeUndefined();

    expect(runtime.error.value).toBeNull();
    expect(runtime.isReady.value).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('reports a failure again after a success in between', async () => {
    const { runtime, onError } = await offlineRuntime();

    installFakeApi([flag('promo', false)]);
    clock.advance(PAST_PAUSE_MS);
    await runtime.preload();

    installFakeApi([flag('promo', false)]).goOffline();
    await expect(runtime.refresh()).rejects.toThrow('fetch failed');

    expect(runtime.error.value?.message).toContain('fetch failed');
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it('is not reported twice when a new context meets the same failure', async () => {
    installFakeApi([flag('promo', false)]).goOffline();
    const onError = vi.fn();
    const defaults = ref<Record<string, boolean>>({ a: true });
    const runtime = installed({
      onError,
      defaults: () => DefaultsCollection.fromObject(defaults.value),
    });
    await runtime.whenReady();
    const first = runtime.error.value;

    defaults.value = { a: false };
    await runtime.whenReady();

    // The same SDK failure, seen through a new manager that shares the rules: one report
    expect(runtime.error.value).toBe(first);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});

describe('a failed load that a read triggers', () => {
  const clock = useClock();

  it('is reported by the first read when preload is off', async () => {
    installFakeApi([flag('promo', false)]).goOffline();
    const onError = vi.fn();

    const { result, plugin } = mountComposable(() => useFlag('promo', true), {
      onError,
      preload: false,
      cacheTtl: CACHE_TTL,
    });
    await vi.waitFor(() => expect(result.error.value).not.toBeNull());

    expect(result.value.value).toBe(true);
    expect(result.error.value?.message).toContain('fetch failed');
    expect(plugin.runtime.error.value).toBe(result.error.value);
    expect(plugin.runtime.isReady.value).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('is reported once however many composables read', async () => {
    installFakeApi([flag('promo', false)]).goOffline();
    const onError = vi.fn();

    const { result } = mountComposable(
      () => ({ a: useFlag('promo', true), b: useFlag('beta', false), c: useFlag('gamma', 'x') }),
      { onError, preload: false, cacheTtl: CACHE_TTL }
    );
    await vi.waitFor(() => expect(result.c.error.value).not.toBeNull());
    await settled(result.a, result.b, result.c);

    expect(result.a.error.value).toBe(result.b.error.value);
    expect(result.b.error.value).toBe(result.c.error.value);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('is reported when a reload after cacheTtl fails, and the old rules keep serving', async () => {
    const api = installFakeApi([flag('promo', true), flag('beta', 'on')]);
    const onError = vi.fn();
    const key = ref('promo');

    const { result, plugin } = mountComposable(() => useFlag(key, false), {
      onError,
      cacheTtl: CACHE_TTL,
    });
    await settled(result);
    expect(result.value.value).toBe(true);
    expect(onError).not.toHaveBeenCalled();

    api.goOffline();
    clock.advance(PAST_TTL_MS);
    key.value = 'beta';
    await vi.waitFor(() => expect(result.error.value).not.toBeNull());

    expect(result.error.value?.message).toContain('fetch failed');
    expect(plugin.runtime.error.value).toBe(result.error.value);
    expect(onError).toHaveBeenCalledTimes(1);

    // The same failure seen again by another read inside the pause
    key.value = 'promo';
    await vi.waitFor(() => expect(result.value.value).toBe(true));
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('clears error when a later read loads the rules', async () => {
    const api = installFakeApi([flag('promo', true)]);
    const key = ref('promo');
    const { result, plugin } = mountComposable(() => useFlag(key, false), {
      onError: vi.fn(),
      cacheTtl: CACHE_TTL,
    });
    await settled(result);

    api.goOffline();
    clock.advance(PAST_TTL_MS);
    key.value = 'other';
    await vi.waitFor(() => expect(plugin.runtime.error.value).not.toBeNull());

    installFakeApi([flag('promo', true)]);
    clock.advance(PAST_PAUSE_MS);
    key.value = 'promo';
    await vi.waitFor(() => expect(plugin.runtime.error.value).toBeNull());

    expect(result.error.value).toBeNull();
  });

  it('is reported again once the SDK has tried again and failed', async () => {
    installFakeApi([flag('promo', false)]).goOffline();
    const onError = vi.fn();
    const key = ref('promo');
    const { result } = mountComposable(() => useFlag(key, true), {
      onError,
      preload: false,
      cacheTtl: CACHE_TTL,
    });
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));

    clock.advance(PAST_PAUSE_MS);
    key.value = 'beta';
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(2));

    expect(result.error.value?.message).toContain('fetch failed');
  });
});

describe('a load that succeeds', () => {
  it('reports no error', async () => {
    installFakeApi([flag('promo', true)]);
    const onError = vi.fn();

    const { result, plugin } = mountComposable(() => useFlag('promo', false), { onError });
    await settled(result);

    expect(result.value.value).toBe(true);
    expect(result.error.value).toBeNull();
    expect(plugin.runtime.isReady.value).toBe(true);
    expect(onError).not.toHaveBeenCalled();
  });

  it('reports no error for an environment with no flags', async () => {
    installFakeApi([]);
    const onError = vi.fn();
    const runtime = installed({ onError });

    await runtime.whenReady();

    expect(runtime.error.value).toBeNull();
    expect(runtime.isReady.value).toBe(true);
    expect(onError).not.toHaveBeenCalled();
  });

  it('reports no error for a read that finds no such flag, with preload off', async () => {
    installFakeApi([flag('promo', true)]);
    const onError = vi.fn();

    const { result } = mountComposable(() => useFlag('missing', false), {
      onError,
      preload: false,
    });
    await settled(result);

    expect(result.error.value).toBeNull();
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('with a mock manager that has no getLoadError()', () => {
  const original = Object.getOwnPropertyDescriptor(FlagManager.prototype, 'getLoadError');

  beforeEach(() => {
    Object.defineProperty(FlagManager.prototype, 'getLoadError', {
      value: undefined,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    if (original) {
      Object.defineProperty(FlagManager.prototype, 'getLoadError', original);
    }
  });

  it('reports no error after a failed preload, as before', async () => {
    installFakeApi([flag('promo', false)]).goOffline();
    const onError = vi.fn();
    const client = new Zenmanage({ environmentToken: CLIENT_KEY });

    const runtime = installed({ client, onError });
    await runtime.whenReady();

    expect(runtime.error.value).toBeNull();
    expect(runtime.isReady.value).toBe(true);
    expect(onError).not.toHaveBeenCalled();
  });

  it('reports no error after a failed first read with preload off, and keeps a refresh error', async () => {
    const api = installFakeApi([flag('promo', true)]);
    const onError = vi.fn();
    const { result, plugin } = mountComposable(() => useFlag('promo', false), {
      onError,
      cacheTtl: CACHE_TTL,
    });
    await settled(result);

    api.goOffline();
    await expect(result.refresh()).rejects.toThrow('fetch failed');
    expect(onError).toHaveBeenCalledTimes(1);

    // A later read can't tell whether the load worked, so it leaves the refresh error alone
    const second = mountComposable(() => useFlag('promo', false), {
      client: plugin.runtime.client,
    });
    await settled(second.result);
    expect(plugin.runtime.error.value?.message).toContain('fetch failed');
  });
});

describe('how a failure and a recovery leave isReady', () => {
  const clock = useClock();

  it('leaves isReady alone when a lazy load fails', async () => {
    const api = installFakeApi([flag('promo', true)]);
    const key = ref('promo');
    const { result, plugin } = mountComposable(() => useFlag(key, false), {
      onError: vi.fn(),
      cacheTtl: CACHE_TTL,
    });
    await settled(result);
    expect(plugin.runtime.isReady.value).toBe(true);

    api.goOffline();
    clock.advance(PAST_TTL_MS);
    key.value = 'other';
    await vi.waitFor(() => expect(plugin.runtime.error.value).not.toBeNull());

    expect(plugin.runtime.isReady.value).toBe(true);
  });

  it('makes the runtime ready again when a composable read loads the rules after a failed preload', async () => {
    installFakeApi([flag('promo', true)]).goOffline();
    const key = ref('promo');
    const { result, plugin } = mountComposable(() => useFlag(key, false), {
      onError: vi.fn(),
      cacheTtl: CACHE_TTL,
    });
    await settled(result);
    expect(plugin.runtime.isReady.value).toBe(false);

    installFakeApi([flag('promo', true)]);
    clock.advance(PAST_PAUSE_MS);
    key.value = 'again';
    await vi.waitFor(() => expect(plugin.runtime.error.value).toBeNull());

    expect(plugin.runtime.isReady.value).toBe(true);
    expect(result.error.value).toBeNull();
  });

  it('leaves isReady alone when an explicit refresh fails', async () => {
    const api = installFakeApi([flag('promo', true)]);
    const { result, plugin } = mountComposable(() => useFlag('promo', false), {
      onError: vi.fn(),
    });
    await settled(result);

    api.goOffline();
    await expect(result.refresh()).rejects.toThrow('fetch failed');

    expect(plugin.runtime.isReady.value).toBe(true);
  });
});

describe('a refresh that rejects with something that is not an Error', () => {
  it('reports the SDK-wrapped error once, even when a read sees the failure afterwards', async () => {
    installFakeApi([flag('promo', true)]);
    const onError = vi.fn();
    const key = ref('promo');
    const { result, plugin } = mountComposable(() => useFlag(key, false), { onError });
    await settled(result);

    const wrapped = new Error('boom');
    vi.spyOn(FlagManager.prototype, 'refreshRules').mockImplementation(async function (
      this: FlagManager
    ) {
      // What the SDK does: keeps the wrapped error, throws the original value
      (this as unknown as { rules: { loadError: Error } }).rules.loadError = wrapped;
      throw 'boom';
    });

    await expect(result.refresh()).rejects.toBe(wrapped);
    key.value = 'other';
    await vi.waitFor(() => expect(result.key.value).toBe('other'));
    await settled(result);

    expect(plugin.runtime.error.value).toBe(wrapped);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(wrapped);
  });
});
