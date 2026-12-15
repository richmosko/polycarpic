// POLY-110 R9 / criterion 6 / S12 / S22(3): the export's head equals the verifier's, and the file's own rows recompute it with the test-only
// encoder (helpers/chain-encoder.ts, written from ENCODING.md). "The file's head equals head()" alone passes when both are read in
// different snapshots or when the file lacks the chained fields, so the head is recomputed from the rows, never compared to a stored value only.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must as sql } from './helpers/sql';
import { api, connect, disconnect } from './helpers/web-api';
import { asUser, legs, raw } from './helpers/posting';
import { postEntry } from '../../packages/ledger/src/index.ts';
import { exportBytes, exportWorld, freshOwner, headFromRows, rowsOfFile, storedHead, type ExportWorld } from './helpers/export';

let db: string;
let x: ExportWorld;
beforeAll(async () => { db = cloneMigrated(); connect(db); x = await exportWorld(db); });
afterAll(() => disconnect());

const verifier = (e: string): { verdict: string; entries: number } => {
  // the sql helper keeps one session per database: a role set here would leak into every later fixture, so it is always reset
  let r: string[][];
  try { r = sql(`SET ROLE poly_worker; SELECT verdict, entries FROM app.verify_chain('${e}')`, db).rows as string[][]; } finally { sql('RESET ROLE', db); }
  expect(r).toHaveLength(1);
  return { verdict: r[0]![0]!, entries: Number(r[0]![1]) };
};

describe('R9 the file\'s rows recompute the file\'s head  [red: no chained fields in the file, a head read in another snapshot, the head hand-copied]', () => {
  it('the journal rows of the file, through the reference encoder from the seed, give the header\'s journal_number and entry_hash; alg_version is 2 (POLY-223 cut-over)', async () => {
    const { file } = await exportBytes(x.w.e, freshOwner(x.w));
    const h = file.header.head!;
    expect(h, 'the fixture has posted entries').not.toBeNull();
    const got = headFromRows(file)!;
    expect({ journal_number: got.journal_number, entry_hash: got.entry_hash }).toEqual({ journal_number: h.journal_number, entry_hash: h.entry_hash });
    expect(h.alg_version).toBe(2);
    expect(got.links, 'every entry is in the file, numbered 1..n').toBe(Number(h.journal_number));
    expect(rowsOfFile(file, 'public.journal_entry').map((r) => Number(r.journal_number)).sort((a, b) => a - b)).toEqual(Array.from({ length: got.links }, (_, i) => i + 1));
  });
  it('criterion 6: the header\'s head equals the verifier\'s (verify_chain ok, entries = head number) and the stored head', async () => {
    const { file } = await exportBytes(x.w.e, freshOwner(x.w));
    const h = file.header.head!;
    expect(verifier(x.w.e)).toEqual({ verdict: 'ok', entries: Number(h.journal_number) });
    expect(h).toEqual(storedHead(db, x.w.e));
  });
  it('a file whose rows were edited does not recompute its head (the check is not vacuous)', async () => {
    const { file } = await exportBytes(x.w.e, freshOwner(x.w));
    const ix = file.tables.get('public.journal_entry')!.columns.indexOf('description');
    file.tables.get('public.journal_entry')!.rows[0]![ix] = 'edited after the fact';
    expect(headFromRows(file)!.entry_hash).not.toBe(file.header.head!.entry_hash);
  });
  it('an entity with no posted entries: head null, head_reason no_posted_entries, no journal rows, and the recompute is null too', async () => {
    // POLY-209: bare keeps this fixture's chart as before 0060
    const made = await api('POST', '/api/v1/entities', { handle: x.w.owner.handle, body: { name: 'no entries', type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
    const { file } = await exportBytes(made.body.id, x.w.owner.handle);
    expect([file.header.head, file.header.head_reason]).toEqual([null, 'no_posted_entries']);
    expect(headFromRows(file)).toBeNull();
    expect(file.header.counts['public.journal_entry']).toBe(0);
  });
});

describe('S12 one snapshot: postings committing while an export runs appear in neither the rows nor the head  [red: export run in READ COMMITTED]', () => {
  it('exports against a stream of concurrent postings each recompute their own header head, and the head is a head the ledger held', async () => {
    let stop = false;
    let done = false;
    // The sql helper blocks the event loop: a fixture written while an export or a posting holds the entity's locks would wait on a transaction that
    // needs this same loop to finish (a 60 s deadlock). So every raw row and every owner is made BEFORE anything runs.
    const raws = Array.from({ length: 40 }, (_v, k) => raw(x.w, { payee: `race ${k}` }));
    const owners = Array.from({ length: 20 }, () => freshOwner(x.w));
    const poster = (async () => {
      let i = 0;
      while (!stop && i < 40) {
        const r = raws[i++]!;
        await asUser(x.w.owner, (_q, tx) => postEntry(tx, { sourceRef: 'manual', entityId: x.w.e, postingDate: '2026-02-03', description: `race ${i}`,
          lines: legs(x.w, r).map((l) => ({ accountId: l.account === x.w.cash ? x.w.income : l.account, currency: 'USD', nativeAmount: l.amount, baseAmount: l.amount })) }));
      }
      done = true;
    })();
    const seen: string[] = [];
    try {
      for (let i = 0; i < 20 && (!done || i < 3); i++) {
        const { file } = await exportBytes(x.w.e, owners[i]!);
        const got = headFromRows(file)!;
        expect({ n: got.journal_number, h: got.entry_hash }, `export ${i}`).toEqual({ n: file.header.head!.journal_number, h: file.header.head!.entry_hash });
        seen.push(got.journal_number);
      }
    } finally { stop = true; await poster; }
    expect(new Set(seen).size, 'the head moved between exports: the stream was live while they ran').toBeGreaterThan(1);
  }, 240_000);
});
