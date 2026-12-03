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
const LIST = { 'second-step › sixth sign-in in a minute': 'makes more than 5 limited calls itself', 'rate-limit › the 429': 'the shared address' };
const list = () => file('expected.json', JSON.stringify(LIST));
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
