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

/** POLY-204: Sync Co holds one connection per Sync now state, seeded (no worker runs in e2e); Sched Co is Settings › Imports' own entity. */
export type SyncSeed = { entity: string; press: string; pending: string; done: string; spent: string; stuckOld: string; stuckFresh: string; sched: string; off: { entity: string; ok: string; sick: string } };
/** POLY-196f: Fail Co, one linked connection whose last batch failed with a row code (row_field, 3 rows). */
export type FailSeed = { entity: string; failed: string };
/** POLY-221: Good Co. lastGood: a finished batch 5 h ago, then a failed one 1 h ago (C2). neverGood: one failed batch, nothing finished (C2).
 *  untracked: linked, its one account not tracked (C3). */
export type Feeds221Seed = { entity: string; entityName: string; lastGood: string; neverGood: string; untracked: string };
export type SeededConn = { entity: string; linked: string; stuck: string; create: { entity: string; linked: string }; bare: string; sync: SyncSeed; fail: FailSeed; feeds221: Feeds221Seed };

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
  // POLY-204: Sync Co. press: linked, never run (the owner presses Sync now). pending: a sync request 30 s old with no batch after it (Syncing).
  // done: a finished batch 2 h ago with 3 new rows (the result line). spent: 20 batches in the last 24 h (perDay 24 - reserve 4), so Sync now is
  // refused until the oldest is 24 h old. stuckOld: unlinking, its revoke asked 10 min ago (Retry unlink); stuckFresh: its request is stamped a day ahead,
  // so it stays inside the 120 s window however long the run takes (a 'now' stamp would age past it mid-run).
  const syncEntity = mk('Sync Co');
  const press = make('sync-press', syncEntity);
  const pending = make('sync-pending', syncEntity);
  must(`INSERT INTO app.connection_request (entity_id, connection_id, kind, requested_by_user_id, requested_at) VALUES ('${syncEntity}', '${pending}', 'sync', '${u.owner}', now() - interval '30 seconds')`, db);
  const batch = (c: string, ago: string, inserted = 0) => must(`INSERT INTO public.import_batch (entity_id, connection_id, status, started_at, finished_at, range_from, range_to, inserted)
    VALUES ('${syncEntity}', '${c}', 'done', now() - interval '${ago}', now() - interval '${ago}', current_date - 30, current_date, ${inserted})`, db);
  const done = make('sync-done', syncEntity);
  batch(done, '2 hours', 3);
  const spent = make('sync-spent', syncEntity);
  for (let i = 0; i < 20; i++) batch(spent, `${20 + i * 30} minutes`);
  const stuckOld = make('sync-stuck-old', syncEntity);
  const stuckFresh = make('sync-stuck-fresh', syncEntity);
  for (const [c, at] of [[stuckOld, `now() - interval '10 minutes'`], [stuckFresh, `now() + interval '1 day'`]] as const) {
    must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${c}'`, db);
    must(`INSERT INTO app.connection_request (entity_id, connection_id, kind, requested_by_user_id, requested_at) VALUES ('${syncEntity}', '${c}', 'revoke', '${u.owner}', ${at})`, db);
  }
  const sched = mk('Sched Co');
  // Off Co: schedule Off (written in the owner's session: the stamp trigger refuses any other writer), one healthy and one unhealthy connection.
  const offEntity = mk('Off Co');
  must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity_import_settings (entity_id, schedule) VALUES ('${offEntity}', 'off');\nCOMMIT;`, db, { role: 'poly_app' });
  const offOk = make('off-ok', offEntity);
  const offSick = make('off-sick', offEntity);
  must(`UPDATE public.provider_connection SET link_health = 'token_expired' WHERE id = '${offSick}'`, db);
  // each has a finished sync, so the card draws its last-sync line, the one that carries Next import (a never-run card has none to carry)
  for (const c of [offOk, offSick]) must(`INSERT INTO public.import_batch (entity_id, connection_id, status, started_at, finished_at, range_from, range_to, inserted)
    VALUES ('${offEntity}', '${c}', 'done', now() - interval '3 hours', now() - interval '3 hours', current_date - 30, current_date, 0)`, db);
  // POLY-196f: its own entity, so no other case's card count changes
  const failEntity = mk('Fail Co');
  const failed = make('fail-a', failEntity);
  must(`INSERT INTO public.import_batch (entity_id, connection_id, status, started_at, finished_at, range_from, range_to, failure_code, failure_rows)
    VALUES ('${failEntity}', '${failed}', 'failed', now() - interval '1 hour', now() - interval '1 hour', current_date - 30, current_date, 'row_field', 3)`, db);
  // POLY-221: its own entity, so no other case's card count changes
  const goodEntity = mk('Good Co');
  const goodBatch = (c: string, status: 'done' | 'failed', ago: string) => must(`INSERT INTO public.import_batch (entity_id, connection_id, status, started_at, finished_at, range_from, range_to${status === 'failed' ? ', failure_code' : ''})
    VALUES ('${goodEntity}', '${c}', '${status}', now() - interval '${ago}', now() - interval '${ago}', current_date - 30, current_date${status === 'failed' ? ", 'parser_timeout'" : ''})`, db);
  const lastGood = make('good-last', goodEntity);
  goodBatch(lastGood, 'done', '5 hours');
  goodBatch(lastGood, 'failed', '1 hour');
  const neverGood = make('good-never', goodEntity);
  goodBatch(neverGood, 'failed', '1 hour');
  const untracked = make('good-untracked', goodEntity);
  must(`UPDATE public.provider_account SET tracked = false WHERE connection_id = '${untracked}'`, db);
  const feeds221 = { entity: goodEntity, entityName: 'Good Co', lastGood, neverGood, untracked };
  return { feeds221, fail: { entity: failEntity, failed }, entity, linked, stuck, create: { entity: createEntity, linked: createLinked }, bare, sync: { entity: syncEntity, press, pending, done, spent, stuckOld, stuckFresh, sched, off: { entity: offEntity, ok: offOk, sick: offSick } } };
}
