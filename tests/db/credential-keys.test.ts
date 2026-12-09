// POLY-205 thin slice (qa): the publish seam the backend builds against. Sources: ruling.md @ beb45d0a §5.1, §5.2, §5.4, §9;
// security-conditions.md KP9, KP10, KP11. The rest of the red set (replace, flag, restore, audit, mint, races) lands in later commits of this file.
// Every refusal asserts SQLSTATE and text, with a positive case beside it.
// Red today: migrations 0047/0048 do not exist, so app.credential_public_key and app.publish_credential_keys are missing (42P01, 42883).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asWorker } from './helpers/job';
import { importFixture, type ImportFx } from './helpers/import';
import { tx } from './helpers/auth-tx';
import { codeOf, fails, msgOf } from './helpers/second-step';
import { fakePublic, keyRows, PUBLISH, publishKeys } from './helpers/credential-keys';

let f: ImportFx;
let db: string;
beforeAll(async () => { f = await importFixture(); db = f.db; });
afterAll(async () => { await f?.close(); });

describe('publish: the worker publishes its set through the definer', () => {
  it('a first publish inserts the rows and answers the counts; poly_app reads them [red if: the table or the definer is missing]', async () => {
    const a = fakePublic(); const b = fakePublic();
    const r = await publishKeys(db, ['k1', 'k2'], [a, b]);
    expect(r).toEqual({ published: 2, retired: 0, replaced: [], flagged: 0, restored: 0 });
    expect(keyRows(db)).toEqual([{ keyId: 'k1', hex: a.toString('hex'), retired: false }, { keyId: 'k2', hex: b.toString('hex'), retired: false }]);
    // the table web reads: poly_app SELECT on all four columns
    const seen = await tx(db, 'poly_app', async (q) => (await q('SELECT key_id, public_key, published_at, retired_at FROM app.credential_public_key ORDER BY key_id')).rows);
    expect(seen.map((x: any) => x.key_id)).toEqual(['k1', 'k2']);
    expect(Buffer.from(seen[0].public_key).equals(a)).toBe(true);
    expect(seen[0].published_at).toBeInstanceOf(Date);
    expect(seen[0].retired_at).toBeNull();
  });

  it('the empty set is valid and retires every key [red if: an empty publish is refused or retires nothing]', async () => {
    const r = await publishKeys(db, [], []);
    expect(r.published).toBe(0);
    expect(r.retired).toBe(2);
    expect(keyRows(db).every((k) => k.retired)).toBe(true);
  });
});

describe('publish: refusals, each with SQLSTATE and text, each changing nothing', () => {
  const before = () => JSON.stringify(keyRows(db));
  const k = () => fakePublic();
  const cases: [string, () => [unknown, unknown]][] = [
    ['NULL ids', () => [null, [k()]]],
    ['NULL keys', () => [['k1'], null]],
    ['lengths differ', () => [['k1', 'k2'], [k()]]],
    ['more than 64 entries', () => [Array.from({ length: 65 }, (_, i) => `k${i}`), Array.from({ length: 65 }, k)]],
    ['id off the grammar (upper case)', () => [['K1'], [k()]]],
    ['id off the grammar (leading dash)', () => [['-k1'], [k()]]],
    ['id off the grammar (33 chars)', () => [['k'.repeat(33)], [k()]]],
    ['repeated id', () => [['k1', 'k1'], [k(), k()]]],
    ['key of 31 bytes', () => [['k1'], [Buffer.alloc(31, 7)]]],
    ['key of 33 bytes', () => [['k1'], [Buffer.alloc(33, 7)]]],
    ['all-zero key', () => [['k1'], [Buffer.alloc(32)]]],
  ];
  it.each(cases)('%s: 22023 "credential key publish refused", no row changes [red if: the shape check is missing or writes first]', async (_n, mk) => {
    const snap = before();
    const [ids, keys] = mk();
    const x = await fails(asWorker(db, (q) => q(PUBLISH, [ids, keys])));
    expect(x, 'refused').not.toBeNull();
    expect(codeOf(x)).toBe('22023');
    expect(msgOf(x)).toBe('credential key publish refused');
    expect(before()).toBe(snap);
  });
  it('64 entries is the ceiling and is accepted [positive case for the 65 refusal]', async () => {
    const ids = Array.from({ length: 64 }, (_, i) => `m${i}`);
    const r = await publishKeys(db, ids, ids.map(k));
    expect(r.published).toBe(64);
    await publishKeys(db, [], []);
  });
  it('any other call text: 42501 "an identity definer must be called on its own" [red if: the current_query check is missing]', async () => {
    const x = await fails(asWorker(db, (q) => q('SELECT published FROM app.publish_credential_keys($1, $2)', [['k1'], [fakePublic()]])));
    expect(codeOf(x)).toBe('42501');
    expect(msgOf(x)).toBe('an identity definer must be called on its own');
  });
});

describe('grants: who may reach the table and the definer', () => {
  it('poly_app: INSERT, UPDATE and DELETE are refused 42501, and it may not call the definer [red if: poly_app holds more than SELECT]', async () => {
    for (const sql of [
      `INSERT INTO app.credential_public_key (key_id, public_key) VALUES ('kx', '\\x${'11'.repeat(32)}')`,
      `UPDATE app.credential_public_key SET retired_at = now()`,
      `DELETE FROM app.credential_public_key`,
    ]) {
      const x = await fails(tx(db, 'poly_app', (q) => q(sql)));
      expect(codeOf(x), sql).toBe('42501');
    }
    const y = await fails(tx(db, 'poly_app', (q) => q(PUBLISH, [['k1'], [fakePublic()]])));
    expect(codeOf(y)).toBe('42501');
  });
  it('poly_worker: SELECT on the table is refused 42501, it holds nothing [red if: poly_worker is granted SELECT]', async () => {
    const x = await fails(asWorker(db, (q) => q('SELECT key_id FROM app.credential_public_key')));
    expect(codeOf(x)).toBe('42501');
  });
});
