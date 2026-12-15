// POLY-129: the users and entities entities.spec.ts drives. Superuser fixtures, but each entity is its owner's insert as poly_app
// under the identity marker.
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
export type EntityUsers = Record<'mona' | 'jolee' | 'alexr' | 'sam' | 'kai' | 'lee' | 'remy' | 'nora' | 'solo', string>;

const PEOPLE: [key: keyof EntityUsers, name: string][] = [
  ['mona', 'Mona Owner'], ['jolee', 'Jo Lee'], ['alexr', 'Alex Rivera'], ['sam', 'Sam Mosko'], ['kai', 'Kai Mosko'],
  ['lee', 'Lee Lower'], ['remy', 'Remy Remove'], ['nora', 'Nora New'], ['solo', 'Solo Sam'],
];

export function seedEntityUsers(o: { db: string; hash: string; must: Must }): EntityUsers {
  return Object.fromEntries(PEOPLE.map(([key, name]) => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', 'ent-${key}@e2e.test', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return [key, id];
  })) as EntityUsers;
}

export type SeededEntities = { familyTrust: string; moskos: string; ledgerTrust: string; crowdTrust: string };

export function seedEntities(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: EntityUsers }): SeededEntities {
  const { db, must, users: u } = o;
  const asApp = (sql: string) => must(`BEGIN; ${o.asUserSql(u.mona, db)}\n${sql}; COMMIT;`, db, { role: 'poly_app' });
  const create = (name: string, type: string, tax: string): string => {
    // POLY-209: bare keeps this fixture's chart as before 0060 (a trust or business; others take NULL, their templates unchanged)
    asApp(`INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = '${type}'), '${name}', '${tax}', ${type === 'trust' || type === 'business' ? "'bare'" : 'NULL'})`);
    return must(`SELECT id FROM public.entity WHERE name = '${name}'`, db).rows[0]![0]!;
  };
  const seat = (entity: string, user: string, role: 'viewer' | 'manager') => must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${user}', '${role}')`, db);
  const familyTrust = create('Family Trust', 'trust', 'trust_non_grantor');
  seat(familyTrust, u.jolee, 'manager');
  seat(familyTrust, u.alexr, 'viewer');
  const moskos = create('The Moskos', 'household', 'parent_joint_filers');
  must(`BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${u.sam}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${u.sam}'; COMMIT;`, db);
  seat(moskos, u.sam, 'viewer');
  seat(moskos, u.kai, 'viewer');
  // POLY-174 (SC C2.1): poly_app can no longer raise (raise_needs_offer). The second owner is a superuser statement here: this seed is
  // about the two-owner screen; the offer that makes a second owner is pinned in tests/db and offers.spec.ts.
  must(`UPDATE public.membership SET role = 'owner' WHERE entity_id = '${moskos}' AND user_id = '${u.sam}'`, db);
  // its own entity, so the lowering and the removal change nothing another case reads
  const ledgerTrust = create('Ledger Trust', 'trust', 'trust_grantor');
  seat(ledgerTrust, u.lee, 'manager');
  seat(ledgerTrust, u.remy, 'viewer');
  // POLY-133: four members (owner, a manager, two viewers), so the owner's selector draws 3 circles and a "+1" chip and a viewer's draws one.
  const crowdTrust = create('Zulu Crowd', 'trust', 'trust_non_grantor');
  seat(crowdTrust, u.jolee, 'manager');
  seat(crowdTrust, u.alexr, 'viewer');
  seat(crowdTrust, u.kai, 'viewer');
  return { familyTrust, moskos, ledgerTrust, crowdTrust };
}
