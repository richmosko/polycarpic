// POLY-223: chain version 2 in the database (ruling §2.5, §2.6, Addendum A1.1, A1.2; §8.1, §8.4; seceng SC2–SC5; P11–P13; POLY-189 item 5).
// The v2 golden vectors (vectors-v2.json, an independent encoder) are written as rows and chained by the writer; a v1 chain is planted as an
// instance before the cut-over holds it, then extended by the writer (a mixed chain); both verifiers judge both. Faults are superuser edits
// behind every guard (helpers/chain.ts tamper), each proven to have landed. Titles end [red if: <wrong build>].
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld as world } from './helpers/feeds';
import { must, psql } from './helpers/pg';
import { debit, type World } from './helpers/posting';
import { CHAIN_DIR, link, seed } from './helpers/chain-encoder';
import { asMixedChain, chainOf, headOf, openForVectors, plantVector, storedEntry, tamper, verifyWithFile, type Vector } from './helpers/chain';
import { grouped } from './helpers/import-ungroup';
import { C, body, combineLedger, originalsOf, verify } from './helpers/import-combine';

type V2 = Vector & { originals: string[] };
const V1 = (JSON.parse(readFileSync(join(CHAIN_DIR, 'vectors.json'), 'utf8')) as { vectors: Vector[] }).vectors;
const V2S = (JSON.parse(readFileSync(join(CHAIN_DIR, 'vectors-v2.json'), 'utf8')) as { vectors: V2[] }).vectors;
const v2 = (name: string): V2 => V2S.find((v) => v.name === name)!;
const MIXED = 'mixed chain: a v2 row linking from a v1 row';
const SORTED_TWIN = 'combine of three, the same originals inserted sorted';
const LINK_TABLES = ['public.journal_entry', 'public.journal_line', 'public.journal_chain', 'public.entity_journal_counter', 'public.journal_entry_original'];
const fromApp = (db: string, e: string): string[] => must(`SELECT verdict, coalesce(journal_number::text, ''), entries::text FROM app.verify_chain('${e}')`, db).rows[0]!;

// ------------------------------------------------------------------ the vectors, chained by the writer
describe('the version-2 vectors, chained by app.chain_entry() (§8.1; SC2)', () => {
  let db: string;
  const own = V2S.filter((v) => v.name !== MIXED && v.name !== SORTED_TWIN);
  const mixedEntity = v2(MIXED).entry.entity_id!;
  const v1OfMixed = V1.filter((v) => v.entry.entity_id === mixedEntity);
  beforeAll(() => {
    db = cloneMigrated();
    openForVectors(db);
    for (const v of own) plantVector(db, v, 'writer');
    for (const v of v1OfMixed) plantVector(db, v, 'planted');
    plantVector(db, v2(MIXED), 'writer');
  });
  for (const v of [...own, v2(MIXED)]) {
    it(`${v.name}: the writer stores the vector's link at version 2  [red if: the originals block is missing, unsorted, or E14 is left out for 0]`, () => {
      const row = chainOf(db, v.entry.entity_id!).find((x) => x.entryId === v.entry.id);
      expect(row).toEqual({ number: Number(v.entry.journal_number), entryId: v.entry.id, prevHash: v.prev_hash, entryHash: v.entry_hash, algVersion: 2 });
    });
  }
  it('the mixed chain holds 1, 1, 1, 2, and its head is the v2 row', () => {
    expect(chainOf(db, mixedEntity).map((r) => r.algVersion)).toEqual([1, 1, 1, 2]);
    expect(headOf(db, mixedEntity)).toEqual({ lastNumber: 4, headNumber: 4, headHash: v2(MIXED).entry_hash });
  });
  it('verify.sql (app.verify_chain) accepts the all-v2 chain and the mixed chain  [red if: the verifier builds every row at one version]', () => {
    expect(fromApp(db, own[0]!.entry.entity_id!)).toEqual(['ok', '', String(own.length)]);
    expect(fromApp(db, mixedEntity)).toEqual(['ok', '', '4']);
  });
  it('verify-v1.sql on the same chains: unknown_alg at the first v2 row (A1.3: a link-less instance holding a v2 row fails)', () => {
    expect(verifyWithFile(db, 'verify-v1.sql', own[0]!.entry.entity_id!)).toEqual(['unknown_alg', '1', String(own.length)]);
    expect(verifyWithFile(db, 'verify-v1.sql', mixedEntity)).toEqual(['unknown_alg', '4', '4']);
  });
  it('verify.sql prepared from the checkout agrees with app.verify_chain', () => {
    expect(verifyWithFile(db, 'verify.sql', mixedEntity)).toEqual(['ok', '', '4']);
  });
});

// ------------------------------------------------------------------ SC3: the old version refused
describe('a row claiming version 1 after the cut-over is refused (O5-C; SC3; AC 5)', () => {
  let db: string;
  let w: World;
  beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
  afterAll(async () => { await disconnect(); });
  /**
   * A second chain row for an entry already chained, at `alg`, as `role`, in a transaction rolled back. A BEFORE INSERT trigger and the CHECK both
   * run before the primary key, so a refusal other than journal_chain_pkey is the guard's or the CHECK's, and journal_chain_pkey means both admitted it.
   */
  let chained = '';
  const asRole = (role: string, alg: number, pre = '') => {
    chained ||= must(`SELECT entry_id FROM public.journal_chain WHERE entity_id = '${w.e}' ORDER BY journal_number LIMIT 1`, db).rows[0]![0]!;
    return psql(`BEGIN;
      ${pre}
      SET LOCAL ROLE ${role};
      INSERT INTO public.journal_chain (entity_id, journal_number, entry_id, prev_hash, entry_hash, alg_version) VALUES ('${w.e}', 9999, '${chained}', decode(repeat('00', 32), 'hex'), decode(repeat('11', 32), 'hex'), ${alg});
      ROLLBACK;`, db);
  };
  it('the guard refuses alg_version 1 as poly_journal, poly_owner and the superuser with "journal chain rows are written at version 2"; poly_app is refused before it (no INSERT grant)  [red if: journal_chain_10_version dropped]', async () => {
    await grouped(w, [{ amount: '-1.00' }]);
    for (const role of ['poly_journal', 'poly_owner', 'postgres']) {
      const r = asRole(role, 1);
      expect(r.ok, `${role}: refused`).toBe(false);
      expect(r.err, role).toContain(C.VERSION.message);
    }
    const app = asRole('poly_app', 1);
    expect(app.ok).toBe(false);
    expect(app.err).toMatch(/permission denied for table journal_chain|journal chain rows are written at version 2/);
  });
  it('with the guard disabled by the superuser, the CHECK refuses alg_version 3 (journal_chain_alg_version_check)  [red if: the CHECK left at >= 1]', () => {
    const r = asRole('postgres', 3, 'ALTER TABLE public.journal_chain DISABLE TRIGGER journal_chain_10_version;');
    expect(r.ok).toBe(false);
    expect(r.err).toContain('journal_chain_alg_version_check');
  });
  it('the positive case: alg_version 2 passes the guard and the CHECK and stops only at journal_chain_pkey', () => {
    const r = asRole('postgres', 2);
    expect(r.ok).toBe(false);
    expect(r.err).toContain('journal_chain_pkey');
  });
  it('the CHECK reads IN (1, 2) and the column is NOT NULL', () => {
    expect(must(`SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'journal_chain_alg_version_check'`, db).rows[0]![0]).toMatch(/alg_version.*(= ANY \(ARRAY\[1, 2\]\)|IN \(1, 2\))/);
    expect(must(`SELECT attnotnull FROM pg_attribute WHERE attrelid = 'public.journal_chain'::regclass AND attname = 'alg_version'`, db).rows).toEqual([['t']]);
  });
});

// ------------------------------------------------------------------ SC4, SC5: the verifier's rows over real combines
describe('the verifier over v2 rows and link rows (§8.1, §8.4; SC4, SC5)', () => {
  let db: string;
  let w: World;
  beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
  afterAll(async () => { await disconnect(); });
  /** A fresh world with a combine of `n` one-row originals: [world, R, R's journal number]. */
  async function combined(n = 2): Promise<{ x: World; R: string; jn: number; originals: string[] }> {
    const x = await world(db);
    const os = [];
    for (let i = 0; i < n; i++) os.push(await grouped(x, [{ amount: `-${i + 1}.00` }]));
    const out = await combineLedger(x, x.manager, body(os.map((o) => o.entry), [debit(x.expenses, `${(n * (n + 1)) / 2}.00`)]));
    expect(verify(db, x.e)[0], 'clean before the fault').toBe('ok');
    return { x, R: out.entry.entryId, jn: Number(out.entry.journalNumber), originals: os.map((o) => o.entry) };
  }
  const landed = (rows: string[][]) => expect(rows.length, 'the fault changed no row').toBeGreaterThan(0);

  it('a link row added to R (a third original planted): hash_mismatch at R  [red if: the verifier ignores link rows]', async () => {
    const c = await combined();
    const extra = (await grouped(c.x, [{ amount: '-9.00' }])).entry;
    landed(tamper(db, `INSERT INTO public.journal_entry_original (entity_id, entry_id, original_id) VALUES ('${c.x.e}', '${c.R}', '${extra}') RETURNING 1`, LINK_TABLES));
    expect(verify(db, c.x.e).slice(0, 2)).toEqual(['hash_mismatch', c.jn]);
  });
  it('a link row removed: hash_mismatch at R', async () => {
    const c = await combined(3);
    landed(tamper(db, `DELETE FROM public.journal_entry_original WHERE entry_id = '${c.R}' AND original_id = '${c.originals[1]}' RETURNING 1`, LINK_TABLES));
    expect(verify(db, c.x.e).slice(0, 2)).toEqual(['hash_mismatch', c.jn]);
  });
  it('a link row\'s original id swapped for another entry\'s: hash_mismatch at R  [red if: only the count is encoded]', async () => {
    const c = await combined();
    const other = (await grouped(c.x, [{ amount: '-8.00' }])).entry;
    landed(tamper(db, `UPDATE public.journal_entry_original SET original_id = '${other}' WHERE entry_id = '${c.R}' AND original_id = '${c.originals[0]}' RETURNING 1`, LINK_TABLES));
    expect(verify(db, c.x.e).slice(0, 2)).toEqual(['hash_mismatch', c.jn]);
  });
  it('a v2 row relabelled 1 after v2 rows (hash kept): downgrade at it, which ranks before its hash_mismatch  [red if: a relabelled row passes]', async () => {
    const c = await combined();
    landed(tamper(db, `UPDATE public.journal_chain SET alg_version = 1 WHERE entry_id = '${c.R}' RETURNING 1`, [...LINK_TABLES]));
    expect(verify(db, c.x.e).slice(0, 2)).toEqual(['downgrade', c.jn]);
  });
  it('the first v2 row after v1 rows relabelled 1 (hash kept): hash_mismatch at it, not downgrade (no earlier v2 link; SC5)  [red if: downgrade fires without an earlier v2 link, or the relabel passes]', async () => {
    const c = await combined();
    asMixedChain(db, c.x.e, c.jn - 1); // every row before R is version 1, R the first version-2 link
    expect(verify(db, c.x.e)[0], 'the mixed chain verifies before the fault').toBe('ok');
    landed(tamper(db, `UPDATE public.journal_chain SET alg_version = 1 WHERE entry_id = '${c.R}' RETURNING 1`, [...LINK_TABLES]));
    expect(verify(db, c.x.e).slice(0, 2)).toEqual(['hash_mismatch', c.jn]);
  });
  it('a row relabelled 3 (CHECK dropped on this clone for the fault): unknown_alg at it', async () => {
    const c = await combined();
    must(`ALTER TABLE public.journal_chain DROP CONSTRAINT IF EXISTS journal_chain_alg_version_check`, db);
    try {
      landed(tamper(db, `UPDATE public.journal_chain SET alg_version = 3 WHERE entry_id = '${c.R}' RETURNING 1`, LINK_TABLES));
      expect(verify(db, c.x.e).slice(0, 2)).toEqual(['unknown_alg', c.jn]);
    } finally {
      tamper(db, `UPDATE public.journal_chain SET alg_version = 2 WHERE alg_version = 3`, LINK_TABLES);
      must(`ALTER TABLE public.journal_chain ADD CONSTRAINT journal_chain_alg_version_check CHECK (alg_version IN (1, 2))`, db);
    }
  });
  it('SC5, §8.4: a 1, 2, 1 chain, the third row carrying a correct v1 hash for its place: downgrade at 3 (not hash_mismatch)  [red if: verify.sql\'s downgrade rule removed]', async () => {
    const x = await world(db);
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await grouped(x, [{ amount: `-${i + 1}.00` }])).entry);
    const rows = chainOf(db, x.e);
    expect(rows.map((r) => r.algVersion), 'three v2 rows to rewrite').toEqual([2, 2, 2]);
    // Rewrite the chain as 1, 2, 1, each hash correct for its version and place, the head moved with it.
    let prev = seed(x.e);
    const hashes = rows.map((r, i) => {
      const alg = i === 1 ? '2' : '1';
      const { entry, lines } = storedEntry(db, r.entryId);
      const h = link(prev, entry, lines, alg, alg === '2' ? originalsOf(db, r.entryId) : []);
      const out = { id: r.entryId, prev: prev.toString('hex'), hash: h.toString('hex'), alg };
      prev = h;
      return out;
    });
    landed(tamper(db, `${hashes.map((h) => `UPDATE public.journal_chain SET alg_version = ${h.alg}, prev_hash = decode('${h.prev}', 'hex'), entry_hash = decode('${h.hash}', 'hex') WHERE entry_id = '${h.id}'`).join(';\n')};
      UPDATE public.entity_journal_counter SET head_hash = decode('${hashes[2]!.hash}', 'hex') WHERE entity_id = '${x.e}' RETURNING 1`));
    expect(chainOf(db, x.e).map((r) => r.algVersion), 'the fault landed').toEqual([1, 2, 1]);
    expect(verify(db, x.e).slice(0, 2)).toEqual(['downgrade', 3]);
  });
  it('SC4, A1.2: a link row naming a v1 entry as R: hash_mismatch at that entry\'s journal number  [red if: verify.sql drops the uncovered-link clause]', async () => {
    const x = await world(db);
    const a = (await grouped(x, [{ amount: '-1.00' }])).entry;
    const b = (await grouped(x, [{ amount: '-2.00' }])).entry;
    const rows = chainOf(db, x.e);
    // Make the first entry a correct v1 row (hash for v1 at its place, the next link moved with it), so only the link row is wrong.
    const { entry, lines } = storedEntry(db, a);
    const h1 = link(seed(x.e), entry, lines, '1');
    const s2 = storedEntry(db, b);
    const h2 = link(h1, s2.entry, s2.lines, '2', []);
    landed(tamper(db, `UPDATE public.journal_chain SET alg_version = 1, entry_hash = decode('${h1.toString('hex')}', 'hex') WHERE entry_id = '${a}';
      UPDATE public.journal_chain SET prev_hash = decode('${h1.toString('hex')}', 'hex'), entry_hash = decode('${h2.toString('hex')}', 'hex') WHERE entry_id = '${b}';
      UPDATE public.entity_journal_counter SET head_hash = decode('${h2.toString('hex')}', 'hex') WHERE entity_id = '${x.e}' RETURNING 1`));
    expect(verify(db, x.e)[0], 'the rewritten 1, 2 chain is clean').toBe('ok');
    landed(tamper(db, `INSERT INTO public.journal_entry_original (entity_id, entry_id, original_id) VALUES ('${x.e}', '${a}', '${b}') RETURNING 1`, LINK_TABLES));
    expect(verify(db, x.e).slice(0, 2)).toEqual(['hash_mismatch', rows[0]!.number]);
  });
  it('SC4, A1.2: a link row naming an entry absent from the entity: hash_mismatch at 1', async () => {
    const x = await world(db);
    const a = (await grouped(x, [{ amount: '-1.00' }])).entry;
    expect(verify(db, x.e)[0]).toBe('ok');
    landed(tamper(db, `INSERT INTO public.journal_entry_original (entity_id, entry_id, original_id) VALUES ('${x.e}', '00000000-0000-4000-8000-00000000dead', '${a}') RETURNING 1`, LINK_TABLES));
    expect(verify(db, x.e).slice(0, 2)).toEqual(['hash_mismatch', 1]);
  });
  it('SC4: a link row of another entity naming this entity\'s entry is not read for this entity (entity_id = $1)', async () => {
    const c = await combined();
    const y = await world(db);
    landed(tamper(db, `INSERT INTO public.journal_entry_original (entity_id, entry_id, original_id) VALUES ('${y.e}', '${c.R}', '00000000-0000-4000-8000-00000000cafe') RETURNING 1`, LINK_TABLES));
    expect(verify(db, c.x.e)[0]).toBe('ok');
  });
});
