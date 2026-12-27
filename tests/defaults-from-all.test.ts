// @vitest-environment jsdom
import { DefaultsCollection, Zenmanage, type FlagValue } from '@zenmanage/sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { buildBootstrapPayload } from '../src/bootstrap';
import { useBooleanFlag, useConfig, useFlag, useVariant } from '../src/composables';
import { flag, installFakeApi } from './fakeApi';
import { serveDefaultsFromAll } from './fixedSdk';
import { CLIENT_KEY, mountComposable } from './helpers';

/**
 * When the rules can't be loaded, the SDK's `all()` lists the manager's defaults, and those
 * include the server's values. That list must not pass for rules that loaded: the server's
 * values would give way to the defaults in the page.
 */

const fromServer: Record<string, FlagValue> = {
  beta: true,
  mode: 'stepper',
  limit: 9,
  theme: { color: 'teal' },
};

function reads() {
  return {
    beta: useBooleanFlag('beta'),
    mode: useVariant('mode'),
    limit: useFlag('limit', 3),
    theme: useConfig('theme', { color: 'plain' }),
  };
}

type Reads = ReturnType<typeof reads>;

const shown = ({ beta, mode, limit, theme }: Reads) => ({
  beta: beta.value.value,
  mode: mode.variant.value,
  limit: limit.value.value,
  theme: theme.value.value,
});

function mountReads(extra: Partial<Parameters<typeof mountComposable>[1]> = {}) {
  return mountComposable(reads, { bootstrap: buildBootstrapPayload(fromServer), ...extra });
}

/** Waits until the load has failed and every composable has read its flag. */
async function failed(result: Reads): Promise<void> {
  await vi.waitFor(() => {
    expect(Object.values(result).every((read) => read.error.value !== null)).toBe(true);
    expect(Object.values(result).every((read) => read.flag.value !== null)).toBe(true);
  });
  await nextTick();
}

describe('a server value when the SDK answers a failed load with defaults', () => {
  beforeEach(serveDefaultsFromAll);

  it('stays on screen', async () => {
    installFakeApi([flag('beta', false)]).goOffline();
    const { result } = mountReads();
    expect(shown(result)).toEqual(fromServer);

    await failed(result);

    expect(shown(result)).toEqual(fromServer);
  });

  it('stays on screen when the plugin has defaults of its own', async () => {
    installFakeApi([flag('beta', false)]).goOffline();
    const defaults = DefaultsCollection.fromObject({ beta: false, mode: 'mine', other: 1 });
    const { result } = mountReads({ defaults });

    await failed(result);

    expect(shown(result)).toEqual(fromServer);
  });

  it('stays on screen when loading again fails too', async () => {
    installFakeApi([flag('beta', false)]).goOffline();
    const { result, plugin } = mountReads();
    await failed(result);

    await expect(plugin.runtime.preload()).rejects.toBeInstanceOf(Error);
    await failed(result);

    expect(shown(result)).toEqual(fromServer);
  });

  it('gives way to the live values once a refresh works', async () => {
    const api = installFakeApi([flag('beta', false), flag('limit', 7)]);
    api.goOffline();
    const { result, plugin } = mountReads();
    await failed(result);

    api.goOnline();
    await plugin.runtime.refresh();

    // `mode` and `theme` aren't in the rules, so they show their defaults
    await vi.waitFor(() =>
      expect(shown(result)).toEqual({
        beta: false,
        mode: 'control',
        limit: 7,
        theme: { color: 'plain' },
      })
    );
  });

  it('gives way to rules from an earlier load, even when reloading them fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const api = installFakeApi([flag('beta', false), flag('limit', 7)]);
    const client = new Zenmanage({
      environmentToken: CLIENT_KEY,
      enableUsageReporting: false,
      cacheTtl: 60,
    });
    await client.flags().all();

    vi.setSystemTime(Date.now() + 61_000);
    api.goOffline();
    const { result } = mountReads({ client });
    await failed(result);

    await vi.waitFor(() => expect(shown(result)).toMatchObject({ beta: false, limit: 7 }));
  });
});
