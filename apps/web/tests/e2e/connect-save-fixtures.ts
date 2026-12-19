// POLY-253d (connect-save.spec.ts): one entity per test that presses Save, held by the connections owner (owner) and viewer (viewer) of
// connections-fixtures.ts, so no saved feed or created account reaches another test. Entities are the owner's inserts as poly_app; custodial accounts and the one
// entry by hand go through @poly/ledger in the owner's session, as the app writes them. Persona 1 shares Everyday Checking ··4417, High-Yield Savings ··8820,
// Rewards Visa ··3096 and Brokerage Cash ··7712; `fake` shares Fake Checking ··0001, Fake Savings ··0002 and Fake Card ··0003.
import { createHash, randomBytes } from 'node:crypto';
import type { ConnUsers } from './connections-fixtures.ts';
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');

/** Entity names: letters only, so a page search or a digit-matching locator never meets another spec's rows. */
export const SAVE_ENTITIES = {
  attach: 'Save Attach Co',
  hand: 'Save Hand Co',
  create: 'Save Create Co',
  partial: 'Save Partial Co',
  nodepth: 'Save Nodepth Co',
  change: 'Save Change Co',
  untrack: 'Save Untrack Co',
  many: 'Save Many Co',
  limit: 'Save Limit Co',
  linked: 'Save Linked Co', // POLY-221 C1: already_linked; no custodial account, so every card starts on Create
} as const;
export type SaveKey = keyof typeof SAVE_ENTITIES;
/** One manager per Save test: the map route allows 10 PATCHes a minute per user, so tests that share a user would refuse each other's saves. Signed in by serve.ts. */
export const saveEmail = (key: SaveKey) => `save-${key}@e2e.test`;
export function seedSaveUsers(o: { db: string; hash: string; must: Must }): Record<SaveKey, string> {
  return Object.fromEntries((Object.keys(SAVE_ENTITIES) as SaveKey[]).map((key) => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('Save ${key}', '${saveEmail(key)}', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return [key, id];
  })) as Record<SaveKey, string>;
}

export type SeededSave = Record<SaveKey, string> & {
  /** The day of the entry by hand on Hand Checking (Save Hand Co), yyyy-mm-dd. */
  handDate: string;
  /** Save Change Co's persona 1 connection: one provider account, tracked and not mapped. */
  changeConnection: string;
  /** Save Many Co's persona 1 connection: twelve provider accounts, typed checking, tracked and not mapped. */
  manyConnection: string;
};

/** Save Many Co's account letters: twelve, one over the old limit of ten plus one. */
export const MANY = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M'] as const;

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

export async function seedSave(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: ConnUsers; managers: Record<SaveKey, string>; tenant: Tenant; L: Ledger }): Promise<SeededSave> {
  const { db, must, users: u, tenant, L } = o;
  const ids = {} as Record<SaveKey, string>;
  for (const [key, name] of Object.entries(SAVE_ENTITIES) as [SaveKey, string][]) {
    must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), '${name}', 'business_pass_through', 'bare');\nCOMMIT;`, db, { role: 'poly_app' });
    ids[key] = must(`SELECT id FROM public.entity WHERE name = '${name}'`, db).rows[0]![0]!;
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${ids[key]}', '${u.viewer}', 'viewer'), ('${ids[key]}', '${o.managers[key]}', 'manager')`, db);
  }
  const make = (entityId: string, name: string, accountType: (typeof L.ACCOUNT_TYPES)[number], numberLast4: string) =>
    tenant(u.owner, async (tx) => (await L.createCustodialAccount(tx, { entityId, name, institution: 'Save Bank', accountType, numberLast4 })).id);

  // attach: one empty account with Everyday Checking's last four, and one with no match (Rewards Visa then starts on Create).
  await make(ids.attach, 'Save Checking', 'checking', '4417');
  // hand: the same last four, with an opening entry by hand twenty days ago: its feed starts the day after, the checkbox unchecked and disabled.
  const hand = await make(ids.hand, 'Hand Checking', 'checking', '4417');
  const handDate = isoDay(Date.now() - 20 * 86_400_000);
  const cash = must(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${hand}' AND nature_class = 'cash'`, db).rows[0]![0]!;
  const obe = must(`SELECT id FROM public.ledger_account WHERE entity_id = '${ids.hand}' AND system_key = 'opening_balance_equity'`, db).rows[0]![0]!;
  await tenant(u.owner, (tx) =>
    L.postEntry(tx, {
      sourceRef: 'opening',
      entityId: ids.hand,
      postingDate: handDate,
      description: 'opening balance',
      lines: [
        { accountId: cash, currency: 'USD', nativeAmount: '250.00', baseAmount: '250.00' },
        { accountId: obe, currency: 'USD', nativeAmount: '-250.00', baseAmount: '-250.00' },
      ],
    }),
  );
  // create: no custodial account at all. partial: one empty account matching Everyday Checking.
  await make(ids.partial, 'Partial Checking', 'checking', '4417');
  // untrack: one account matching Everyday Checking; the test fails one Not tracked save.
  await make(ids.untrack, 'Untrack Checking', 'checking', '4417');
  // nodepth: Fake Checking's last four; `fake` declares no history depth.
  await make(ids.nodepth, 'Nodepth Checking', 'checking', '0001');
  // change: a persona 1 connection already linked, its one account tracked with no custodial account; the entity has none.
  const c = must(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${ids.change}', 'fake-persona-1', 'aggregator', '${u.owner}') RETURNING id`, db).rows[0]![0]!;
  const hash = createHash('sha256').update(randomBytes(32)).digest('hex');
  must(`INSERT INTO app.job_grant (connection_id, entity_id, jobs, grant_hash, enc, ciphertext, key_id, alg_version) VALUES ('${c}', '${ids.change}', '{import_poll}', decode('${hash}', 'hex'), '\\x01'::bytea, '\\x02'::bytea, 'k1', 1)`, db);
  must(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, number_mask, tracked) VALUES ('${ids.change}', '${c}', 'p1-sav', 'High-Yield Savings', '8820', true)`, db);
  // many: twelve accounts on one connection, so one Save sends twelve creates and twelve maps (the map limit is 60 a minute: POLY-253, Principal @ 71fb7d0a9).
  const m = must(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${ids.many}', 'fake-persona-1', 'aggregator', '${u.owner}') RETURNING id`, db).rows[0]![0]!;
  const mhash = createHash('sha256').update(randomBytes(32)).digest('hex');
  must(`INSERT INTO app.job_grant (connection_id, entity_id, jobs, grant_hash, enc, ciphertext, key_id, alg_version) VALUES ('${m}', '${ids.many}', '{import_poll}', decode('${mhash}', 'hex'), '\\x01'::bytea, '\\x02'::bytea, 'k1', 1)`, db);
  for (const letter of MANY) must(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, account_type, tracked) VALUES ('${ids.many}', '${m}', 'many-${letter}', 'Many Account ${letter}', 'checking', true)`, db);
  return { ...ids, handDate, changeConnection: c, manyConnection: m };
}
