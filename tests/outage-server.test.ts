import { Context, DefaultsCollection } from '@zenmanage/sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSSRApp, defineComponent, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createZenmanagePlugin } from '../src/plugin';
import {
  getBootstrapPayload,
  getFlagValue,
  getServerFlag,
  getServerFlags,
  preloadServerFlags,
} from '../src/server';
import { FlagOutput } from './components';
import { flag, installFakeApi, type FakeApi } from './fakeApi';

// After a failed rules load `@zenmanage/sdk` waits before it asks the API again. Each server
// helper call, and each request that renders an app, gets its own copy of the shared client's flag
// manager, so these tests run the real SDK and count requests: with a wait per copy, a busy server
// would ask an API that is down several times per request.

/** The SDK tries a load three times before it counts as failed. */
const REQUESTS_PER_FAILED_LOAD = 3;
const WAIT_MS = 30_000;

let api: FakeApi;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  api = installFakeApi([flag('checkout', 'one-page')]);
  api.goOffline();
});

const inputFor = (userId: string) => ({
  environmentToken: 'srv_test_key',
  enableUsageReporting: false,
  context: Context.single('user', userId),
  defaults: DefaultsCollection.fromObject({ checkout: `default for ${userId}` }),
});

/** Every server helper once, each with its own context and defaults. */
async function callEveryHelper(userId: string): Promise<void> {
  const input = inputFor(userId);
  const expected = `default for ${userId}`;

  expect((await getServerFlag({ ...input, key: 'checkout' })).asString()).toBe(expected);
  expect(await getFlagValue({ ...input, key: 'checkout' }, '')).toBe(expected);
  expect((await getServerFlags(input)).map((each) => each.asString())).toEqual([expected]);
  expect((await getBootstrapPayload(input)).flags).toEqual({});
  await preloadServerFlags(input);
}

async function renderRequest(userId: string): Promise<string> {
  const app = createSSRApp(
    defineComponent({ render: () => h(FlagOutput, { flagKey: 'checkout', fallback: 'x' }) })
  );
  app.use(createZenmanagePlugin(inputFor(userId)));

  return renderToString(app);
}

describe('the server helpers in an outage', () => {
  it('make one load between them during the wait, however many calls', async () => {
    await callEveryHelper('user-1');
    await callEveryHelper('user-2');
    await callEveryHelper('user-3');

    expect(api.requests).toHaveLength(REQUESTS_PER_FAILED_LOAD);
  });

  it('share the load when they are called together', async () => {
    await Promise.all(['user-1', 'user-2', 'user-3'].map(callEveryHelper));

    expect(api.requests).toHaveLength(REQUESTS_PER_FAILED_LOAD);
  });

  it('make one more load after the wait', async () => {
    await callEveryHelper('user-1');
    vi.setSystemTime(Date.now() + WAIT_MS + 1000);
    await callEveryHelper('user-2');
    await callEveryHelper('user-3');

    expect(api.requests).toHaveLength(2 * REQUESTS_PER_FAILED_LOAD);
  });

  it('keep the rules after a failed refreshRules() on one copy', async () => {
    api.goOnline();
    const manager = await preloadServerFlags(inputFor('user-1'));
    api.goOffline();
    api.requests.length = 0;

    await expect(manager.refreshRules()).rejects.toThrow('fetch failed');

    const flags = await getServerFlags(inputFor('user-2'));
    expect(flags.map((each) => each.asString())).toEqual(['one-page']);
    expect(api.requests).toHaveLength(REQUESTS_PER_FAILED_LOAD);
  });
});

describe('server rendering in an outage', () => {
  it('makes one load for every request rendered during the wait', async () => {
    for (const userId of ['user-1', 'user-2', 'user-3']) {
      expect(await renderRequest(userId)).toContain('>x|ready<');
    }

    expect(api.requests).toHaveLength(REQUESTS_PER_FAILED_LOAD);
  });
});
