// POLY-174: the people and the entity offers.spec.ts drives. Superuser fixtures, but the entity is its owner's insert as poly_app under
// the identity marker. Seats are superuser statements: a member's starting role is not what the spec tests.
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
export type OfferUsers = Record<'owner' | 'member' | 'keep', string>;

const PEOPLE: [key: keyof OfferUsers, name: string][] = [['owner', 'Olga Owner'], ['member', 'Max Member'], ['keep', 'Kim Keep']];

export function seedOfferUsers(o: { db: string; hash: string; must: Must }): OfferUsers {
  return Object.fromEntries(PEOPLE.map(([key, name]) => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', 'off-${key}@e2e.test', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return [key, id];
  })) as OfferUsers;
}

export type SeededOffers = { entity: string; users: OfferUsers };

export function seedOfferEntity(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: OfferUsers }): SeededOffers {
  const { db, must, users: u } = o;
  must(`BEGIN; ${o.asUserSql(u.owner, db)}
    -- POLY-209: bare keeps this fixture's chart as before 0060
    INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), 'Offer Trust', 'trust_grantor', 'bare'); COMMIT;`, db, { role: 'poly_app' });
  const entity = must(`SELECT id FROM public.entity WHERE name = 'Offer Trust'`, db).rows[0]![0]!;
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${u.member}', 'viewer'), ('${entity}', '${u.keep}', 'manager')`, db);
  return { entity, users: u };
}
