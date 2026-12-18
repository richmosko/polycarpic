// POLY-253d (seams § 1, § 2; criteria 4, 7, 8): what the link stores and returns for the window. Persona 1 sends each account's type and no institution and
// declares 730 days; `fake` sends neither and declares none. The 201 and the list carry historyDays on the connection and accountType, institutionName and
// historyFrom on each account; the columns hold the type and institution, and the CHECK refuses a type outside the five. Titles end [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base, harness, type WebApi } from './helpers/connections';
import { must } from './helpers/sql';
import { PERSONAS } from '../../packages/import/src/personas/index.ts';

const H = harness();
beforeAll(async () => { await H.init(); });
afterAll(async () => { await H.close(); });
const db = () => H.db;
const rows = (sql: string) => must(sql, db()).rows;
const link = (w: WebApi, handle: string, e: string, provider: string) => w.api('POST', base(e), { handle, body: { provider } });
const KIND: Record<string, string> = { checking: 'checking', savings: 'savings', card: 'credit_card', brokerage: 'brokerage' };
type Acct = { name: string; accountType: unknown; institutionName: unknown; historyFrom: unknown };
const byName = (accts: Acct[]) => accts.map((a) => [a.name, a.accountType, a.institutionName, a.historyFrom]).sort((x, y) => String(x[0]).localeCompare(String(y[0])));

describe('the link stores and returns the provider fields', () => {
  it('persona 1: each account\'s type from the profile, no institution, nothing pending; historyDays 730 — in the table, the 201 and the list  [red if: the type is not stored or not returned, or the depth is missing]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const r = await link(w, t.manager.handle, t.e, 'fake-persona-1');
    expect(r.status, r.text).toBe(201);
    expect(r.body.connection.historyDays).toBe(730);
    const want = PERSONAS['fake-persona-1'].accounts.map((a) => [a.name, KIND[a.kind], null, null]).sort((x, y) => String(x[0]).localeCompare(String(y[0])));
    expect(byName(r.body.accounts)).toEqual(want);
    const stored = rows(`SELECT name, account_type, COALESCE(institution_name, '<null>'), COALESCE(first_import_from::text, '<null>') FROM public.provider_account WHERE connection_id = '${r.body.connection.id}' ORDER BY name`);
    expect(stored).toEqual(want.map(([n, k]) => [n, k, '<null>', '<null>']));
    const list = await w.api('GET', base(t.e), { handle: t.manager.handle });
    const conn = list.body.connections.find((c: { id: string }) => c.id === r.body.connection.id);
    expect(conn.historyDays).toBe(730);
    expect(byName(conn.accounts)).toEqual(want);
  });

  it('fake: no type, no institution, historyDays null  [red if: a type or depth is guessed for a provider that sends none]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const r = await link(w, t.manager.handle, t.e, 'fake');
    expect(r.status, r.text).toBe(201);
    expect(r.body.connection.historyDays).toBeNull();
    for (const a of r.body.accounts as Acct[]) expect([a.accountType, a.institutionName, a.historyFrom], a.name).toEqual([null, null, null]);
    expect(rows(`SELECT count(*)::text FROM public.provider_account WHERE connection_id = '${r.body.connection.id}' AND (account_type IS NOT NULL OR institution_name IS NOT NULL)`)).toEqual([['0']]);
  });

  it('the account_type column refuses a type outside the five, by its CHECK  [red if: the column takes any text]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const r = await link(w, t.manager.handle, t.e, 'fake');
    const pa = r.body.accounts[0].id as string;
    for (const ok of ['checking', 'savings', 'brokerage', 'crypto_wallet', 'credit_card']) must(`UPDATE public.provider_account SET account_type = '${ok}' WHERE id = '${pa}'`, db());
    for (const bad of ['tax_authority', 'Checking', 'card']) {
      let err: { code?: string; message?: string } | null = null;
      try { must(`UPDATE public.provider_account SET account_type = '${bad}' WHERE id = '${pa}'`, db()); } catch (e) { err = e as { code?: string; message?: string }; }
      expect(err, bad).not.toBeNull();
      expect(String(err!.message ?? err), bad).toMatch(/violates check constraint .*provider_account/);
    }
  });

  it('after a map, historyFrom in the list is the feed start until the first import ends  [red if: the window cannot tell that history is still arriving]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const r = await link(w, t.manager.handle, t.e, 'fake-persona-1');
    const pa = (r.body.accounts as { id: string; name: string }[]).find((a) => a.name === 'Everyday Checking')!.id;
    const made = await w.api('POST', `/api/v1/entities/${t.e}/custodial-accounts`, { handle: t.manager.handle, body: { name: 'Everyday Checking', institution: 'Persona 1', accountType: 'checking', numberLast4: '4417' } });
    expect(made.status, made.text).toBe(201);
    const start = '2025-06-02';
    const m = await w.api('PATCH', `/api/v1/entities/${t.e}/provider-accounts/${pa}`, { handle: t.manager.handle, body: { custodialAccountId: made.body.id, feedStart: start } });
    expect(m.status, m.text).toBe(200);
    const list = await w.api('GET', base(t.e), { handle: t.manager.handle });
    const acct = list.body.connections.flatMap((c: { accounts: { id: string; historyFrom: unknown }[] }) => c.accounts).find((a: { id: string }) => a.id === pa);
    expect(acct.historyFrom).toBe(start);
  });
});
