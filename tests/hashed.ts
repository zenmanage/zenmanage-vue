import { createHash } from 'node:crypto';
import { vi } from 'vitest';

// Rules files that list context and segment identifiers as digests, for the tests that read them
// through the Vue layers with the real @zenmanage/sdk (only the network is stubbed). The matching
// is the engine's, and is tested there: these tests show that what this package hands the engine
// is what it needs, so a hashed file works through the plugin, the composables, the server
// helpers and server rendering exactly as a raw one does.

export const SALT = '0123456789abcdef0123456789abcdef';
export const OTHER_SALT = 'fedcba9876543210fedcba9876543210';

export const digest = (identifier: string, salt = SALT): string =>
  createHash('sha256').update(`${salt}:${identifier}`, 'utf8').digest('hex');

export const raw = (identifier: string): string => identifier;

interface Entry {
  identifier: string;
  type: string | null;
}

export function rule(
  selector: 'context' | 'segment',
  comparer: string,
  entries: Entry[],
  value: Record<string, unknown>
): unknown {
  return {
    version: `rul_${selector}_${comparer}`,
    description: '',
    position: 1,
    criteria: { selector, selector_subtype: null, comparer, values: entries },
    value: { version: 'val_rule', value },
  };
}

export function flagPayload(
  key: string,
  type: string,
  fallback: Record<string, unknown>,
  rules: unknown[] = []
): unknown {
  return {
    version: `fla_${key}`,
    type,
    key,
    name: key,
    target: {
      version: `tar_${key}`,
      expired_at: null,
      published_at: '2026-02-20T00:00:00+00:00',
      scheduled_at: null,
      value: { version: `val_${key}`, value: fallback },
    },
    rules,
  };
}

/** One flag per selector and comparer, each listing `alice` and serving `match` to a hit. */
export function identifierFlags(as: (identifier: string) => string): unknown[] {
  return (['context', 'segment'] as const).flatMap((selector) =>
    ['equal', 'notequal', 'in', 'notin'].map((comparer) =>
      flagPayload(`${selector}-${comparer}`, 'string', { string: 'fallback' }, [
        rule(selector, comparer, [{ identifier: as('alice'), type: 'user' }], { string: 'match' }),
      ])
    )
  );
}

export type Marker = { algorithm: string; salt?: unknown } | undefined;

export const marker = (salt = SALT): Marker => ({ algorithm: 'sha256', salt });

export function rulesFile(flags: unknown[], withMarker: Marker): Record<string, unknown> {
  return {
    version: '2026-02-24',
    ...(withMarker === undefined ? {} : { identifier_hash: withMarker }),
    flags,
  };
}

/** Replaces `fetch` with a Zenmanage API whose rules file is whatever `files()` returns now. */
export function stubFiles(files: () => Record<string, unknown>): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn().mockImplementation((url: string) => {
    const body = url.includes('/v1/flag-json')
      ? { data: { cdn: 'https://cdn.example.com', path: '/rules.json' } }
      : files();

    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
  });
  vi.stubGlobal('fetch', fetchMock);

  return fetchMock;
}

export const stubFile = (flags: unknown[], withMarker: Marker): ReturnType<typeof vi.fn> =>
  stubFiles(() => rulesFile(flags, withMarker));

/** What every flag from `identifierFlags` serves to a context that is `alice`. */
export const ALICE: Record<string, string> = {
  'context-equal': 'match',
  'context-notequal': 'fallback',
  'context-in': 'match',
  'context-notin': 'fallback',
  'segment-equal': 'match',
  'segment-notequal': 'fallback',
  'segment-in': 'match',
  'segment-notin': 'fallback',
};

/** ... and to a context that is not listed. */
export const BOB: Record<string, string> = Object.fromEntries(
  Object.entries(ALICE).map(([key, value]) => [key, value === 'match' ? 'fallback' : 'match'])
);

/** ... and to a context that can't match any identifier rule, negated ones included. */
export const NOTHING_MATCHES: Record<string, string> = Object.fromEntries(
  Object.keys(ALICE).map((key) => [key, 'fallback'])
);
