// POLY-143 ruling S2: the leg check infra/ci/slot-waits.mjs. A chromium leg records no slot wait except from a test named, with its reason, in
// apps/web/tests/e2e/expected-waits.json ({ "<full title>": "<reason>" }).
// Contract: `node infra/ci/slot-waits.mjs <slot-waits.jsonl> <expected-waits.json>`; each jsonl line is {title, address, path, waitedMs}.
//   exit 0 and no stderr when every line's title is a KEY of the list (exact match), or the jsonl file does not exist (zero waits), or it is empty.
//   exit 1 on any line whose title is missing, null, empty or not a key of the list; stderr names each offending line number and title.
//   exit 1 on an unreadable list, a list that is not a JSON object, or a jsonl line that is not JSON (fail closed).
// Red if the check treats a missing title as allowed, or matches titles by substring.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { node } from './helpers.ts';

const dir = mkdtempSync(join(tmpdir(), 'poly143-waits-'));
let n = 0;
const file = (name: string, body: string) => { const p = join(dir, `${++n}-${name}`); writeFileSync(p, body); return p; };
// The list's shape (ruling at b9cffee0): { byTitle: { "<title>": "<reason>" }, byPrefix: [ { pathPrefix, address, specs, reason } ] }.
// A line passes only with a non-empty string title AND (the title is a key of byTitle, OR the address is exactly `shared`, the path starts with an
// entry's pathPrefix, and the title starts with "<spec> › " for a spec in that entry's `specs`). A byPrefix entry is valid only with address exactly
// `shared`, a non-empty pathPrefix ending in `/`, a non-empty `specs` array of spec file names (*.spec.ts), and a non-empty reason; any other entry
// makes the list invalid and the check exits 1 (even when the jsonl file is missing or empty).
const ENTRY = { pathPrefix: 'B/', address: 'shared', specs: ['providers.spec.ts', 'viewer-gate.spec.ts'], reason: 'the provider stacks share one real bucket' };
const LIST = { byTitle: { 'second-step › sixth sign-in in a minute': 'makes more than 5 limited calls itself', 'rate-limit › the 429': 'the shared address' }, byPrefix: [ENTRY] };
const list = (l: unknown = LIST) => file('expected.json', JSON.stringify(l));
const withEntry = (over: Record<string, unknown>) => ({ ...LIST, byPrefix: [{ ...ENTRY, ...over }] });
const line = (title: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ title, address: '198.18.0.5', path: '/api/auth/sign-in/email', waitedMs: 41000, ...extra });
const run = (jsonl: string, expected: string) => node('slot-waits.mjs', { args: [jsonl, expected] });

describe('slot-waits.mjs (S2)', () => {
  it('a listed title passes  [red if: the list is not consulted]', () => {
    const r = run(file('w.jsonl', `${line('rate-limit › the 429')}\n${line('second-step › sixth sign-in in a minute')}\n`), list());
    expect(r.code, r.stderr).toBe(0);
  });
  it('an unlisted title fails and is named  [red if: any title is allowed]', () => {
    const r = run(file('w.jsonl', `${line('rate-limit › the 429')}\n${line('entities › creates one')}\n`), list());
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('entities › creates one');
    expect(r.stderr).toMatch(/\b2\b/); // the line number of the offender
  });
  it('a line with a null, empty, missing or non-string title fails  [red if: a missing title is treated as allowed]', () => {
    for (const bad of [line(null), line(''), line('   '), JSON.stringify({ address: '198.18.0.5', path: '/x', waitedMs: 1 }), line(7)]) {
      const r = run(file('w.jsonl', `${bad}\n`), list());
      expect(r.code, bad).toBe(1);
    }
  });
  it('titles are matched exactly, never by substring or prefix  [red if: a title that contains a listed one passes]', () => {
    for (const t of ['rate-limit › the 429 again', 'rate-limit', 'the 429', 'RATE-LIMIT › THE 429', ' rate-limit › the 429']) {
      expect(run(file('w.jsonl', `${line(t)}\n`), list()).code, t).toBe(1);
    }
  });
  it('a list key that is a substring of an unlisted title does not admit it, and a key may not be admitted through an inherited property  [red if: the list is read as a plain object lookup of "toString"]', () => {
    for (const t of ['toString', '__proto__', 'constructor', 'hasOwnProperty']) expect(run(file('w.jsonl', `${line(t)}\n`), list()).code, t).toBe(1);
  });
  it('no file counts as zero waits and an empty file passes  [red if: a missing file fails the leg]', () => {
    expect(run(join(dir, 'does-not-exist.jsonl'), list()).code).toBe(0);
    expect(run(file('empty.jsonl', ''), list()).code).toBe(0);
    expect(run(file('blank.jsonl', '\n\n'), list()).code).toBe(0);
  });
  it('fails closed on a list that is missing, not an object, or not JSON, and on a jsonl line that is not JSON  [red if: a broken input passes]', () => {
    const w = file('w.jsonl', `${line('rate-limit › the 429')}\n`);
    expect(run(w, join(dir, 'no-list.json')).code).toBe(1);
    expect(run(w, file('arr.json', '["rate-limit › the 429"]')).code).toBe(1);
    expect(run(w, file('bad.json', '{not json')).code).toBe(1);
    expect(run(file('bad.jsonl', 'not json\n'), list()).code).toBe(1);
  });
  it('one bad line among good ones fails the whole leg  [red if: the first line decides]', () => {
    const r = run(file('w.jsonl', `${line('rate-limit › the 429')}\n${line('rate-limit › the 429')}\n${line('nobody › listed this')}\n`), list());
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('nobody › listed this');
  });
});

describe('slot-waits.mjs (S2): the provider-stack prefix entry', () => {
  const PROVIDER = 'providers.spec.ts › Google sign-in › lands on the dashboard';
  const V3 = 'viewer-gate.spec.ts › after a Google and a GitHub sign-in › V3 [red]: after a Google sign-in';
  const wait = (title: unknown, address: string, path: string) => line(title, { address, path });
  const go = (lines: string[], l: unknown = LIST) => run(file('w.jsonl', `${lines.join('\n')}\n`), list(l));

  it('a B/sign-in/social wait at shared from an unlisted title in a listed spec passes  [red if: the prefix entry is not honoured]', () => {
    for (const t of [PROVIDER, V3]) expect(go([wait(t, 'shared', 'B/sign-in/social')]).code, t).toBe(0);
    expect(go([wait(PROVIDER, 'shared', 'B/sign-up/email')]).code, 'any path under the prefix').toBe(0);
  });
  it('the same wait at a private address fails  [red if: the prefix is matched at any address]', () => {
    const r = go([wait(PROVIDER, '198.18.0.9', 'B/sign-in/social')]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(PROVIDER);
    for (const a of ['Shared', 'shared ', 'sharedx', '', 'shared-2']) expect(go([wait(PROVIDER, a, 'B/sign-in/social')]).code, JSON.stringify(a)).toBe(1);
  });
  it('a /sign-in/email wait at shared from an unlisted title fails, and so does a path that only contains the prefix  [red if: the prefix covers non-B/ paths or matches inside the path]', () => {
    expect(go([wait(PROVIDER, 'shared', '/sign-in/email')]).code).toBe(1);
    expect(go([wait(PROVIDER, 'shared', '/api/B/sign-in/social')]).code).toBe(1);
    expect(go([wait(PROVIDER, 'shared', 'b/sign-in/social')]).code).toBe(1);
  });
  it('a B/ wait at shared with a null, empty or missing title fails  [red if: a prefix match excuses a missing title]', () => {
    for (const bad of [wait(null, 'shared', 'B/sign-in/social'), wait('', 'shared', 'B/sign-in/social'), JSON.stringify({ address: 'shared', path: 'B/sign-in/social', waitedMs: 1 })]) expect(go([bad]).code, bad).toBe(1);
  });
  it('a B/ wait at shared whose title comes from a spec not in `specs` fails, and the spec name is matched with the separator  [red if: any spec is accepted, or the match is by substring]', () => {
    expect(go([wait('offers.spec.ts › the owner invites an address', 'shared', 'B/sign-in/social')]).code).toBe(1);
    expect(go([wait('providers.spec.ts-extra › a test', 'shared', 'B/sign-in/social')]).code).toBe(1);
    expect(go([wait('providers.spec.ts', 'shared', 'B/sign-in/social')]).code, 'no separator, no test name').toBe(1);
    expect(go([wait('x providers.spec.ts › a test', 'shared', 'B/sign-in/social')]).code, 'the spec must lead the title').toBe(1);
  });
  it('an empty or blank title fails even when the list has that very key  [red if: the title check is dropped and the key lookup answers for it]', () => {
    const odd = { ...LIST, byTitle: { ...LIST.byTitle, '': 'an empty key', '  ': 'a blank key' } };
    for (const t of ['', '  ']) {
      expect(go([wait(t, '198.18.0.9', '/sign-in/email')], odd).code, JSON.stringify(t)).toBe(1);
      expect(go([wait(t, 'shared', 'B/sign-in/social')], odd).code, `${JSON.stringify(t)} under the prefix`).toBe(1);
    }
    expect(go([wait('rate-limit › the 429', 'shared', '/x')], odd).code, 'control: a real listed title still passes with those keys present').toBe(0);
  });
  it('a listed title still passes at any address and path  [red if: byTitle is dropped when a prefix entry exists]', () => {
    expect(go([wait('rate-limit › the 429', '198.18.0.9', '/second-step/reauth/begin')]).code).toBe(0);
  });
  it('a byPrefix entry that is not valid makes the list invalid, so the check exits 1 even with no waits  [red if: an invalid entry is tolerated]', () => {
    const invalid: [string, unknown][] = [
      ['no specs', withEntry({ specs: undefined })], ['empty specs', withEntry({ specs: [] })], ['specs that are not spec files', withEntry({ specs: ['providers'] })],
      ['specs not an array', withEntry({ specs: 'providers.spec.ts' })], ['a non-shared address', withEntry({ address: '198.18.0.9' })], ['no address', withEntry({ address: undefined })],
      ['an empty prefix', withEntry({ pathPrefix: '' })], ['a prefix without a trailing slash', withEntry({ pathPrefix: 'B' })], ['no reason', withEntry({ reason: undefined })],
      ['an empty reason', withEntry({ reason: '   ' })], ['byPrefix not an array', { ...LIST, byPrefix: ENTRY }],
    ];
    for (const [what, l] of invalid) {
      const noWaits = run(join(dir, 'does-not-exist.jsonl'), list(l));
      expect(noWaits.code, what).toBe(1);
      expect(noWaits.stderr, what).toMatch(/byPrefix|invalid|list/i);
    }
  });
  it('a list without byPrefix, or with an empty byPrefix, is valid and grants nothing by prefix  [red if: the prefix is granted by default]', () => {
    for (const l of [{ byTitle: LIST.byTitle }, { byTitle: LIST.byTitle, byPrefix: [] }]) {
      expect(go([wait('rate-limit › the 429', 'shared', '/x')], l).code).toBe(0);
      expect(go([wait(PROVIDER, 'shared', 'B/sign-in/social')], l).code).toBe(1);
    }
  });
});
