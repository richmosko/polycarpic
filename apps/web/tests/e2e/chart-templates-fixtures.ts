// POLY-209d: the people and books chart-templates.spec.ts drives (test-seam.md "Fixture identities"). Its own owner (Tess Template) and viewer
// (Vic Viewer), used by no other spec; letters-only entity names. Users are superuser inserts; the entities are their owner's inserts as poly_app
// under the identity marker, so the entity trigger seeds each type's template (0060); added accounts go through @poly/ledger in the owner's
// session. Tpl Big Holding's 501 assets are a superuser plant (the cap); Tpl Broken Co's 1605 is made non-contra by editAccount, which the copy
// cannot re-create (Addendum 1 §3, `bad_number`).
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
export type TplUsers = Record<'owner' | 'viewer', string>;
const PEOPLE: [key: keyof TplUsers, name: string][] = [['owner', 'Tess Template'], ['viewer', 'Vic Viewer']];

export function seedTplUsers(o: { db: string; hash: string; must: Must }): TplUsers {
  return Object.fromEntries(PEOPLE.map(([key, name]) => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', 'tpl-${key}@e2e.test', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return [key, id];
  })) as TplUsers;
}

export type SeededTpl = {
  db: string;
  /** A Trust with the Trust template plus one category and one asset added, and a custodial account: the copy takes 50 categories and 7 other accounts. Vic is its viewer. */
  source: string;
  /** A Holding with nothing to copy (bare). */
  empty: string;
  /** Vic's Business, where Tess is a viewer: never in Tess's copy list. */
  viewed: string;
  /** A Trust of Tess's the spec purges between choosing it and Create. */
  gone: string;
  /** A Holding with 501 copyable accounts (superuser plant). */
  big: string;
  /** A Business (Corporation template) whose 1605 Accumulated depreciation was made non-contra: copy_row bad_number. */
  broken: string;
  /** A Trust whose 5205 and 5210 names were swapped: copy_row duplicate. */
  swapped: string;
  /** A Trust whose 5205 name holds a zero-width space (superuser rename; the product refuses it): copy_row bad_name. */
  hidden: string;
};
export const TPL_NAMES = {
  source: 'Tpl Source Trust', empty: 'Tpl Empty Holding', viewed: 'Tpl Viewed Co', gone: 'Tpl Gone Trust', big: 'Tpl Big Holding', broken: 'Tpl Broken Co', swapped: 'Tpl Swapped Trust', hidden: 'Tpl Hidden Trust',
} as const;

type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');

export async function seedTpl(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: TplUsers; tenant: Tenant; L: Ledger }): Promise<SeededTpl> {
  const { db, must, users: u, tenant, L } = o;
  const create = (owner: string, name: string, type: string, tax: string): string => {
    must(`BEGIN; ${o.asUserSql(owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification) VALUES ((SELECT id FROM public.entity_type WHERE system_key = '${type}'), '${name}', '${tax}'); COMMIT;`, db, { role: 'poly_app' });
    return must(`SELECT id FROM public.entity WHERE name = '${name}'`, db).rows[0]![0]!;
  };
  const idOf = (e: string, where: string) => must(`SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND ${where}`, db).rows[0]![0]!;
  const seat = (entity: string, user: string, role: 'viewer' | 'manager') => must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${user}', '${role}')`, db);

  const source = create(u.owner, TPL_NAMES.source, 'trust', 'trust_non_grantor');
  await tenant(u.owner, (tx) => L.createAccount(tx, source, { parentId: idOf(source, `number = '5200'`), name: 'Investment committee stipend', taxTag: 'fiduciary_fee' }));
  await tenant(u.owner, (tx) => L.createAccount(tx, source, { parentId: idOf(source, `system_key = 'assets'`), name: 'Sailboat' }));
  await tenant(u.owner, (tx) => L.createCustodialAccount(tx, { entityId: source, name: 'Trust checking', institution: 'Bank Q', accountType: 'checking' }));
  seat(source, u.viewer, 'viewer');

  const empty = create(u.owner, TPL_NAMES.empty, 'holding', 'parent_pass_through');
  const viewed = create(u.viewer, TPL_NAMES.viewed, 'business', 'business_c_corp');
  seat(viewed, u.owner, 'viewer');
  const gone = create(u.owner, TPL_NAMES.gone, 'trust', 'trust_grantor');

  const big = create(u.owner, TPL_NAMES.big, 'holding', 'parent_pass_through');
  must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
    SELECT '${big}', '1000-' || lpad(i::text, 3, '0'), 'Big asset ' || translate(lpad(i::text, 3, '0'), '0123456789', 'abcdefghij'), 'asset', 'debit', 'USD', '${idOf(big, `system_key = 'assets'`)}'
    FROM generate_series(1, 501) i`, db);

  const broken = create(u.owner, TPL_NAMES.broken, 'business', 'business_c_corp');
  await tenant(u.owner, (tx) => L.editAccount(tx, broken, idOf(broken, `number = '1605'`), { name: 'Accumulated depreciation', contra: false }));

  const swapped = create(u.owner, TPL_NAMES.swapped, 'trust', 'trust_grantor');
  for (const [num, name] of [['5205', 'Swap holder'], ['5210', 'Trustee fees'], ['5205', 'Co-trustee and special trustee fees']] as const) {
    await tenant(u.owner, (tx) => L.renameAccount(tx, swapped, idOf(swapped, `number = '${num}'`), name));
  }
  const hidden = create(u.owner, TPL_NAMES.hidden, 'trust', 'trust_grantor');
  // a pre-0050 row: 0050's name CHECK is NOT VALID, so it is dropped, the row written, and the CHECK re-added NOT VALID in one transaction
  must(`BEGIN; ALTER TABLE public.ledger_account DROP CONSTRAINT ledger_account_name_text_check; UPDATE public.ledger_account SET name = 'Trustee' || chr(8206) || 'fees' WHERE entity_id = '${hidden}' AND number = '5205'; ALTER TABLE public.ledger_account ADD CONSTRAINT ledger_account_name_text_check CHECK (name !~ '[\\x01-\\x1f\\x7f-\\x9f\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]') NOT VALID; COMMIT;`, db);

  return { db, source, empty, viewed, gone, big, broken, swapped, hidden };
}
