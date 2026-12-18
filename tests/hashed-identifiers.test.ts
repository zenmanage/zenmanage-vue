// @vitest-environment jsdom
import { Attribute, Context } from '@zenmanage/sdk';
import { defineComponent, h, nextTick, ref } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { buildBootstrapPayload } from '../src/bootstrap';
import { FlagGate } from '../src/FlagGate';
import { useBooleanFlag, useFlag, useVariant, useZenmanage } from '../src/composables';
import type { ZenmanagePluginOptions } from '../src/types';
import {
  ALICE,
  BOB,
  NOTHING_MATCHES,
  OTHER_SALT,
  SALT,
  digest,
  flagPayload,
  identifierFlags,
  marker,
  raw,
  rule,
  rulesFile,
  stubFile,
  stubFiles,
} from './hashed';
import { mountComponent, mountComposable } from './helpers';

// A client key in a rules file whose context and segment rules list digests, read by the real
// @zenmanage/sdk through the plugin, the composables and the gate. See ./hashed.ts.

type Options = Partial<ZenmanagePluginOptions>;

/** Mounts a component that reads every identifier flag, and returns what each one serves. */
async function readAll(options: Options): Promise<Record<string, string>> {
  const { result } = mountComposable(
    () =>
      Object.fromEntries(
        Object.keys(ALICE).map((key) => [key, useVariant(key, 'fallback')])
      ) as Record<string, ReturnType<typeof useVariant>>,
    options
  );

  await vi.waitFor(() =>
    expect(Object.values(result).every((state) => !state.isLoading.value)).toBe(true)
  );

  return Object.fromEntries(
    Object.entries(result).map(([key, state]) => [key, state.variant.value])
  );
}

describe('a rules file that lists hashed identifiers, through the plugin and the composables', () => {
  it('matches context and segment rules for the plugin context, whatever the comparer', async () => {
    stubFile(identifierFlags(digest), marker());

    expect(await readAll({ context: Context.single('user', 'alice') })).toEqual(ALICE);
  });

  it('serves the other outcome to a context that is not listed', async () => {
    stubFile(identifierFlags(digest), marker());

    expect(await readAll({ context: Context.single('user', 'bob') })).toEqual(BOB);
  });

  it('serves the same values as the same rules listing raw identifiers', async () => {
    stubFile(identifierFlags(raw), undefined);
    const fromRaw = await readAll({ context: Context.single('user', 'alice') });

    stubFile(identifierFlags(digest), marker());
    const fromDigests = await readAll({ context: Context.single('user', 'alice') });

    expect(fromDigests).toEqual(fromRaw);
    expect(fromDigests).toEqual(ALICE);
  });

  it('keeps the type filter of a listed entry', async () => {
    stubFile(identifierFlags(digest), marker());

    // `alice` as a team is not the listed `user`, so nothing matches, negated rules included
    // matching the way they do on a raw file
    const served = await readAll({ context: Context.single('team', 'alice') });

    expect(served['context-equal']).toBe('fallback');
    expect(served['context-in']).toBe('fallback');
    expect(served['segment-in']).toBe('fallback');
  });

  it('hashes the identifier as it was given: case and surrounding spaces count', async () => {
    stubFile(identifierFlags(digest), marker());

    for (const identifier of ['Alice', 'ALICE', ' alice', 'alice ']) {
      const served = await readAll({ context: Context.single('user', identifier) });

      expect(served['context-equal']).toBe('fallback');
    }
  });

  it('matches non-ASCII text as given', async () => {
    const identifier = 'jürgen-😀';
    stubFile(
      [
        flagPayload('unicode', 'string', { string: 'fallback' }, [
          rule('context', 'equal', [{ identifier: digest(identifier), type: 'user' }], {
            string: 'match',
          }),
        ]),
      ],
      marker()
    );

    const { result } = mountComposable(() => useVariant('unicode', 'fallback'), {
      context: Context.single('user', identifier),
    });

    await vi.waitFor(() => expect(result.isLoading.value).toBe(false));
    expect(result.variant.value).toBe('match');
  });

  it.each([
    ['no context at all', undefined],
    ['a context with no identifier', new Context('user')],
    ['an empty identifier', Context.single('user', '')],
  ])('matches no context or segment rule for %s, negated ones included', async (_name, context) => {
    stubFile(identifierFlags(digest), marker());

    expect(await readAll({ context })).toEqual(NOTHING_MATCHES);
  });

  it('leaves attribute rules and the flag target working', async () => {
    stubFile(
      [
        flagPayload('plan', 'string', { string: 'fallback' }, [
          {
            version: 'rul_plan',
            description: '',
            position: 1,
            criteria: {
              selector: 'attribute',
              selector_subtype: 'plan',
              comparer: 'equal',
              values: ['pro'],
            },
            value: { version: 'val_rule', value: { string: 'pro-plan' } },
          },
        ]),
        flagPayload('plain', 'boolean', { boolean: true }),
      ],
      marker()
    );
    const context = Context.single('user', 'alice');
    context.addAttribute(new Attribute('plan', ['pro']));

    const { result } = mountComposable(
      () => ({ plan: useVariant('plan', 'fallback'), plain: useFlag('plain', false) }),
      { context }
    );

    await vi.waitFor(() => expect(result.plan.isLoading.value).toBe(false));
    expect(result.plan.variant.value).toBe('pro-plan');
    expect(result.plain.value.value).toBe(true);
  });

  it('stops identifier rules only, for an algorithm the engine does not know', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubFile([...identifierFlags(digest), flagPayload('plain', 'boolean', { boolean: true })], {
      algorithm: 'sha512',
      salt: SALT,
    });

    const { result } = mountComposable(
      () => ({ plain: useFlag('plain', false), rule: useVariant('context-equal', 'fallback') }),
      { context: Context.single('user', 'alice') }
    );

    await vi.waitFor(() => expect(result.rule.isLoading.value).toBe(false));
    expect(result.rule.variant.value).toBe('fallback');
    expect(result.plain.value.value).toBe(true);
    expect(result.rule.error.value).toBeNull();
  });

  it.each([
    ['no salt', { algorithm: 'sha256' }],
    ['a numeric salt', { algorithm: 'sha256', salt: 123 }],
    ['an empty salt', { algorithm: 'sha256', salt: '' }],
  ])('stops identifier rules only, for a marker with %s', async (_name, brokenMarker) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubFile(identifierFlags(digest), brokenMarker);

    expect(await readAll({ context: Context.single('user', 'alice') })).toEqual(NOTHING_MATCHES);
  });
});

describe('the context the plugin hands the engine', () => {
  it('is the raw identifier, not a digest', async () => {
    stubFile(identifierFlags(digest), marker());
    const context = Context.single('user', 'alice@example.com');

    const { result } = mountComposable(() => useZenmanage(), { context });

    await vi.waitFor(() => expect(result.isReady.value).toBe(true));

    expect(result.context).toBe(context);
    expect(result.context?.getIdentifier()).toBe('alice@example.com');
  });

  it('is not changed by reading flags from a hashed file', async () => {
    stubFile(identifierFlags(digest), marker());
    const context = Context.single('user', 'alice');

    await readAll({ context });

    expect(context.getIdentifier()).toBe('alice');
  });

  it('keeps matching, with no new rules request, when an equal context is passed again', async () => {
    const fetchMock = stubFile(identifierFlags(digest), marker());
    const context = ref(Context.single('user', 'alice'));

    const { result } = mountComposable(() => useVariant('context-equal', 'fallback'), { context });
    await vi.waitFor(() => expect(result.variant.value).toBe('match'));
    const requests = fetchMock.mock.calls.length;

    context.value = Context.single('user', 'alice');
    await nextTick();
    await vi.waitFor(() => expect(result.isLoading.value).toBe(false));

    expect(result.variant.value).toBe('match');
    expect(fetchMock).toHaveBeenCalledTimes(requests);
  });

  it('re-evaluates the mounted composables when the context changes', async () => {
    stubFile(identifierFlags(digest), marker());
    const context = ref<Context | undefined>(Context.single('user', 'alice'));

    const { result } = mountComposable(() => useVariant('context-equal', 'fallback'), { context });
    await vi.waitFor(() => expect(result.variant.value).toBe('match'));

    context.value = Context.single('user', 'bob');
    await vi.waitFor(() => expect(result.variant.value).toBe('fallback'));

    context.value = Context.single('user', 'alice');
    await vi.waitFor(() => expect(result.variant.value).toBe('match'));

    context.value = undefined;
    await vi.waitFor(() => expect(result.variant.value).toBe('fallback'));
  });

  it('is the context the server sent, restored with the raw identifier, in the browser', async () => {
    stubFile(identifierFlags(digest), marker());
    const bootstrap = buildBootstrapPayload([], {
      context: Context.single('user', 'alice', 'Alice'),
    });

    const { result } = mountComposable(
      () => ({ rules: useZenmanage(), value: useVariant('context-equal', 'fallback') }),
      { bootstrap }
    );

    await vi.waitFor(() => expect(result.value.isLoading.value).toBe(false));

    expect(result.rules.context?.getIdentifier()).toBe('alice');
    expect(result.value.variant.value).toBe('match');
  });
});

describe('FlagGate and useBooleanFlag on a hashed rules file', () => {
  const gated = [
    flagPayload('beta', 'boolean', { boolean: false }, [
      rule('context', 'in', [{ identifier: digest('alice'), type: 'user' }], { boolean: true }),
    ]),
    flagPayload('beta-segment', 'boolean', { boolean: false }, [
      rule('segment', 'in', [{ identifier: digest('alice'), type: 'user' }], { boolean: true }),
    ]),
  ];

  const Gates = defineComponent({
    render: () => [
      h(
        FlagGate,
        { flagKey: 'beta' },
        { default: () => h('span', 'gate open'), disabled: () => h('span', 'gate closed') }
      ),
      h(
        FlagGate,
        { flagKey: 'beta-segment' },
        { default: () => h('span', 'segment open'), disabled: () => h('span', 'segment closed') }
      ),
    ],
  });

  it('opens a gate for a listed identifier, by context rule and by segment', async () => {
    stubFile(gated, marker());

    const { wrapper } = mountComponent(Gates, { context: Context.single('user', 'alice') });

    await vi.waitFor(() => expect(wrapper.text()).toBe('gate opensegment open'));
  });

  it('keeps them closed for an identifier that is not listed', async () => {
    stubFile(gated, marker());

    const { wrapper, plugin } = mountComponent(Gates, { context: Context.single('user', 'bob') });

    await vi.waitFor(() => expect(wrapper.text()).toBe('gate closedsegment closed'));
    // Both gates have resolved by now: let the rules load and every re-evaluation finish, then
    // check that nothing opened them afterwards
    await plugin.runtime.whenReady();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(wrapper.text()).toBe('gate closedsegment closed');
  });

  it('reads the same through useBooleanFlag', async () => {
    stubFile(gated, marker());

    const alice = mountComposable(() => useBooleanFlag('beta'), {
      context: Context.single('user', 'alice'),
    });
    const bob = mountComposable(() => useBooleanFlag('beta'), {
      context: Context.single('user', 'bob'),
    });

    await vi.waitFor(() => expect(alice.result.isLoading.value).toBe(false));
    await vi.waitFor(() => expect(bob.result.isLoading.value).toBe(false));
    expect(alice.result.value.value).toBe(true);
    expect(bob.result.value.value).toBe(false);
  });
});

describe('refresh() on a hashed rules file', () => {
  /** Loads `before`, swaps in `after`, calls refresh(), and returns the variant read before and after. */
  async function variantAcrossRefresh(
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    expectedAfter: string
  ): Promise<{ before: string; after: string; error: Error | null; reloaded: boolean }> {
    // A flag whose value is different in the two files, so that waiting for it to change waits for
    // the refreshed rules to be read, even when the identifier flag serves `match` both times
    const withCanary = (file: Record<string, unknown>, value: string): Record<string, unknown> => ({
      ...file,
      flags: [...(file.flags as unknown[]), flagPayload('canary', 'string', { string: value })],
    });
    let served = withCanary(before, 'old');
    const fetchMock = stubFiles(() => served);
    const fileLoads = (): number =>
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/rules.json')).length;

    const { result } = mountComposable(
      () => ({
        value: useVariant('context-equal', 'fallback'),
        canary: useVariant('canary', 'unset'),
        rules: useZenmanage(),
      }),
      { context: Context.single('user', 'alice') }
    );
    await vi.waitFor(() => expect(result.canary.variant.value).toBe('old'));
    const variantBefore = result.value.variant.value;
    const loadsBefore = fileLoads();

    served = withCanary(after, 'new');
    await result.rules.refresh();
    // A refresh doesn't set isLoading, and the composables re-read a tick later: wait for the
    // canary to show the new file, and for the identifier flag to settle on what it serves
    await vi.waitFor(() => expect(result.canary.variant.value).toBe('new'));
    await vi.waitFor(() => expect(result.value.variant.value).toBe(expectedAfter));

    return {
      before: variantBefore,
      after: result.value.variant.value,
      error: result.value.error.value,
      // Without this, a refresh that kept the old rules would pass the cases that serve `match`
      reloaded: fileLoads() > loadsBefore,
    };
  }

  it('replaces the marker with the flags, so a new salt matches', async () => {
    const read = await variantAcrossRefresh(
      rulesFile(
        identifierFlags((id) => digest(id, SALT)),
        marker(SALT)
      ),
      rulesFile(
        identifierFlags((id) => digest(id, OTHER_SALT)),
        marker(OTHER_SALT)
      ),
      'match'
    );

    expect(read).toEqual({ before: 'match', after: 'match', error: null, reloaded: true });
  });

  it('goes back to raw identifiers when the new file has no marker', async () => {
    const read = await variantAcrossRefresh(
      rulesFile(identifierFlags(digest), marker()),
      rulesFile(identifierFlags(raw), undefined),
      'match'
    );

    expect(read).toEqual({ before: 'match', after: 'match', error: null, reloaded: true });
  });

  it('does not match a rule that still lists digests of the old salt', async () => {
    // digests made with SALT under a marker that names OTHER_SALT can't match
    const read = await variantAcrossRefresh(
      rulesFile(
        identifierFlags((id) => digest(id, SALT)),
        marker(SALT)
      ),
      rulesFile(
        identifierFlags((id) => digest(id, SALT)),
        marker(OTHER_SALT)
      ),
      'fallback'
    );

    expect(read).toEqual({ before: 'match', after: 'fallback', error: null, reloaded: true });
  });
});
