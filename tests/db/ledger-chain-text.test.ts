// POLY-109c: the canonical encoding in the database (architect-ruling.md §3, §5.1; seceng H14, H16–H18, H20, H24, R3). The golden vectors are
// loaded as rows and must be hashed by the chain trigger and accepted by the verifier; the column catalog is judged against fields-v1.json;
// the verifier's SQL in the database is the repository's file, byte for byte.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must, psql } from './helpers/pg';
import { ID, expectGuardsArmed, ledgerFixture, postEntry, scratchEntity, seedAccounts, withLineGuardOff, type LedgerFx } from './helpers/ledger';
import { CHAIN_DIR, fields, type Row } from './helpers/chain-encoder';
import { chainOf, expectedChain, headOf } from './helpers/chain';

type Vector = { name: string; entry: Row; lines: Row[]; prev_hash: string; canonical: string; entry_hash: string; db?: Row };
const VECTORS = (JSON.parse(readFileSync(join(CHAIN_DIR, 'vectors.json'), 'utf8')) as { vectors: Vector[] }).vectors;
const verify = (db: string, e: string) => must(`SELECT verdict, coalesce(journal_number::text, ''), entries FROM app.verify_chain('${e}')`, db).rows[0];

/** A SQL string literal carrying exactly these code points, written as ASCII escapes so no transport can change them. */
const lit = (v: string | null | undefined): string => {
  if (v === null || v === undefined) return 'NULL';
  let out = '';
  for (const c of v) {
    const n = c.codePointAt(0)!;
    out += n >= 32 && n < 127 && c !== '\\' && c !== "'" ? c : `\\+${n.toString(16).padStart(6, '0')}`;
  }
  return `U&'${out}'`;
};

describe('the golden vectors, stored as rows', () => {
  let db: string;
  beforeAll(() => {
    db = cloneMigrated();
    // The rows are written exactly as the vector gives them: no stamp, no write-time normalisation, no bidi CHECK (the right-to-left vector).
    // POLY-216 (qa-fixture-changes.md): the vectors carry their own source_ref text, which the hash covers and which is no marker; the marker CHECK is dropped on this throwaway clone only.
    must(`ALTER TABLE public.journal_line DROP CONSTRAINT journal_line_memo_text_check;
      ALTER TABLE public.journal_entry DROP CONSTRAINT IF EXISTS journal_entry_marked;
      ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_10_stamp;
      ALTER TABLE public.journal_line DISABLE TRIGGER journal_line_10_open_entry, DISABLE TRIGGER journal_line_15_chain_guard;
      ALTER TABLE public.entity_journal_counter DISABLE TRIGGER USER;`, db);
    const entities = new Set<string>();
    for (const v of VECTORS) {
      const e = v.entry;
      const entity = e.entity_id!;
      const make = entities.has(entity) ? '' : `INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id)
        VALUES ('${entity}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'vector ${entities.size}', 'business_c_corp', '${ID.owner}');`;
      entities.add(entity);
      must(`BEGIN; SET LOCAL session_replication_role = replica;
        ${make}
        UPDATE public.entity_journal_counter SET last_number = ${e.journal_number} WHERE entity_id = '${entity}';
        INSERT INTO public.journal_entry (id, entity_id, journal_number, posting_date, description, actor_kind, actor_id, reverses_entry_id, replaces_entry_id, source_ref, created_at, created_txid)
          VALUES (${lit(e.id)}, ${lit(entity)}, ${e.journal_number}, ${lit(v.db?.posting_date ?? e.posting_date)}, ${lit(e.description)}, ${lit(e.actor_kind)}, ${lit(e.actor_id)},
            ${lit(e.reverses_entry_id)}, ${lit(e.replaces_entry_id)}, ${lit(e.source_ref)}, ${lit(v.db?.created_at ?? e.created_at)}, pg_current_xact_id());
        INSERT INTO public.journal_line (id, entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo) VALUES
          ${v.lines.map((l) => `(${lit(l.id)}, ${lit(l.entry_id)}, ${lit(l.entity_id)}, ${l.line_no}, ${lit(l.account_id)}, ${lit(l.currency)}, ${l.native_amount}, ${l.base_amount}, ${l.fx_rate ?? 'NULL'}, ${lit(l.memo)})`).join(',\n          ')};
        COMMIT;`, db);
    }
  });
  for (const v of VECTORS) {
    it(`${v.name}: app.chain_entry() stores the vector's link`, () => {
      const row = chainOf(db, v.entry.entity_id!).find((x) => x.entryId === v.entry.id);
      expect(row).toEqual({ number: Number(v.entry.journal_number), entryId: v.entry.id, prevHash: v.prev_hash, entryHash: v.entry_hash, algVersion: 1 });
    });
  }
  it('the verifier accepts every one of these chains', () => {
    for (const entity of new Set(VECTORS.map((v) => v.entry.entity_id!))) {
      const n = VECTORS.filter((v) => v.entry.entity_id === entity).length;
      expect(verify(db, entity), entity).toEqual(['ok', '', String(n)]);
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

// §5.1, §5.2, H24 (§14.9): the verifier in the database is the repository's SQL, and that SQL stands on its own.
describe('verify-v1.sql', () => {
  const FILE = () => readFileSync(join(CHAIN_DIR, 'verify-v1.sql'), 'utf8');
  const BEGIN = '-- BEGIN packages/ledger/chain/verify-v1.sql\n';
  const END = '-- END packages/ledger/chain/verify-v1.sql';
  let db: string;
  beforeAll(() => { db = cloneMigrated(); });
  it('app.verify_chain embeds the file byte for byte between its two markers', () => {
    const def = must(`SELECT replace(encode(convert_to(pg_get_functiondef('app.verify_chain(uuid)'::regprocedure), 'UTF8'), 'base64'), E'\\n', '')`, db).rows[0]![0]!;
    const body = Buffer.from(def, 'base64').toString('utf8');
    expect(body.split(BEGIN)).toHaveLength(2);
    expect(body.split(END)).toHaveLength(2);
    const embedded = body.slice(body.indexOf(BEGIN) + BEGIN.length, body.indexOf(END));
    const file = FILE();
    expect([file, `${file}\n`]).toContain(embedded);
  });
  it('app.recheck_export embeds the same file byte for byte between its two markers (V1)  [red: one space added in the 0044 copy]', () => {
    const def = must(`SELECT replace(encode(convert_to(pg_get_functiondef('app.recheck_export(uuid,bigint,text)'::regprocedure), 'UTF8'), 'base64'), E'\\n', '')`, db).rows[0]![0]!;
    const body = Buffer.from(def, 'base64').toString('utf8');
    expect(body.split(BEGIN)).toHaveLength(2);
    expect(body.split(END)).toHaveLength(2);
    const embedded = body.slice(body.indexOf(BEGIN) + BEGIN.length, body.indexOf(END));
    const file = FILE();
    expect([file, `${file}\n`]).toContain(embedded);
  });
  it('it is one SELECT with one parameter, no semicolon, no app. function, and reads the five ruled tables only', () => {
    const code = FILE().replace(/--[^\n]*/g, '').trim();
    expect(code).not.toContain(';');
    expect(code).toMatch(/\$1/);
    expect(code).not.toMatch(/\$[2-9]/);
    expect(code).not.toMatch(/\bapp\./i);
    const tables = [...new Set([...code.matchAll(/\b(?:public)\.("?)([a-z_]+)\1/gi)].map((m) => m[2]!.toLowerCase()))].sort();
    expect(tables).toEqual(['entity', 'entity_journal_counter', 'journal_chain', 'journal_entry', 'journal_line']);
    expect(code, 'H23: no recursion').not.toMatch(/\bRECURSIVE\b/i);
  });
});
