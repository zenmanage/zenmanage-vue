// @vitest-environment jsdom
import { Attribute, Context, DefaultsCollection } from '@zenmanage/sdk';
import { defineComponent, h, nextTick, ref } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { buildBootstrapPayload } from '../src/bootstrap';
import { useBooleanFlag, useConfig, useFlag, useVariant } from '../src/composables';
import { FlagGate } from '../src/FlagGate';
import { flag, installFakeApi } from './fakeApi';
import { mountComponent, mountComposable, settled } from './helpers';

// Runs against the real @zenmanage/sdk, whose precedence these reads depend on: a default named
// on the read wins over the collection, so a read that names none has to leave it out.

function entries(values: Record<string, boolean | string | number>): DefaultsCollection {
  return DefaultsCollection.fromObject(values);
}

function gate(props: Record<string, unknown>) {
  return defineComponent({
    render: () =>
      h(FlagGate, props, {
        default: () => h('span', 'on'),
        disabled: () => h('span', 'off'),
        loading: () => h('span', 'loading'),
      }),
  });
}

describe('plugin defaults with useVariant', () => {
  it('uses the entry for a missing flag, from the first render on', async () => {
    installFakeApi([]);

    const { result } = mountComposable(() => useVariant('checkout'), {
      defaults: entries({ checkout: 'one-page' }),
    });

    expect(result.isLoading.value).toBe(true);
    expect(result.variant.value).toBe('one-page');

    await settled(result);
    expect(result.variant.value).toBe('one-page');
    expect(result.error.value).toBeNull();
  });

  it('uses the entry when the API is unreachable', async () => {
    installFakeApi([]).goOffline();

    const { result } = mountComposable(() => useVariant('checkout'), {
      defaults: entries({ checkout: 'one-page' }),
    });
    await settled(result);

    expect(result.variant.value).toBe('one-page');
    // The entry is served, and the failed load is reported
    expect(result.error.value?.message).toContain('fetch failed');
  });

  it('gives the flag once it exists, not the entry', async () => {
    installFakeApi([flag('checkout', 'two-step')]);

    const { result } = mountComposable(() => useVariant('checkout'), {
      defaults: entries({ checkout: 'one-page' }),
    });
    await settled(result);

    expect(result.variant.value).toBe('two-step');
  });

  it("falls back to 'control' when the collection has no entry for the key", async () => {
    installFakeApi([]);

    const { result } = mountComposable(() => useVariant('checkout'), {
      defaults: entries({ other: 'x' }),
    });
    await settled(result);

    expect(result.variant.value).toBe('control');
  });

  it('lets a default named on the read win over the entry', async () => {
    installFakeApi([]);

    const { result } = mountComposable(() => useVariant('checkout', 'a'), {
      defaults: entries({ checkout: 'one-page' }),
    });

    expect(result.variant.value).toBe('a');
    await settled(result);
    expect(result.variant.value).toBe('a');
  });

  it('reads an entry that is not a string as an empty string', async () => {
    installFakeApi([]);

    const { result } = mountComposable(() => useVariant('checkout'), {
      defaults: entries({ checkout: 5 }),
    });

    expect(result.variant.value).toBe('');
    await settled(result);
    expect(result.variant.value).toBe('');
  });

  it('follows a key that changes', async () => {
    installFakeApi([]);
    const key = ref('a');

    const { result } = mountComposable(() => useVariant(key), {
      defaults: entries({ a: 'first', b: 'second' }),
    });
    await settled(result);
    expect(result.variant.value).toBe('first');

    key.value = 'b';
    expect(result.variant.value).toBe('second');
    await settled(result);
    expect(result.variant.value).toBe('second');

    key.value = 'c';
    await settled(result);
    expect(result.variant.value).toBe('control');
  });

  it('follows defaults that change', async () => {
    installFakeApi([]);
    const defaults = ref(entries({ checkout: 'one-page' }));

    const { result } = mountComposable(() => useVariant('checkout'), { defaults });
    await settled(result);
    expect(result.variant.value).toBe('one-page');

    defaults.value = entries({ checkout: 'two-step' });
    await nextTick();
    await settled(result);
    await vi.waitFor(() => expect(result.variant.value).toBe('two-step'));

    defaults.value = entries({});
    await nextTick();
    await settled(result);
    await vi.waitFor(() => expect(result.variant.value).toBe('control'));
  });
});

describe('plugin defaults with useBooleanFlag', () => {
  it('turns on for a true entry when the flag is missing', async () => {
    installFakeApi([]);

    const { result } = mountComposable(() => useBooleanFlag('beta'), {
      defaults: entries({ beta: true }),
    });

    expect(result.value.value).toBe(true);
    await settled(result);
    expect(result.value.value).toBe(true);
    expect(result.error.value).toBeNull();
  });

  it('stays off for an entry that is not a boolean true', async () => {
    installFakeApi([]);

    const { result } = mountComposable(
      () => ({
        string: useBooleanFlag('s'),
        word: useBooleanFlag('w'),
        number: useBooleanFlag('n'),
        off: useBooleanFlag('f'),
      }),
      { defaults: entries({ s: 'true', w: 'yes', n: 1, f: false }) }
    );
    await settled(result.string, result.word, result.number, result.off);

    expect(result.string.value.value).toBe(false);
    expect(result.word.value.value).toBe(false);
    expect(result.number.value.value).toBe(false);
    expect(result.off.value.value).toBe(false);
  });

  it('gives the flag once it exists, not the entry', async () => {
    installFakeApi([flag('beta', false)]);

    const { result } = mountComposable(() => useBooleanFlag('beta'), {
      defaults: entries({ beta: true }),
    });
    await settled(result);

    expect(result.value.value).toBe(false);
  });

  it('lets a default named on the read win, whichever way it points', async () => {
    installFakeApi([]);

    const { result } = mountComposable(
      () => ({
        off: useBooleanFlag('a', false),
        on: useBooleanFlag('b', true),
      }),
      { defaults: entries({ a: true, b: false }) }
    );
    await settled(result.off, result.on);

    expect(result.off.value.value).toBe(false);
    expect(result.on.value.value).toBe(true);
  });

  it('is false with no entry', async () => {
    installFakeApi([]);

    const { result } = mountComposable(() => useBooleanFlag('beta'));
    await settled(result);

    expect(result.value.value).toBe(false);
  });
});

describe('plugin defaults with FlagGate', () => {
  it('opens for a true entry when the flag is missing', async () => {
    installFakeApi([]);

    const { wrapper } = mountComponent(gate({ flagKey: 'beta' }), {
      defaults: entries({ beta: true }),
    });

    await vi.waitFor(() => expect(wrapper.text()).toBe('on'));
  });

  it('closes with invert for a true entry', async () => {
    installFakeApi([]);

    const { wrapper } = mountComponent(gate({ flagKey: 'beta', invert: true }), {
      defaults: entries({ beta: true }),
    });

    await vi.waitFor(() => expect(wrapper.text()).toBe('off'));
  });

  it('opens for a true entry when the API is unreachable', async () => {
    installFakeApi([]).goOffline();

    const { wrapper } = mountComponent(gate({ flagKey: 'beta' }), {
      defaults: entries({ beta: true }),
    });

    await vi.waitFor(() => expect(wrapper.text()).toBe('on'));
  });

  it('stays closed for an entry that is not a boolean true', async () => {
    installFakeApi([]);

    const { wrapper } = mountComponent(gate({ flagKey: 'beta' }), {
      defaults: entries({ beta: 'true' }),
    });

    await vi.waitFor(() => expect(wrapper.text()).toBe('off'));
  });

  it('follows the flag once it exists, not the entry', async () => {
    installFakeApi([flag('beta', false)]);

    const { wrapper } = mountComponent(gate({ flagKey: 'beta' }), {
      defaults: entries({ beta: true }),
    });

    await vi.waitFor(() => expect(wrapper.text()).toBe('off'));
  });

  it('lets a defaultValue prop win over the entry, including false', async () => {
    installFakeApi([]);

    const closed = mountComponent(gate({ flagKey: 'beta', defaultValue: false }), {
      defaults: entries({ beta: true }),
    });
    await vi.waitFor(() => expect(closed.wrapper.text()).toBe('off'));

    const open = mountComponent(gate({ flagKey: 'beta', defaultValue: true }), {
      defaults: entries({ beta: false }),
    });
    await vi.waitFor(() => expect(open.wrapper.text()).toBe('on'));
  });

  it('is closed with neither a prop nor an entry', async () => {
    installFakeApi([]);

    const { wrapper } = mountComponent(gate({ flagKey: 'beta' }));

    await vi.waitFor(() => expect(wrapper.text()).toBe('off'));
  });
});

describe('plugin defaults with useFlag and useConfig', () => {
  it('keeps the default the read names, so the collection never reaches them', async () => {
    installFakeApi([]);

    const { result } = mountComposable(
      () => ({
        flag: useFlag('beta', false),
        config: useConfig('limit', 10),
      }),
      { defaults: entries({ beta: true, limit: 99 }) }
    );
    await settled(result.flag, result.config);

    expect(result.flag.value.value).toBe(false);
    expect(result.config.value.value).toBe(10);
  });

  it('keep the default the read names, with a payload and configured entries for the same keys', async () => {
    installFakeApi([flag('other', 1)]);

    const { result, plugin } = mountComposable(
      () => ({
        flag: useFlag('beta', false),
        config: useConfig('limit', 10),
      }),
      {
        defaults: entries({ beta: true, limit: 99 }),
        bootstrap: buildBootstrapPayload({ beta: true, limit: 50 }),
      }
    );
    await plugin.runtime.whenReady();
    await vi.waitFor(() => expect(result.flag.flag.value).not.toBeNull());
    await vi.waitFor(() => expect(result.config.flag.value).not.toBeNull());

    expect(result.flag.value.value).toBe(false);
    expect(result.config.value.value).toBe(10);
  });
});

describe('bootstrap values', () => {
  // The payload holds the server's answers to its own reads, for the user it rendered for. It
  // starts the page off until the rules load. After that, only the defaults the app configured
  // count for a read that names none.
  const payload = () => buildBootstrapPayload({ checkout: 'one-page', beta: true });

  function user(id: string): Context {
    const context = Context.single('user', id);
    context.addAttribute(new Attribute('plan', ['pro']));
    return context;
  }

  async function loaded(
    plugin: { runtime: { whenReady: () => Promise<void> } },
    ...reads: Array<{ flag: { value: unknown } }>
  ): Promise<void> {
    await plugin.runtime.whenReady();
    await vi.waitFor(() => expect(reads.every((read) => read.flag.value !== null)).toBe(true));
  }

  it('start the page off, before the rules load', async () => {
    installFakeApi([flag('other', 1)]);

    const { result } = mountComposable(
      () => ({ variant: useVariant('checkout'), beta: useBooleanFlag('beta') }),
      { bootstrap: payload() }
    );

    expect(result.variant.variant.value).toBe('one-page');
    expect(result.beta.value.value).toBe(true);
    expect(result.variant.isLoading.value).toBe(false);
  });

  it('are not defaults: a key the loaded rules lack gives the built-in default', async () => {
    installFakeApi([flag('other', 1)]);

    const { result, plugin } = mountComposable(
      () => ({ variant: useVariant('checkout'), beta: useBooleanFlag('beta') }),
      { bootstrap: payload() }
    );
    await loaded(plugin, result.variant, result.beta);

    expect(result.variant.variant.value).toBe('control');
    expect(result.beta.value.value).toBe(false);
  });

  it('are not defaults for a key the plugin defaults leave out', async () => {
    installFakeApi([flag('other', 1)]);

    const { result, plugin } = mountComposable(
      () => ({ variant: useVariant('checkout'), beta: useBooleanFlag('beta') }),
      { defaults: entries({ unrelated: 'x' }), bootstrap: payload() }
    );
    await loaded(plugin, result.variant, result.beta);

    expect(result.variant.variant.value).toBe('control');
    expect(result.beta.value.value).toBe(false);
  });

  it('lose to a plugin defaults entry for the same key, once the rules have loaded', async () => {
    installFakeApi([flag('other', 1)]);

    const { result, plugin } = mountComposable(
      () => ({ variant: useVariant('checkout'), beta: useBooleanFlag('beta') }),
      {
        defaults: entries({ checkout: 'from-defaults', beta: false }),
        bootstrap: payload(),
      }
    );
    // The server's seed shows until the rules have loaded and the read has been evaluated.
    await loaded(plugin, result.variant, result.beta);

    expect(result.variant.variant.value).toBe('from-defaults');
    expect(result.beta.value.value).toBe(false);
  });

  it('still lose to a default named on the read', async () => {
    installFakeApi([flag('other', 1)]);

    const { result, plugin } = mountComposable(
      () => ({
        variant: useVariant('checkout', 'named'),
        beta: useBooleanFlag('beta', false),
      }),
      { bootstrap: payload() }
    );
    await loaded(plugin, result.variant, result.beta);

    expect(result.variant.variant.value).toBe('named');
    expect(result.beta.value.value).toBe(false);
  });

  it('do not carry over to another user when the context changes', async () => {
    installFakeApi([flag('other', 1)]);
    const context = ref<Context | undefined>(user('server-user'));

    const { result, plugin } = mountComposable(
      () => ({ variant: useVariant('checkout'), beta: useBooleanFlag('beta') }),
      { context, bootstrap: payload() }
    );
    await loaded(plugin, result.variant, result.beta);

    context.value = user('someone-else');
    await nextTick();
    await plugin.runtime.whenReady();
    await settled(result.variant, result.beta);
    await vi.waitFor(() => expect(result.variant.flag.value).not.toBeNull());
    await vi.waitFor(() => expect(result.beta.flag.value).not.toBeNull());

    expect(result.variant.variant.value).toBe('control');
    expect(result.beta.value.value).toBe(false);
  });

  it('do not carry over to a context that changes before the first read settles', async () => {
    installFakeApi([flag('other', 1)]);
    const context = ref<Context | undefined>(user('server-user'));

    const { result, plugin } = mountComposable(
      () => ({ variant: useVariant('checkout'), beta: useBooleanFlag('beta') }),
      { context, bootstrap: payload() }
    );

    context.value = user('someone-else');
    await nextTick();
    await plugin.runtime.whenReady();
    await settled(result.variant, result.beta);
    await vi.waitFor(() => expect(result.variant.flag.value).not.toBeNull());
    await vi.waitFor(() => expect(result.beta.flag.value).not.toBeNull());

    expect(result.variant.variant.value).toBe('control');
    expect(result.beta.value.value).toBe(false);
  });

  it('leave a configured entry in place when the context changes', async () => {
    installFakeApi([flag('other', 1)]);
    const context = ref<Context | undefined>(user('server-user'));

    const { result, plugin } = mountComposable(
      () => ({ variant: useVariant('checkout'), beta: useBooleanFlag('beta') }),
      {
        context,
        defaults: entries({ checkout: 'from-defaults', beta: true }),
        bootstrap: buildBootstrapPayload({ checkout: 'from-server', beta: false }),
      }
    );
    await loaded(plugin, result.variant, result.beta);

    context.value = user('someone-else');
    await nextTick();
    await plugin.runtime.whenReady();
    await settled(result.variant, result.beta);
    await vi.waitFor(() => expect(result.variant.flag.value).not.toBeNull());
    await vi.waitFor(() => expect(result.beta.flag.value).not.toBeNull());

    expect(result.variant.variant.value).toBe('from-defaults');
    expect(result.beta.value.value).toBe(true);
  });

  it('follow configured defaults that change, and never fall back to the payload', async () => {
    installFakeApi([flag('other', 1)]);
    const defaults = ref<DefaultsCollection | undefined>(entries({ checkout: 'first' }));

    const { result, plugin } = mountComposable(() => useVariant('checkout'), {
      defaults,
      bootstrap: payload(),
    });
    await loaded(plugin, result);
    expect(result.variant.value).toBe('first');

    defaults.value = entries({ checkout: 'second' });
    await vi.waitFor(() => expect(result.variant.value).toBe('second'));

    defaults.value = undefined;
    await vi.waitFor(() => expect(result.variant.value).toBe('control'));
  });

  describe('with FlagGate', () => {
    it('open it for a true payload entry until the rules load, then close it', async () => {
      installFakeApi([flag('other', 1)]);

      const { wrapper, plugin } = mountComponent(gate({ flagKey: 'beta' }), {
        bootstrap: payload(),
      });

      expect(wrapper.text()).toBe('on');
      await plugin.runtime.whenReady();
      await vi.waitFor(() => expect(wrapper.text()).toBe('off'));
    });

    it('stay closed for another user after the context changes', async () => {
      installFakeApi([flag('other', 1)]);
      const context = ref<Context | undefined>(user('server-user'));

      const { wrapper, plugin } = mountComponent(gate({ flagKey: 'beta' }), {
        context,
        bootstrap: payload(),
      });
      await plugin.runtime.whenReady();
      await vi.waitFor(() => expect(wrapper.text()).toBe('off'));

      context.value = user('someone-else');
      await nextTick();
      await plugin.runtime.whenReady();
      await vi.waitFor(() => expect(wrapper.text()).toBe('off'));
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(wrapper.text()).toBe('off');
    });

    it('follow a configured true entry over a false payload entry', async () => {
      installFakeApi([flag('other', 1)]);

      const { wrapper, plugin } = mountComponent(gate({ flagKey: 'beta' }), {
        defaults: entries({ beta: true }),
        bootstrap: buildBootstrapPayload({ beta: false }),
      });
      await plugin.runtime.whenReady();

      await vi.waitFor(() => expect(wrapper.text()).toBe('on'));
    });
  });
});
