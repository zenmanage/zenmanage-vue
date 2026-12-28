// @vitest-environment jsdom
import { Context, DefaultsCollection } from '@zenmanage/sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { useFlag, useVariant } from '../src/composables';
import { flag, installFakeApi, type FakeApi } from './fakeApi';
import { mountComposable, settled } from './helpers';

// After a failed rules load `@zenmanage/sdk` waits before it asks the API again. The runtime
// copies the SDK's flag manager for each context and each set of defaults, so these tests run the
// real SDK and count requests: a copy must not start the wait over, or skip it.

/** The SDK tries a load three times before it counts as failed. */
const REQUESTS_PER_FAILED_LOAD = 3;
const WAIT_MS = 30_000;

let api: FakeApi;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  api = installFakeApi([flag('checkout', 'one-page')]);
});

function mountForUser(preload = true) {
  const userId = ref('user-1');
  const banner = ref('none');
  const { result, plugin } = mountComposable(
    () => ({ checkout: useFlag('checkout', 'fallback'), banner: useVariant('banner') }),
    {
      preload,
      context: () => Context.single('user', userId.value),
      defaults: () => DefaultsCollection.fromObject({ banner: banner.value }),
    }
  );

  return {
    result,
    runtime: plugin.runtime,
    ready: () => settled(result.checkout, result.banner),
    /** Changes an option and waits until every composable has read through the new manager. */
    async change(apply: () => void): Promise<void> {
      const before = plugin.runtime.manager;
      apply();
      expect(plugin.runtime.manager).not.toBe(before);
      await settled(result.checkout, result.banner);
    },
    userId,
    banner,
  };
}

describe('the plugin in an outage', () => {
  it.each([
    ['with preload', true],
    ['with preload off', false],
  ])('makes no request for a new context or new defaults during the wait, %s', async (_, on) => {
    api.goOffline();
    const { result, runtime, ready, change, userId, banner } = mountForUser(on);
    await ready();
    expect(runtime.error.value).toBeInstanceOf(Error);
    expect(api.requests).toHaveLength(REQUESTS_PER_FAILED_LOAD);

    await change(() => (userId.value = 'user-2'));
    await change(() => (userId.value = 'user-3'));
    await change(() => (banner.value = 'winter'));

    expect(result.banner.variant.value).toBe('winter');
    expect(result.checkout.value.value).toBe('fallback');
    expect(runtime.error.value).toBeInstanceOf(Error);
    expect(api.requests).toHaveLength(REQUESTS_PER_FAILED_LOAD);
  });

  it('asks the API again, once, for a new context after the wait', async () => {
    api.goOffline();
    const { ready, change, userId } = mountForUser();
    await ready();

    vi.setSystemTime(Date.now() + WAIT_MS - 1000);
    await change(() => (userId.value = 'user-2'));
    expect(api.requests).toHaveLength(REQUESTS_PER_FAILED_LOAD);

    vi.setSystemTime(Date.now() + 2000);
    await change(() => (userId.value = 'user-3'));
    expect(api.requests).toHaveLength(2 * REQUESTS_PER_FAILED_LOAD);
  });

  it('keeps the rules when a refresh() fails, and makes no request for a new context after it', async () => {
    const { result, runtime, ready, change, userId } = mountForUser();
    await ready();
    expect(result.checkout.value.value).toBe('one-page');

    api.goOffline();
    api.requests.length = 0;
    await expect(runtime.refresh()).rejects.toThrow('fetch failed');
    await change(() => (userId.value = 'user-2'));

    expect(result.checkout.value.value).toBe('one-page');
    expect(api.requests).toHaveLength(REQUESTS_PER_FAILED_LOAD);
  });

  it.each([
    ['hold flags', [flag('checkout', 'one-page')], 'one-page'],
    ['hold no flags', [], 'fallback'],
  ])(
    'stays ready for a new context or new defaults after a failed refresh(), when the rules %s',
    async (_, listed, value) => {
      api.setFlags(listed);
      const { result, runtime, ready, change, userId, banner } = mountForUser();
      await ready();
      expect(runtime.isReady.value).toBe(true);

      api.goOffline();
      await expect(runtime.refresh()).rejects.toThrow('fetch failed');
      const failure = runtime.error.value;
      expect(failure).toBeInstanceOf(Error);

      for (const apply of [() => (userId.value = 'user-2'), () => (banner.value = 'winter')]) {
        await change(apply);
        expect(runtime.isReady.value).toBe(true);
        expect(runtime.error.value).toBe(failure);
        expect(result.checkout.value.value).toBe(value);
      }
    }
  );

  it('stays not ready for a new context or new defaults when no rules ever loaded', async () => {
    api.goOffline();
    const { runtime, ready, change, userId, banner } = mountForUser();
    await ready();
    expect(runtime.isReady.value).toBe(false);

    await change(() => (userId.value = 'user-2'));
    expect(runtime.isReady.value).toBe(false);
    await change(() => (banner.value = 'winter'));
    expect(runtime.isReady.value).toBe(false);
  });
});
