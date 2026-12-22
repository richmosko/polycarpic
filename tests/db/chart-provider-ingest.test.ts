// POLY-65f row 7b: ingest stores the bank's category (ruling §7, §10.6; S14-S16). The real withSystem and the real `ingest` on a real database,
// with a stand-in adapter whose rows the test controls (the one thing replaced). Each case names its mutant.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Opener } from '@poly/secrets';
import { dbEnv } from './helpers/api';
import { seedGrant } from './helpers/job';
import { ID, importFixture, must, seedAccount, seedConnection, type ImportFx } from './helpers/import';
import { startTestParser, type TestParser } from './helpers/parser';
import { gateFile, socketRefusal } from './helpers/sandbox-gate';
const gate = gateFile(await socketRefusal()); // POLY-224 E1: a Unix socket bind refused by the shell sandbox skips locally only

type Txn = { providerAccountRef: string; postedDate: string; amount: string; currency: string; payee: string; memo: string; providerTxnId: string | null; payload: unknown; providerCategory?: string };
const S = vi.hoisted(() => ({ txns: [] as unknown[] }));
// POLY-196: the stand-in hands its rows to the parser as fake-rows/1 bytes; the parser (a stand-in on a socket, helpers/parser) returns them.
vi.mock('../../packages/import/src/adapters.ts', async () => {
  const { encodeFakeRows } = await import('../../packages/parse/src/parse.ts');
  return {
  fakeAdapter: () => ({ id: 'fake', capabilities: ['transactions'], connect: async () => null, listAccounts: async () => [], fetchBalances: async () => [], revoke: async () => {}, fetchTransactionInput: async () => ({ format: 'fake-rows/1', bytes: encodeFakeRows(S.txns) }) }),
  personaAdapterFor: () => null,
  providerHistoryDays: () => null,
  };
});

let f: ImportFx;
let db: string;
let st: any; let dbm: any; let ingest: any;
let P: TestParser;
const M = ID.manager;
const RANGE = { from: '2026-01-01', to: '2026-01-31' };
const NEVER_OPEN = { use: async () => { throw new Error('the stand-in opens nothing'); } } as unknown as Opener;
let n = 0;
const txn = (o: Partial<Txn> = {}): Txn => ({ providerAccountRef: 'ref-1', postedDate: '2026-01-10', amount: '-10.00', currency: 'USD', payee: `Payee ${++n}`, memo: '', providerTxnId: `t-${n}`, payload: { source: 'qa' }, ...o });
function target() {
  const connectionId = seedConnection(db, f.S.entity, M);
  seedAccount(db, f.S.entity, connectionId, 'ref-1', 'Acct');
  return { t: { entityId: f.S.entity, connectionId }, grant: seedGrant(db, f.S.entity, connectionId) };
}
const run = (t: { entityId: string; connectionId: string }, grant: Buffer, txns: Txn[]) => {
  S.txns = txns;
  return dbm.withSystem('import_poll', t, new Uint8Array(grant), (tx: any) => ingest(tx, NEVER_OPEN, P.transport, t, RANGE));
};
const cats = (connectionId: string): (string | null)[] => must(`SELECT coalesce(provider_category, '<NULL>') FROM public.raw_transaction WHERE connection_id = '${connectionId}' ORDER BY provider_txn_id, dedup_hash`, db).rows.map((r) => (r[0] === '<NULL>' ? null : r[0]!));

beforeAll(async () => { if (gate.skip) return;
  f = await importFixture();
  db = f.db;
  vi.resetModules();
  st = await import('../../packages/db/src/startup.ts');
  await st.close();
  st.configure({ app: dbEnv('poly_app', db), auth: dbEnv('poly_auth', db), worker: dbEnv('poly_worker', db), operator: dbEnv('poly_operator', db) });
  dbm = await import('../../packages/db/src/index.ts');
  ({ ingest } = await import('../../packages/import/src/ingest.ts'));
  P = await startTestParser();
});
afterAll(async () => { if (gate.skip) return; await P?.close(); await st?.close?.(); await f?.close(); });

describe.skipIf(gate.skip)('what ingest stores', () => {
  // Mutants: the field not read from RawTxn; stored raw (untrimmed, control characters kept); empty stored as '' instead of NULL; over 100 kept.
  it('stores the cleaned, trimmed category; empty or absent is NULL; 100 characters at most', async () => {
    const a = target();
    const long = 'L'.repeat(150);
    await run(a.t, a.grant, [
      txn({ providerTxnId: 'a', providerCategory: '  FOOD_AND_DRINK_GROCERIES  ' }),
      txn({ providerTxnId: 'b', providerCategory: '' }),
      txn({ providerTxnId: 'c' }),
      txn({ providerTxnId: 'd', providerCategory: '\u202e\u0007' }),
      txn({ providerTxnId: 'e', providerCategory: 'A\u0007B\u202eC' }),
      txn({ providerTxnId: 'f', providerCategory: long }),
    ]);
    expect(cats(a.t.connectionId)).toEqual(['FOOD_AND_DRINK_GROCERIES', null, null, null, 'ABC', 'L'.repeat(100)]);
  });
  // S14: every character the cleaner removes is accepted by ingest and the row is stored (one bad string must not abort the whole import).
  it('S14: a category holding each control or bidi character of the cleaner still imports, cleaned', async () => {
    const a = target();
    const cps = [...Array(32).keys()].filter((c) => c > 0).concat([0x7f, 0x80, 0x9f, 0x61c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]);
    const r = await run(a.t, a.grant, cps.map((c, i) => txn({ providerTxnId: `cp${String(i).padStart(3, '0')}`, providerCategory: `a${String.fromCodePoint(c)}b` })));
    expect(r.inserted).toBe(cps.length);
    expect(new Set(cats(a.t.connectionId))).toEqual(new Set(['ab']));
  });
});

describe.skipIf(gate.skip)('outside the identity (S15)', () => {
  // Mutant: the category in the hash or the ordinal key: a changed category makes a "new" row, or splits identical rows differently.
  it('a re-import with a changed category is a duplicate and leaves the stored row as it was', async () => {
    const a = target();
    const row = txn({ providerTxnId: 'same', providerCategory: 'TRAVEL_FLIGHTS' });
    expect((await run(a.t, a.grant, [row])).inserted).toBe(1);
    const second = await run(a.t, a.grant, [{ ...row, providerCategory: 'GENERAL_MERCHANDISE' }]);
    expect([second.inserted, second.duplicate]).toEqual([0, 1]);
    expect(cats(a.t.connectionId)).toEqual(['TRAVEL_FLIGHTS']);
  });
  it('without a provider txn id: identical rows differing only in category are still told apart by order (ordinal), and a re-import duplicates both', async () => {
    const a = target();
    const base = { providerTxnId: null, payee: 'Same Payee', postedDate: '2026-01-11', amount: '-5.00' };
    const first = await run(a.t, a.grant, [txn({ ...base, providerCategory: 'ONE' }), txn({ ...base, providerCategory: 'TWO' })]);
    expect(first.inserted).toBe(2);
    const again = await run(a.t, a.grant, [txn({ ...base, providerCategory: 'TWO' }), txn({ ...base, providerCategory: 'ONE' })]);
    expect([again.inserted, again.duplicate]).toEqual([0, 2]);
    expect(cats(a.t.connectionId).sort()).toEqual(['ONE', 'TWO']);
  });
});

describe.skipIf(gate.skip)('the payload stays unread (S16)', () => {
  // Mutant: the column filled from payload.category when the adapter gave no providerCategory.
  it('a category present only in the payload is not stored', async () => {
    const a = target();
    await run(a.t, a.grant, [txn({ providerTxnId: 'p', payload: { category: 'CANARY_FROM_PAYLOAD' } })]);
    expect(cats(a.t.connectionId)).toEqual([null]);
    expect(must(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${a.t.connectionId}' AND provider_category LIKE '%CANARY%'`, db).rows[0]![0]).toBe('0');
  });
});
