// POLY-109c: the canonical encoding in the database (architect-ruling.md §3, §5.1; seceng H14, H16–H18, H20, H24, R3). Split by POLY-223 (ruling §9):
// the version-1 golden vectors are planted as chain rows, as an instance from before the cut-over holds them, and judged by both verifiers
// (verify.sql in app.verify_chain, and verify-v1.sql prepared from the checkout); the version-2 vectors, produced by the writer, are
// ledger-chain-v2.test.ts. The column catalog is judged against fields-v1.json; the verifiers in the database are the repository's files.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must, psql } from './helpers/pg';
import { ID, expectGuardsArmed, ledgerFixture, postEntry, scratchEntity, seedAccounts, withLineGuardOff, type LedgerFx } from './helpers/ledger';
import { CHAIN_DIR, fields } from './helpers/chain-encoder';
import { chainOf, expectedChain, headOf, openForVectors, plantVector, verifyWithFile, type Vector } from './helpers/chain';

const VECTORS = (JSON.parse(readFileSync(join(CHAIN_DIR, 'vectors.json'), 'utf8')) as { vectors: Vector[] }).vectors;
const verify = (db: string, e: string) => must(`SELECT verdict, coalesce(journal_number::text, ''), entries FROM app.verify_chain('${e}')`, db).rows[0];

describe('the version-1 golden vectors, planted as chain rows (an instance before the cut-over)', () => {
  let db: string;
  beforeAll(() => {
    db = cloneMigrated();
    openForVectors(db);
    for (const v of VECTORS) plantVector(db, v, 'planted');
  });
  for (const v of VECTORS) {
    it(`${v.name}: the planted row is the vector's link at version 1`, () => {
      const row = chainOf(db, v.entry.entity_id!).find((x) => x.entryId === v.entry.id);
      expect(row).toEqual({ number: Number(v.entry.journal_number), entryId: v.entry.id, prevHash: v.prev_hash, entryHash: v.entry_hash, algVersion: 1 });
    });
  }
  it('verify.sql (app.verify_chain) accepts every one of these version-1 chains  [red if: verify.sql builds a v1 row\'s canonical with E1 2 or an originals block]', () => {
    for (const entity of new Set(VECTORS.map((v) => v.entry.entity_id!))) {
      const n = VECTORS.filter((v) => v.entry.entity_id === entity).length;
      expect(verify(db, entity), entity).toEqual(['ok', '', String(n)]);
    }
  });
  it('verify-v1.sql, prepared from the checkout, accepts every one of them too', () => {
    for (const entity of new Set(VECTORS.map((v) => v.entry.entity_id!))) {
      const n = VECTORS.filter((v) => v.entry.entity_id === entity).length;
      expect(verifyWithFile(db, 'verify-v1.sql', entity), entity).toEqual(['ok', '', String(n)]);
    }
  });
});

describe('the encoding does not read session settings (H17)', () => {
  let f: LedgerFx;
  beforeAll(async () => { f = await ledgerFixture(); });
  afterAll(async () => { try { expectGuardsArmed(f.db); } finally { await f?.close(); } });
  const SETTINGS = ["SET LOCAL TimeZone = 'Pacific/Chatham'", "SET LOCAL DateStyle = 'SQL, DMY'", "SET LOCAL IntervalStyle = 'sql_standard'", "SET LOCAL bytea_output = 'escape'"];

  it('posting under a non-UTC zone and SQL, DMY stores the reference hash, and the verifier under the same settings says ok', async () => {
    const e = await scratchEntity(f, ID.owner);
    const a = seedAccounts(f.db, e, 's');
    const id = await f.tenant(ID.owner, async (tx) => {
      for (const s of SETTINGS) await f.q(tx, s);
      return postEntry(f, tx, e, [{ account: a.cash, amount: '1.0000' }, { account: a.sales, amount: '-1.0000' }], { date: '2026-03-04' });
    });
    expect(chainOf(f.db, e)).toEqual(expectedChain(f.db, e, [id]));
    const r = must(`BEGIN; ${SETTINGS.join('; ')}; SELECT verdict FROM app.verify_chain('${e}'); ROLLBACK;`, f.db);
    expect(r.rows).toEqual([['ok']]);
  });

  // H18, §3.2: normalised once, at write; the hash covers the stored bytes.
  it('description and memo are stored NFC (source_ref is one of four constants since POLY-216), and the hash is over the stored text', async () => {
    const NFD = 'Cafe\u0301';
    const NFC = 'Caf\u00e9';
    expect(NFD.normalize('NFC')).toBe(NFC);
    expect(NFD).not.toBe(NFC);
    const e = await scratchEntity(f, ID.owner);
    const a = seedAccounts(f.db, e, 'n');
    const id = await f.tenant(ID.owner, async (tx) => {
      const x = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-03-04', $2, 'manual') RETURNING id`, [e, NFD]))[0].id as string;
      await f.q(tx, `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, memo) VALUES ($1, $2, 1, $3, 'USD', 1, 1, $5), ($1, $2, 2, $4, 'USD', -1, -1, NULL)`, [x, e, a.cash, a.sales, NFD]);
      return x;
    });
    const stored = must(`SELECT encode(convert_to(j.description, 'UTF8'), 'hex'), encode(convert_to(j.source_ref, 'UTF8'), 'hex'), encode(convert_to(l.memo, 'UTF8'), 'hex')
      FROM public.journal_entry j JOIN public.journal_line l ON l.entry_id = j.id AND l.line_no = 1 WHERE j.id = '${id}'`, f.db).rows[0];
    const hex = Buffer.from(NFC, 'utf8').toString('hex');
    expect(stored).toEqual([hex, Buffer.from('manual', 'utf8').toString('hex'), hex]);
    expect(chainOf(f.db, e)).toEqual(expectedChain(f.db, e, [id]));
  });
  it('the server encoding is UTF8', () => { expect(must('SHOW server_encoding', f.db).rows).toEqual([['UTF8']]); });

  // H20: random entries, posted through the database; the reference encoder and the verifier agree on every one.
  it('100 random entries of 2 to 50 lines: every stored hash is the reference hash and the verifier says ok', async () => {
    let s = 109;
    const rnd = (n: number) => { s = (s * 48271) % 2147483647; return s % n; };
    const WORDS = ['Rent', '\u00e9', 'e\u0301', '\u00fc', '\u{1F600}', '\u{20BB7}', '|', "'", '"', '\\', '\u00ff', ' ', '\u200d', '\u2014', 'ff'];
    const text = (max: number) => Array.from({ length: rnd(max) }, () => WORDS[rnd(WORDS.length)]).join('');
    const e = await scratchEntity(f, ID.owner);
    const a = seedAccounts(f.db, e, 'r');
    const ids: string[] = [];
    for (let i = 0; i < 100; i++) {
      const n = 2 + rnd(49);
      const amounts = Array.from({ length: n - 1 }, () => (rnd(2_000_000) - 1_000_000) || 7);
      amounts.push(-amounts.reduce((x, y) => x + y, 0));
      const dec = (v: number) => `${v < 0 ? '-' : ''}${Math.floor(Math.abs(v) / 10_000)}.${String(Math.abs(v) % 10_000).padStart(4, '0')}`;
      // POLY-216 (SC §4.1): random FX lines (rate set, base <> native) are outside L2 under every marker; the hand guards are off for each entry, re-armed in finally.
      ids.push(await withLineGuardOff(f.db, () => f.tenant(ID.owner, async (tx) => {
        const id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, $2, $3, $4) RETURNING id`,
          [e, `20${10 + rnd(16)}-0${1 + rnd(9)}-1${rnd(10)}`, text(20), 'manual']))[0].id as string;
        const rows = amounts.map((v, k) => ({ n: k + 1, base: dec(v), native: dec(v || 1), fx: rnd(3) ? null : `${1 + rnd(9)}.${rnd(1_000_000)}`, memo: rnd(2) ? null : text(15), account: k % 2 ? a.sales : a.cash }));
        await f.q(tx, `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo)
          SELECT $1, $2, x.n, x.account, 'USD', x.native, x.base, x.fx, x.memo FROM json_to_recordset($3::json) AS x(n int, account uuid, native numeric, base numeric, fx numeric, memo text)`, [id, e, JSON.stringify(rows)]);
        return id;
      })));
    }
    expect(chainOf(f.db, e)).toEqual(expectedChain(f.db, e, ids));
    expect(headOf(f.db, e).headNumber).toBe(100);
    expect(verify(f.db, e)).toEqual(['ok', '', '100']);
  }, 240_000);
});

// R3 (§14.18): the columns of the two tables are exactly what fields-v1.json encodes or excludes.
describe('the column catalog against fields-v1.json', () => {
  let db: string;
  beforeAll(() => { db = cloneMigrated(); });
  /** Columns in neither list, and listed names that are no column. `setup` runs first in a rolled-back transaction. */
  function gaps(setup = ''): string[] {
    const r = psql(`BEGIN; ${setup}
      SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('journal_entry', 'journal_line'); ROLLBACK;`, db);
    expect(r.ok, r.err).toBe(true);
    const have = r.rows.map(([t, c]) => `${t}.${c}`);
    const listed = (['journal_entry', 'journal_line'] as const).flatMap((t) => [...fields()[t].encoded, ...Object.keys(fields()[t].excluded)].map((c) => `${t}.${c}`));
    return [...have.filter((c) => !listed.includes(c)).map((c) => `not listed: ${c}`), ...listed.filter((c) => !have.includes(c)).map((c) => `not a column: ${c}`),
      ...listed.filter((c, i) => listed.indexOf(c) !== i).map((c) => `listed twice: ${c}`)];
  }
  it('every column is encoded or excluded, and nothing else is listed', () => { expect(gaps()).toEqual([]); });
  it('a column added to either table is reported', () => {
    expect(gaps('ALTER TABLE public.journal_entry ADD COLUMN qa_note text;')).toEqual(['not listed: journal_entry.qa_note']);
    expect(gaps('ALTER TABLE public.journal_line ADD COLUMN qa_tag text;')).toEqual(['not listed: journal_line.qa_tag']);
  });
});

// §5.1, §5.2, H24 (§14.9); POLY-223 §2.6: the verifier in the database is the repository's verify.sql; verify-v1.sql stays for instances with
// no link table. Each stands on its own.
describe('verify.sql in the database, and both files on their own', () => {
  const FILE = (f: string) => readFileSync(join(CHAIN_DIR, f), 'utf8');
  const BEGIN = '-- BEGIN packages/ledger/chain/verify.sql\n';
  const END = '-- END packages/ledger/chain/verify.sql';
  let db: string;
  beforeAll(() => { db = cloneMigrated(); });
  const embedded = (fn: string): string => {
    const def = must(`SELECT replace(encode(convert_to(pg_get_functiondef('${fn}'::regprocedure), 'UTF8'), 'base64'), E'\\n', '')`, db).rows[0]![0]!;
    const body = Buffer.from(def, 'base64').toString('utf8');
    expect(body.split(BEGIN), `${fn}: one BEGIN marker`).toHaveLength(2);
    expect(body.split(END), `${fn}: one END marker`).toHaveLength(2);
    expect(body, `${fn} no longer embeds verify-v1.sql`).not.toContain('-- BEGIN packages/ledger/chain/verify-v1.sql');
    return body.slice(body.indexOf(BEGIN) + BEGIN.length, body.indexOf(END));
  };
  it('app.verify_chain embeds verify.sql byte for byte between its two markers  [red if: it still embeds verify-v1.sql]', () => {
    expect([FILE('verify.sql'), `${FILE('verify.sql')}\n`]).toContain(embedded('app.verify_chain(uuid)'));
  });
  it('app.recheck_export embeds the same file byte for byte (V1)  [red: one space added in the 0058 copy]', () => {
    expect([FILE('verify.sql'), `${FILE('verify.sql')}\n`]).toContain(embedded('app.recheck_export(uuid,bigint,text)'));
  });
  const shape = (f: string, tables: string[]) => {
    const code = FILE(f).replace(/--[^\n]*/g, '').trim();
    expect(code, f).not.toContain(';');
    expect(code, f).toMatch(/\$1/);
    expect(code, f).not.toMatch(/\$[2-9]/);
    expect(code, f).not.toMatch(/\bapp\./i);
    expect([...new Set([...code.matchAll(/\b(?:public)\.("?)([a-z_]+)\1/gi)].map((m) => m[2]!.toLowerCase()))].sort(), f).toEqual(tables);
    expect(code, `${f}: H23, no recursion`).not.toMatch(/\bRECURSIVE\b/i);
  };
  it('verify-v1.sql is one SELECT with one parameter, no semicolon, no app. function, and reads the five ruled tables only', () => {
    shape('verify-v1.sql', ['entity', 'entity_journal_counter', 'journal_chain', 'journal_entry', 'journal_line']);
  });
  it('verify.sql is the same shape and reads those five and the link table', () => {
    shape('verify.sql', ['entity', 'entity_journal_counter', 'journal_chain', 'journal_entry', 'journal_entry_original', 'journal_line']);
  });
  it('SC4, A1.2: every read of the link table in verify.sql carries entity_id = $1  [red if: a link-table read without the entity filter]', () => {
    const code = FILE('verify.sql').replace(/--[^\n]*/g, '');
    const reads = [...code.matchAll(/public\.journal_entry_original\s+(?:AS\s+)?([a-z_0-9]+)/gi)];
    expect(reads.length, 'verify.sql reads the link table').toBeGreaterThanOrEqual(1);
    for (const m of reads) {
      const tail = code.slice(m.index!, m.index! + 600);
      expect(tail, `the read at ${m.index} filters ${m[1]}.entity_id = $1`).toMatch(new RegExp(`\\b${m[1]}\\.entity_id\\s*=\\s*\\$1\\b`));
    }
  });
  it('SC2, A1.1: verify.sql orders the originals block by the uuid or by text COLLATE "C", never by text under the default collation', () => {
    const code = FILE('verify.sql').replace(/--[^\n]*/g, '');
    const orders = [...code.matchAll(/ORDER BY\s+([^,)\n]*original_id[^,)\n]*)/gi)].map((m) => m[1]!.trim());
    expect(orders.length, 'an ORDER BY over original_id').toBeGreaterThanOrEqual(1);
    for (const o of orders) expect(o, o).toMatch(/^[a-z_0-9]+\.original_id(\s+ASC)?$|COLLATE\s+"C"/i);
  });
});
