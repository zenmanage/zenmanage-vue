import { Context } from '@zenmanage/sdk';
import { createSSRApp, defineComponent, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it, vi } from 'vitest';
import { contextFromBootstrapPayload } from '../src/bootstrap';
import { createZenmanagePlugin } from '../src/plugin';
import {
  getBootstrapPayload,
  getFlagValue,
  getServerFlag,
  getServerFlags,
  preloadServerFlags,
} from '../src/server';
import { VariantOutput } from './components';
import {
  ALICE,
  BOB,
  NOTHING_MATCHES,
  digest,
  flagPayload,
  identifierFlags,
  marker,
  raw,
  rule,
  stubFile,
} from './hashed';

// A server key in a rules file whose context and segment rules list digests: the Node.js path,
// through the server helpers and through server rendering. See ./hashed.ts.

const base = { environmentToken: 'srv_test_key', enableUsageReporting: false };

async function serverRead(context: Context | undefined): Promise<Record<string, string>> {
  const flags = await getServerFlags({ ...base, context });

  return Object.fromEntries(
    flags.filter((flag) => flag.getKey() in ALICE).map((flag) => [flag.getKey(), flag.asString()])
  );
}

describe('the server helpers on a hashed rules file', () => {
  it('match context and segment rules for the request context, whatever the comparer', async () => {
    stubFile(identifierFlags(digest), marker());

    expect(await serverRead(Context.single('user', 'alice'))).toEqual(ALICE);
  });

  it('serve the other outcome to a context that is not listed', async () => {
    stubFile(identifierFlags(digest), marker());

    expect(await serverRead(Context.single('user', 'bob'))).toEqual(BOB);
  });

  it('serve the same values as the same rules listing raw identifiers', async () => {
    stubFile(identifierFlags(raw), undefined);
    const fromRaw = await serverRead(Context.single('user', 'alice'));

    // a new client, so the rules file is read again
    stubFile(identifierFlags(digest), marker());
    const fromDigests = await serverRead(Context.single('user', 'alice'));

    expect(fromDigests).toEqual(fromRaw);
  });

  it.each([
    ['no context at all', undefined],
    ['a context with no identifier', new Context('user')],
    ['an empty identifier', Context.single('user', '')],
  ])('match no context or segment rule for %s, negated ones included', async (_name, context) => {
    stubFile(identifierFlags(digest), marker());

    expect(await serverRead(context)).toEqual(NOTHING_MATCHES);
  });

  it('read one flag through getServerFlag and getFlagValue', async () => {
    stubFile(identifierFlags(digest), marker());

    const flag = await getServerFlag({
      ...base,
      key: 'context-equal',
      defaultValue: 'fallback',
      context: Context.single('user', 'alice'),
    });
    const value = await getFlagValue(
      { ...base, key: 'segment-in', context: Context.single('user', 'alice') },
      'fallback'
    );
    const other = await getFlagValue(
      { ...base, key: 'segment-in', context: Context.single('user', 'bob') },
      'fallback'
    );

    expect(flag.asString()).toBe('match');
    expect(value).toBe('match');
    expect(other).toBe('fallback');
  });

  it('give each request its own context from the one shared client and rules file', async () => {
    const fetchMock = stubFile(identifierFlags(digest), marker());

    const [alice, bob, nobody] = await Promise.all([
      serverRead(Context.single('user', 'alice')),
      serverRead(Context.single('user', 'bob')),
      serverRead(undefined),
    ]);

    expect(alice).toEqual(ALICE);
    expect(bob).toEqual(BOB);
    expect(nobody).toEqual(NOTHING_MATCHES);
    // the marker belongs to the cached rules, not to a request: one load serves all three
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/rules.json'))
    ).toHaveLength(1);
  });

  it('leave the context passed in as the raw identifier', async () => {
    stubFile(identifierFlags(digest), marker());
    const context = Context.single('user', 'alice');

    const manager = await preloadServerFlags({ ...base, context });
    const flag = await manager.single('context-equal', 'fallback');

    expect(flag.asString()).toBe('match');
    expect(context.getIdentifier()).toBe('alice');
  });
});

describe('server rendering on a hashed rules file', () => {
  async function render(context: Context | undefined, key: string): Promise<string> {
    const plugin = createZenmanagePlugin({ ...base, context });
    const app = createSSRApp(
      defineComponent({
        render: () => h('div', [h(VariantOutput, { flagKey: key, fallback: 'fallback' })]),
      })
    );
    app.use(plugin);

    return renderToString(app);
  }

  it('renders what the rules serve to the request context', async () => {
    stubFile(identifierFlags(digest), marker());

    expect(await render(Context.single('user', 'alice'), 'context-equal')).toContain('match|ready');
    expect(await render(Context.single('user', 'alice'), 'segment-in')).toContain('match|ready');
    expect(await render(Context.single('user', 'bob'), 'context-equal')).toContain(
      'fallback|ready'
    );
    expect(await render(undefined, 'context-notin')).toContain('fallback|ready');
  });

  it('puts the raw identifier, not a digest, in the payload for the browser when asked', async () => {
    stubFile(identifierFlags(digest), marker());
    const plugin = createZenmanagePlugin({
      ...base,
      context: Context.single('user', 'alice', 'Alice'),
    });
    const app = createSSRApp(
      defineComponent({
        render: () => h(VariantOutput, { flagKey: 'context-equal', fallback: 'x' }),
      })
    );
    app.use(plugin);
    await renderToString(app);

    const withContext = await plugin.runtime.getBootstrapPayload({ includeContext: true });
    const without = await plugin.runtime.getBootstrapPayload();

    expect(withContext.flags).toEqual({ 'context-equal': 'match' });
    expect(contextFromBootstrapPayload(withContext)?.getIdentifier()).toBe('alice');
    expect(JSON.stringify(withContext)).not.toContain(digest('alice'));
    expect(without.context).toBeUndefined();
  });
});

describe('getBootstrapPayload on a hashed rules file', () => {
  it('holds the values for the request context, and the context only when asked', async () => {
    stubFile(
      [
        ...identifierFlags(digest),
        flagPayload('plain', 'boolean', { boolean: true }),
        flagPayload('listed', 'boolean', { boolean: false }, [
          rule('context', 'in', [{ identifier: digest('alice'), type: 'user' }], { boolean: true }),
        ]),
      ],
      marker()
    );
    const context = Context.single('user', 'alice');

    const payload = await getBootstrapPayload({
      ...base,
      context,
      keys: ['listed', 'plain', 'context-equal'],
      includeContext: true,
    });
    const anonymous = await getBootstrapPayload({ ...base, keys: ['listed', 'context-equal'] });

    expect(payload.flags).toEqual({ listed: true, plain: true, 'context-equal': 'match' });
    expect(payload.context).toMatchObject({ identifier: 'alice' });
    expect(anonymous.flags).toEqual({ listed: false, 'context-equal': 'fallback' });
    expect(anonymous.context).toBeUndefined();
  });

  it('stops identifier rules only, for an algorithm the engine does not know', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubFile([...identifierFlags(digest), flagPayload('plain', 'boolean', { boolean: true })], {
      algorithm: 'sha512',
      salt: 'abc',
    });

    const payload = await getBootstrapPayload({
      ...base,
      context: Context.single('user', 'alice'),
      keys: ['context-equal', 'plain'],
    });

    expect(payload.flags).toEqual({ 'context-equal': 'fallback', plain: true });
  });
});
