// @vitest-environment jsdom
import type { Flag, FlagManager, FlagValue } from '@zenmanage/sdk';
import { Context } from '@zenmanage/sdk';
import { describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { useBooleanFlag, useFlag, useVariant } from '../src/composables';
import { buildBootstrapPayload } from '../src/bootstrap';
import { internalsOf } from '../src/internal';
import { flag, installFakeApi } from './fakeApi';
import { CLIENT_KEY, mountComposable } from './helpers';

/**
 * A server-rendered page hands the browser the values the server read. They show until the
 * browser's own rules have loaded. A load that worked and holds no flags ends that: the page
 * shows the caller's default. A load that failed, or that an older SDK can't vouch for, keeps
 * the server's value.
 */

const fromServer: Record<string, FlagValue> = { beta: true, mode: 'stepper', limit: 9 };

function reads() {
  return {
    gate: useBooleanFlag('beta'),
    variant: useVariant('mode'),
    limit: useFlag('limit', 3),
  };
}

function options(extra: Partial<Parameters<typeof mountComposable>[1]> = {}) {
  return {
    environmentToken: CLIENT_KEY,
    bootstrap: buildBootstrapPayload(fromServer),
    ...extra,
  };
}

/** A client whose manager's rules hold no flags, with or without `getLoadError()`. */
function emptyRules(readLoadError: (() => Error | null) | undefined) {
  const manager = {
    withDefaults: vi.fn(() => manager),
    withContext: vi.fn(() => manager),
    all: vi.fn(async () => [] as Flag[]),
    // What the SDK answers for a flag the rules don't hold: off
    single: vi.fn(async () => ({ isEnabled: () => false }) as unknown as Flag),
    refreshRules: vi.fn(async () => {}),
    ...(readLoadError ? { getLoadError: vi.fn(readLoadError) } : {}),
  } as unknown as FlagManager;

  return { flags: () => manager } as never;
}

describe('a server value when the browser’s rules load', () => {
  it('gives way to the default when the load worked and holds no flags', async () => {
    installFakeApi([]);
    const { result, plugin } = mountComposable(reads, options());

    // Until the rules load, the server's answers are what the page shows.
    expect(result.gate.value.value).toBe(true);
    expect(result.variant.variant.value).toBe('stepper');
    expect(result.limit.value.value).toBe(9);

    await vi.waitFor(() => {
      expect(result.gate.value.value).toBe(false);
      expect(result.variant.variant.value).toBe('control');
      expect(result.limit.value.value).toBe(3);
    });
    expect(result.gate.isLoading.value).toBe(false);
    expect(result.gate.error.value).toBeNull();
    expect(plugin.runtime.error.value).toBeNull();
  });

  it('gives way to the default for a mistyped server value when the load worked and holds no flags', async () => {
    installFakeApi([]);
    const { result } = mountComposable(
      () => ({
        mode: useFlag('mode', 'inline'),
        limit: useFlag('limit', 3),
        beta: useFlag('beta', true),
      }),
      options({ bootstrap: buildBootstrapPayload({ mode: 7, limit: 'many', beta: 'yes' }) })
    );

    // Until the rules load, the server's reading of each value
    expect(result.mode.value.value).toBe('');
    expect(result.limit.value.value).toBe(0);
    expect(result.beta.value.value).toBe(false);

    await vi.waitFor(() => {
      expect(result.mode.value.value).toBe('inline');
      expect(result.limit.value.value).toBe(3);
      expect(result.beta.value.value).toBe(true);
    });
    expect(result.mode.isLoading.value).toBe(false);
  });

  it('gives way to the default when the rules are loaded again by a refresh', async () => {
    const api = installFakeApi([flag('beta', false)]);
    const { result, plugin } = mountComposable(
      () => useBooleanFlag('beta', true),
      options({ preload: true })
    );
    await vi.waitFor(() => expect(result.value.value).toBe(false));

    api.setFlags([]);
    await plugin.runtime.refresh();

    await vi.waitFor(() => expect(result.value.value).toBe(true));
    expect(result.error.value).toBeNull();
  });

  it('keeps showing the default when a refresh fails after the empty load', async () => {
    const api = installFakeApi([]);
    const { result, plugin } = mountComposable(() => useBooleanFlag('beta'), options());
    expect(result.value.value).toBe(true);
    await vi.waitFor(() => expect(result.value.value).toBe(false));

    api.goOffline();
    await plugin.runtime.refresh().catch(() => undefined);
    await vi.waitFor(() => expect(plugin.runtime.error.value).toBeInstanceOf(Error));

    expect(result.value.value).toBe(false);
  });

  it('keeps showing the default when a later reload reports a failure', async () => {
    let failure: Error | null = null;
    const manager = {
      withDefaults: vi.fn(() => manager),
      withContext: vi.fn(() => manager),
      all: vi.fn(async () => [] as Flag[]),
      single: vi.fn(async () => ({ isEnabled: () => false }) as unknown as Flag),
      refreshRules: vi.fn(async () => {
        failure = new Error('rules unavailable');
        throw failure;
      }),
      getLoadError: vi.fn(() => failure),
    } as unknown as FlagManager;
    const { result, plugin } = mountComposable(
      () => useBooleanFlag('beta'),
      options({ client: { flags: () => manager } as never })
    );
    await vi.waitFor(() => expect(result.value.value).toBe(false));

    await plugin.runtime.refresh().catch(() => undefined);

    expect(plugin.runtime.error.value).toBe(failure);
    expect(result.value.value).toBe(false);
  });

  it('judges each manager on its own after the context changes', async () => {
    // The first manager can say its load worked. The one for the new context can't.
    const next = {
      all: vi.fn(async () => [] as Flag[]),
      single: vi.fn(async () => ({ isEnabled: () => false }) as unknown as Flag),
      refreshRules: vi.fn(async () => {}),
    } as unknown as FlagManager;
    (next as unknown as { withDefaults: unknown }).withDefaults = () => next;
    const first = {
      ...(next as object),
      withDefaults: () => first,
      withContext: () => next,
      getLoadError: () => null,
    } as unknown as FlagManager;
    const context = ref<Context | undefined>(undefined);
    const { plugin } = mountComposable(
      () => useBooleanFlag('beta'),
      options({ client: { flags: () => first } as never, context })
    );
    const { loadVerified } = internalsOf(plugin.runtime);
    await vi.waitFor(() => expect(loadVerified()).toBe(true));

    context.value = Context.single('user', 'u1');
    await plugin.runtime.whenReady();

    expect(plugin.runtime.manager).toBe(next);
    expect(loadVerified()).toBe(false);
  });

  it('keeps the server value when the load failed', async () => {
    installFakeApi([flag('beta', false)]).goOffline();
    const { result } = mountComposable(() => useBooleanFlag('beta'), options());

    await vi.waitFor(() => expect(result.error.value).toBeInstanceOf(Error));
    expect(result.value.value).toBe(true);
  });

  it('keeps the server value when a failed load comes back with no flags', async () => {
    const failure = new Error('rules unavailable');
    const { result } = mountComposable(
      () => useBooleanFlag('beta'),
      options({ client: emptyRules(() => failure) })
    );

    await vi.waitFor(() => expect(result.error.value).toBe(failure));
    expect(result.value.value).toBe(true);
  });

  it('shows the default for a load that worked, as an SDK that reports it says', async () => {
    const { result } = mountComposable(
      () => useBooleanFlag('beta'),
      options({ client: emptyRules(() => null) })
    );

    await vi.waitFor(() => expect(result.value.value).toBe(false));
  });

  it('keeps the server value with an SDK that cannot say whether the load worked', async () => {
    const { result, plugin } = mountComposable(
      () => useBooleanFlag('beta'),
      options({ client: emptyRules(undefined) })
    );

    await plugin.runtime.whenReady();
    // Give the load every chance to settle first.
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(result.error.value).toBeNull();
    expect(result.value.value).toBe(true);
  });

  it('shows the live value, not the default, once rules with flags load', async () => {
    installFakeApi([flag('beta', false), flag('unrelated', 'x')]);
    const { result } = mountComposable(() => useBooleanFlag('beta', true), options());

    await vi.waitFor(() => expect(result.value.value).toBe(false));
  });
});
