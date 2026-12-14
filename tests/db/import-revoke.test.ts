// POLY-216f, SC3 and ruling §2, §10.8: migration 0054 revokes poly_app's INSERT on import_batch, raw_transaction (whole row and the
// provider_category column), raw_transaction_payload, and drops the three poly_app insert policies. After it, an `import` entry is bound to
// bank rows only the worker (poly_worker, under a job grant) wrote: R-46's second path closes. Red before 0054: each insert below succeeds.
// Each refusal asserts SQLSTATE 42501 and the exact text `permission denied for table <t>` (the privilege check runs before RLS and before
// any constraint, so the same text answers a manager, an owner and a viewer). Positive cases: poly_app still reads the three tables and still
// writes provider_connection / provider_account (the link and map routes); the worker still ingests (import-policies.test.ts, unchanged, holds
// the worker's own inserts: RLS per connection, the de-dup ON CONFLICT path, the payload).
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { asUser, one, rowsOf, world, type Q, type User, type World } from './helpers/posting';

let db: string;
let w: World;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
});
afterAll(() => disconnect());

const SENTINEL = 'qa-rollback';
/** The failure of one statement as `u` (poly_app, a real session), or null when it was admitted. The transaction always rolls back. */
async function tryAs(u: User, text: string, values: unknown[] = []): Promise<{ code: string; message: string } | null> {
  try {
    await asUser(u, async (q: Q) => { await q(text, values); throw new Error(SENTINEL); });
  } catch (e: any) {
    const x = e?.code ? e : (e?.cause ?? e);
    if (String(x.message) === SENTINEL || String(e?.message) === SENTINEL) return null;
    return { code: String(x.code ?? ''), message: String(x.message ?? e) };
  }
  return null;
}
const denied = (t: string) => ({ code: '42501', message: `permission denied for table ${t}` });

const batch = () => [`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to) VALUES ($1, $2, 'running', DATE '2026-04-01', DATE '2026-04-30')`, [w.e, w.connection]] as const;
const rawRow = () => [`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, dedup_hash)
  VALUES ($1, $2, $3, $4, DATE '2026-04-02', -1, 'USD', 'p', '', decode(repeat('5c', 32), 'hex'))`, [w.e, w.connection, w.batch, w.providerAccount]] as const;
let hashN = 0x10;
const payload = () => {
  const h = (++hashN).toString(16);
  const id = one(db, `INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, dedup_hash)
    VALUES ('${w.e}', '${w.connection}', '${w.batch}', '${w.providerAccount}', DATE '2026-04-03', -1, 'USD', 'q', '', decode(repeat('${h}', 32), 'hex')) RETURNING id`);
  return [`INSERT INTO public.raw_transaction_payload (raw_transaction_id, entity_id, payload) VALUES ($1, $2, '{"k":1}'::jsonb)`, [id, w.e]] as const;
};

describe('SC3: poly_app inserts nothing into the bank tables, whoever the member is', () => {
  const users = (): [string, User][] => [['manager', w.manager], ['owner', w.owner], ['viewer', w.viewer]];
  for (const who of ['manager', 'owner', 'viewer'] as const) {
    const u = () => users().find(([n]) => n === who)![1];
    it(`${who}: INSERT into import_batch is 42501 permission denied`, async () => {
      expect(await tryAs(u(), ...batch())).toEqual(denied('import_batch'));
    });
    it(`${who}: INSERT into raw_transaction is 42501 permission denied`, async () => {
      expect(await tryAs(u(), ...rawRow())).toEqual(denied('raw_transaction'));
    });
    it(`${who}: INSERT into raw_transaction_payload is 42501 permission denied`, async () => {
      expect(await tryAs(u(), ...payload())).toEqual(denied('raw_transaction_payload'));
    });
  }
  it('the provider_category column alone (0050:140) is refused too, not only the whole row', async () => {
    expect(await tryAs(w.manager, `INSERT INTO public.raw_transaction (provider_category) VALUES ('x')`)).toEqual(denied('raw_transaction'));
  });
});

describe('what poly_app keeps (positive cases: the revoke is not a blanket)', () => {
  it('reads all three bank tables of its entity', async () => {
    for (const t of ['import_batch', 'raw_transaction', 'raw_transaction_payload']) {
      const n = await asUser(w.manager, async (q: Q) => Number((await q(`SELECT count(*)::int AS n FROM public.${t}`))[0].n));
      expect(n, t).toBeGreaterThanOrEqual(0);
    }
  });
  it('still sets tracked on a provider_account; the mapping column is no longer poly_app\'s to update (POLY-220 §3.5: app.map_provider_account is the one writer)', async () => {
    expect(await tryAs(w.manager, `UPDATE public.provider_account SET tracked = true WHERE id = $1`, [w.providerAccount])).toBeNull();
    expect(await tryAs(w.manager, `UPDATE public.provider_account SET custodial_account_id = $1 WHERE id = $2`, [w.custodial, w.providerAccount])).toMatchObject({ code: '42501', message: expect.stringMatching(/permission denied for table provider_account/) });
  });
});

describe('the policies and grants, as the catalog holds them', () => {
  it('no poly_app INSERT policy remains on the three tables', () => {
    expect(rowsOf(db, `SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('import_batch','raw_transaction','raw_transaction_payload') AND cmd = 'INSERT' AND 'poly_app' = ANY (roles) ORDER BY 1, 2`)).toEqual([]);
  });
  it('the worker keeps its own insert policies (the ingest path still works)', () => {
    const n = Number(one(db, `SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('import_batch','raw_transaction','raw_transaction_payload') AND cmd = 'INSERT' AND 'poly_worker' = ANY (roles)`));
    expect(n, 'poly_worker insert policies on the three tables').toBe(3);
  });
  it('poly_app holds no INSERT privilege on any column of the three tables', () => {
    expect(rowsOf(db, `SELECT table_name, column_name FROM information_schema.column_privileges WHERE grantee = 'poly_app' AND privilege_type = 'INSERT' AND table_schema = 'public' AND table_name IN ('import_batch','raw_transaction','raw_transaction_payload') ORDER BY 1, 2`)).toEqual([]);
  });
  it('poly_worker still holds INSERT on the three tables (grants unchanged)', () => {
    const got = rowsOf(db, `SELECT DISTINCT table_name FROM information_schema.column_privileges WHERE grantee = 'poly_worker' AND privilege_type = 'INSERT' AND table_schema = 'public' AND table_name IN ('import_batch','raw_transaction','raw_transaction_payload') ORDER BY 1`).map((r) => r[0]);
    expect(got).toEqual(['import_batch', 'raw_transaction', 'raw_transaction_payload']);
  });
});

describe('the permission matrix says what the grants now say (ruling §7: packages/tenancy/permission-matrix.json)', () => {
  it('row upload-csv-ofx: viewer, manager and owner are all deny (no web role writes bank rows; the worker does)', () => {
    const m = JSON.parse(readFileSync(new URL('../../packages/tenancy/permission-matrix.json', import.meta.url), 'utf8'));
    const rows: any[] = Array.isArray(m) ? m : (m.actions ?? m.rows ?? []);
    const row = rows.find((r) => r.id === 'upload-csv-ofx');
    expect(row, 'the row exists').toBeDefined();
    expect(row.cells).toEqual({ viewer: 'deny', manager: 'deny', owner: 'deny' });
  });
});
