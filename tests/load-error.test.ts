// @vitest-environment jsdom
import { DefaultsCollection, FlagManager, Zenmanage } from '@zenmanage/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, ref } from 'vue';
import { createZenmanagePlugin } from '../src/plugin';
import { useFlag } from '../src/composables';
import { flag, installFakeApi } from './fakeApi';
import { CLIENT_KEY, mountComposable, settled } from './helpers';

/**
 * The SDK serves defaults instead of throwing when it can't load the rules, and keeps the reason in
 * `getLoadError()`. The plugin reads it after each load, so a failed load shows as `error` and
 * `onError` instead of looking like an environment with no flags.
 */

function installed(options: Parameters<typeof createZenmanagePlugin>[0]) {
  const plugin = createZenmanagePlugin({ enableUsageReporting: false, ...options });
  createApp({ render: () => null }).use(plugin);
  return plugin.runtime;
}

describe('a failed rules load', () => {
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
    installFakeApi([flag('promo', false)]).goOffline();
    const onError = vi.fn();
    const runtime = installed({ environmentToken: CLIENT_KEY, onError });
    await runtime.whenReady();
    const first = runtime.error.value;

    // Inside the SDK's pause after a failure the same error object comes back
    await expect(runtime.preload()).rejects.toBe(first);
    await expect(runtime.preload()).rejects.toBe(first);

    expect(first).toBeInstanceOf(Error);
    expect(runtime.error.value).toBe(first);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('reports a new failure once the SDK has tried again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      installFakeApi([flag('promo', false)]).goOffline();
      const onError = vi.fn();
      const runtime = installed({ environmentToken: CLIENT_KEY, onError });
      await runtime.whenReady();
      const first = runtime.error.value;

      vi.setSystemTime(Date.now() + 31_000);
      await expect(runtime.preload()).rejects.toThrow();

      expect(runtime.error.value).not.toBe(first);
      expect(onError).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears error and becomes ready when a later load succeeds', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const api = installFakeApi([flag('promo', false)]);
      api.goOffline();
      const onError = vi.fn();
      const runtime = installed({ environmentToken: CLIENT_KEY, onError });
      await runtime.whenReady();
      expect(runtime.error.value).not.toBeNull();

      installFakeApi([flag('promo', false)]);
      vi.setSystemTime(Date.now() + 31_000);
      await expect(runtime.preload()).resolves.toBeUndefined();

      expect(runtime.error.value).toBeNull();
      expect(runtime.isReady.value).toBe(true);
      expect(onError).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a failure again after a success in between', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      installFakeApi([flag('promo', false)]).goOffline();
      const onError = vi.fn();
      const runtime = installed({ environmentToken: CLIENT_KEY, onError });
      await runtime.whenReady();

      installFakeApi([flag('promo', false)]);
      vi.setSystemTime(Date.now() + 31_000);
      await runtime.preload();

      installFakeApi([flag('promo', false)]).goOffline();
      await expect(runtime.refresh()).rejects.toThrow('fetch failed');

      expect(runtime.error.value?.message).toContain('fetch failed');
      expect(onError).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is not reported when preload is off, because nothing was loaded', async () => {
    installFakeApi([flag('promo', false)]).goOffline();
    const onError = vi.fn();

    const { result, plugin } = mountComposable(() => useFlag('promo', true), {
      onError,
      preload: false,
    });
    await settled(result);

    expect(plugin.runtime.error.value).toBeNull();
    expect(onError).not.toHaveBeenCalled();
  });

  it('is not reported twice when a new context meets the same failure', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      installFakeApi([flag('promo', false)]).goOffline();
      const onError = vi.fn();
      const defaults = ref<Record<string, boolean>>({ a: true });
      const runtime = installed({
        environmentToken: CLIENT_KEY,
        onError,
        defaults: () => {
          return DefaultsCollection.fromObject(defaults.value);
        },
      });
      await runtime.whenReady();
      const first = runtime.error.value;

      defaults.value = { a: false };
      await runtime.whenReady();

      // The same SDK failure, seen through a new manager that shares the rules: one report
      expect(runtime.error.value).toBe(first);
      expect(onError).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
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
    const runtime = installed({ environmentToken: CLIENT_KEY, onError });

    await runtime.whenReady();

    expect(runtime.error.value).toBeNull();
    expect(runtime.isReady.value).toBe(true);
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('with an SDK that has no getLoadError()', () => {
  const original = Object.getOwnPropertyDescriptor(FlagManager.prototype, 'getLoadError');

  afterEach(() => {
    if (original) {
      Object.defineProperty(FlagManager.prototype, 'getLoadError', original);
    }
  });

  it('reports no error after a failed load, as before', async () => {
    Object.defineProperty(FlagManager.prototype, 'getLoadError', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    installFakeApi([flag('promo', false)]).goOffline();
    const onError = vi.fn();
    const client = new Zenmanage({ environmentToken: CLIENT_KEY });

    const runtime = installed({ client, onError });
    await runtime.whenReady();

    expect(runtime.error.value).toBeNull();
    expect(runtime.isReady.value).toBe(true);
    expect(onError).not.toHaveBeenCalled();
  });
});
