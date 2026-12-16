// POLY-110 (export.spec.ts and the screenshot walk): its own owner, manager and viewer, enrolled and signed in by serve.ts, and two entities nobody else lists:
// Harbor Co (Business, shared with a second owner, a manager and a viewer, with three posted entries so the ledger fingerprint exists) and Harbor Empty (Trust,
// nothing posted or imported). Entries go through @poly/ledger in the owner's session, as the app writes them; no journal SQL is written here (the U5 lint rule).
import { HAND_GUARDS_OFF, HAND_GUARDS_ON } from '../../../../tests/db/helpers/hand-guards.ts';
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
export type ExportUsers = Record<'owner' | 'coowner' | 'manager' | 'viewer', string>;
const PEOPLE: [key: keyof ExportUsers, name: string][] = [['owner', 'Xena Owner'], ['coowner', 'Xan Coowner'], ['manager', 'Xavi Manager'], ['viewer', 'Xia Viewer']];

export function seedExportUsers(o: { db: string; hash: string; must: Must }): ExportUsers {
  return Object.fromEntries(PEOPLE.map(([key, name]) => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', 'exp-${key}@e2e.test', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return [key, id];
  })) as ExportUsers;
}

export type SeededExport = { co: string; empty: string };
type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');

export async function seedExport(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: ExportUsers; tenant: Tenant; L: Ledger }): Promise<SeededExport> {
  const { db, must, users: u, tenant, L } = o;
  const asOwner = (sql: string) => must(`BEGIN; ${o.asUserSql(u.owner, db)}\n${sql}\nCOMMIT;`, db, { role: 'poly_app' });
  const idOf = (name: string) => must(`SELECT id FROM public.entity WHERE name = '${name}'`, db).rows[0]![0]!;
  // POLY-209: bare keeps this fixture's chart as before 0060
  asOwner(`INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Harbor Co', 'business_pass_through', 'bare');`);
  // POLY-209: bare keeps this fixture's chart as before 0060
  asOwner(`INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), 'Harbor Empty', 'trust_grantor', 'bare');`);
  const [co, empty] = ['Harbor Co', 'Harbor Empty'].map(idOf) as [string, string];
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${co}', '${u.coowner}', 'owner'), ('${co}', '${u.manager}', 'manager'), ('${co}', '${u.viewer}', 'viewer')`, db);
  const checking = await tenant(u.owner, async (tx) => (await L.createCustodialAccount(tx, { entityId: co, name: 'Harbor Checking', institution: 'Bank Y', accountType: 'checking', numberLast4: '4242' })).id);
  const cash = must(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${checking}' AND nature_class = 'cash'`, db).rows[0]![0]!;
  const obe = must(`SELECT id FROM public.ledger_account WHERE entity_id = '${co}' AND system_key = 'opening_balance_equity'`, db).rows[0]![0]!;
  // POLY-216: three entries on one locked account, which a hand opening admits once; the hand-entry guards are off while this one-shot seed runs, then armed again.
  must(HAND_GUARDS_OFF, db);
  try {
    for (const [date, amount] of [['2026-01-15', '2500.00'], ['2026-02-15', '310.40'], ['2026-03-15', '75.25']] as const)
      await tenant(u.owner, (tx) =>
        L.postEntry(tx, {
          sourceRef: 'opening', // POLY-216 SC1/SC8: every entry carries a marker
          entityId: co,
          postingDate: date,
          description: 'export fixture entry',
          lines: [
            { accountId: cash, currency: 'USD', nativeAmount: amount, baseAmount: amount },
            { accountId: obe, currency: 'USD', nativeAmount: `-${amount}`, baseAmount: `-${amount}` },
          ],
        }),
      );
  } finally {
    must(HAND_GUARDS_ON, db);
  }
  return { co, empty };
}
