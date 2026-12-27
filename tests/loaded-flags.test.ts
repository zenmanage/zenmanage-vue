import { DefaultsCollection } from '@zenmanage/sdk';
import { describe, expect, it } from 'vitest';
import { loadedFlags } from '../src/loaded-flags';
import { createServerManager } from '../src/server';
import { flag, installFakeApi } from './fakeApi';
import { serveDefaultsFromAll } from './fixedSdk';

const createManager = () =>
  createServerManager({
    environmentToken: 'srv_test_key',
    enableUsageReporting: false,
    defaults: DefaultsCollection.fromObject({ beta: false, other: 'mine' }),
  });

describe('loadedFlags', () => {
  it('reads the rules the manager holds, with no request of its own', async () => {
    const api = installFakeApi([flag('beta', true)]);
    const manager = createManager();
    await manager.all();
    const before = api.requests.length;

    const flags = await loadedFlags(manager);

    expect(flags.map((loaded) => [loaded.getKey(), loaded.getValue()])).toEqual([['beta', true]]);
    expect(api.requests).toHaveLength(before);
  });

  it('loads the rules for the manager too, so the manager makes no second request', async () => {
    const api = installFakeApi([flag('beta', true)]);
    const manager = createManager();

    await loadedFlags(manager);
    await manager.all();

    expect(api.rulesLoads()).toHaveLength(1);
  });

  it('is empty when the rules hold no flags', async () => {
    installFakeApi([]);
    const manager = createManager();

    await expect(loadedFlags(manager)).resolves.toEqual([]);

    expect(manager.getLoadError()).toBeNull();
  });

  it('is empty after a failed load, and does not try again at once', async () => {
    serveDefaultsFromAll();
    const api = installFakeApi([flag('beta', true)]);
    api.goOffline();
    const manager = createManager();
    expect((await manager.all()).map((served) => served.getKey())).toEqual(['beta', 'other']);
    const before = api.requests.length;

    await expect(loadedFlags(manager)).resolves.toEqual([]);

    expect(api.requests).toHaveLength(before);
  });
});
