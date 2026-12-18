// POLY-194f (connections.spec.ts, keepalive.spec.ts N34): its own owner and viewer, enrolled and signed in by serve.ts, and one entity nobody else lists, Conn Co,
// with persona 1 linked (the owner's link, Unlink offered) and persona 1 stuck unlinking (the worker never runs in the e2e app, so it stays so). Superuser seeding.
import { createHash, randomBytes } from 'node:crypto';
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
// `idle` is keepalive.spec.ts N34's own viewer: that test ages its user's session by 25 hours, so it must share no user with a test in another worker.
export type ConnUsers = Record<'owner' | 'viewer' | 'idle', string>;
const PEOPLE: [key: keyof ConnUsers, name: string][] = [['owner', 'Con Owner'], ['viewer', 'Cy Viewer'], ['idle', 'Ida Idle']];

export function seedConnUsers(o: { db: string; hash: string; must: Must }): ConnUsers {
  return Object.fromEntries(PEOPLE.map(([key, name]) => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', 'conn-${key}@e2e.test', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return [key, id];
  })) as ConnUsers;
}

export type SeededConn = { entity: string; linked: string; stuck: string; create: { entity: string; linked: string }; bare: string };

export function seedConn(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: ConnUsers }): SeededConn {
  const { db, must, users: u } = o;
  const mk = (name: string) => {
    // POLY-209: bare keeps this fixture's chart as before 0060
    must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), '${name}', 'business_pass_through', 'bare');\nCOMMIT;`, db, { role: 'poly_app' });
    const id = must(`SELECT id FROM public.entity WHERE name = '${name}'`, db).rows[0]![0]!;
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${id}', '${u.viewer}', 'viewer'), ('${id}', '${u.idle}', 'viewer')`, db);
    return id;
  };
  const entity = mk('Conn Co');
  const createEntity = mk('Create Co'); // POLY-192: custodial-create.spec.ts makes accounts here, so Conn Co keeps "no custodial account" for the map-step specs
  const bare = mk('Bare Co'); // POLY-192: never gets a custodial account
  const make = (ref: string, ent = entity) => {
    const c = must(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${ent}', 'fake-persona-1', 'aggregator', '${u.owner}') RETURNING id`, db).rows[0]![0]!;
    const hash = createHash('sha256').update(randomBytes(32)).digest('hex');
    must(`INSERT INTO app.job_grant (connection_id, entity_id, jobs, grant_hash, enc, ciphertext, key_id, alg_version) VALUES ('${c}', '${ent}', '{import_poll}', decode('${hash}', 'hex'), '\\x01'::bytea, '\\x02'::bytea, 'k1', 1)`, db);
    must(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, tracked) VALUES ('${ent}', '${c}', '${ref}', 'Account ${ref}', true)`, db);
    return c;
  };
  const createLinked = make('create-a', createEntity);
  const linked = make('conn-a');
  const stuck = make('conn-b');
  must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${stuck}'`, db);
  must(`INSERT INTO app.connection_request (entity_id, connection_id, kind, requested_by_user_id) VALUES ('${entity}', '${stuck}', 'revoke', '${u.owner}')`, db);
  return { entity, linked, stuck, create: { entity: createEntity, linked: createLinked }, bare };
}
