// POLY-193: a provider link that breaks, and an import that fails, are told to the entity's owners and managers and written to the audit
// trail, in the transaction of the event. On a real database; the notices are read as poly_app through app.my_notices() and from the
// table itself. Titles end [red if: <mutation>].
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { business, committed, newUser, open, seat } from './helpers/founder';
import { seedConnection } from './helpers/import';
import { asWorker } from './helpers/job';
import { appSession, household, uncapInstanceMail } from './helpers/offers';
import { must } from './helpers/sql';

let db: string;
beforeAll(() => { db = cloneMigrated(); uncapInstanceMail(db); });

const LINK_KINDS = ['link_principal_invalid', 'link_token_expired', 'link_stale', 'import_failed'];
type Row = { kind: string; entity_id: string; entity_name: string; subject: string | null; role: string | null; since: Date | null };
const read = async (user: string): Promise<Row[]> => {
  const c = await open(db, appSession(db, user, { fresh: false }));
  try { return (await c.q('SELECT kind, entity_id, entity_name, subject, role, since FROM app.my_notices()')).rows.filter((r: Row) => LINK_KINDS.includes(r.kind)); } finally { await c.end(); }
};
/** What poly_app reads from the table itself, with no definer in between. */
const direct = async (user: string, entity: string): Promise<string[]> => {
  const c = await open(db, appSession(db, user, { fresh: false }));
  try { return (await c.q(`SELECT kind FROM public.notification WHERE (kind LIKE 'connection.%' OR kind LIKE 'import.%') AND entity_id = $1`, [entity])).rows.map((r: any) => r.kind as string).sort(); } finally { await c.end(); }
};
const stored = (connection: string) => must(`SELECT kind, recipient_user_id::text, entity_id::text, payload::text FROM public.notification WHERE payload ->> 'connection_id' = '${connection}' ORDER BY kind, recipient_user_id`, db).rows;
const audits = (connection: string) => must(`SELECT kind, entity_id::text, actor, payload::text FROM public.audit_event WHERE payload ->> 'connection_id' = '${connection}' AND kind IN ('connection.health_changed', 'import.failed') ORDER BY created_at, id`, db).rows;
const health = (connection: string) => must(`SELECT link_health FROM public.provider_connection WHERE id = '${connection}'`, db).rows[0]![0]!;
const setHealth = (connection: string, to: string) => must(`UPDATE public.provider_connection SET link_health = '${to}' WHERE id = '${connection}'`, db);
const nameOf = (entity: string) => must(`SELECT name FROM public.entity WHERE id = '${entity}'`, db).rows[0]![0]!;
const asOwner = (owner: string, sql: string, values: unknown[]) => committed(db, appSession(db, owner, { fresh: true }), async (q) => (await q(sql, values)).rowCount);
const LOWER = `UPDATE public.membership SET role = $3 WHERE entity_id = $1 AND user_id = $2`;
const REMOVE = `DELETE FROM public.membership WHERE entity_id = $1 AND user_id = $2`;
/** A batch that ran and ended as the worker ends it: inserted running, then set. Returns its id. */
const batch = (entity: string, connection: string, status: 'done' | 'failed'): string => {
  const id = must(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to) VALUES ('${entity}', '${connection}', 'running', '2026-01-01', '2026-01-02') RETURNING id`, db).rows[0]![0]!;
  must(status === 'failed'
    ? `UPDATE public.import_batch SET status = 'failed', finished_at = clock_timestamp(), failure_code = 'internal' WHERE id = '${id}'`
    : `UPDATE public.import_batch SET status = 'done', finished_at = clock_timestamp() WHERE id = '${id}'`, db);
  return id;
};
/** The worker's call at the start of a poll tick, committed. Returns how many links it flagged. */
const sweep = (): Promise<number> => asWorker(db, async (q) => Number((await q('SELECT app.flag_lost_links() AS n')).rows[0].n), true);
/** Run `fn` while another session holds the entity's write-sequence row, as a running import does. */
const held = async <T>(entity: string, fn: () => Promise<T>): Promise<T> => {
  const c = await open(db, { role: 'super' });
  try {
    expect((await c.q('SELECT 1 FROM app.entity_write_seq WHERE entity_id = $1 FOR UPDATE', [entity])).rowCount).toBe(1);
    return await fn();
  } finally { await c.end(); }
};
const recipients = (rows: (string | null)[][], kind: string) => rows.filter((r) => r[0] === kind).map((r) => r[1]).sort();

// The flip is the worker's, at its next tick, never the seat change's own statement: an UPDATE of provider_connection takes the entity's
// write-sequence row, which a running import holds, so a removal would wait on the removed member's import (import-policies, wrong build 13).
// Every test here shares one database, so a sweep may flag nothing of another test's: each asserts on its own connection.
describe('the linking member loses the seat that imports', () => {
  it('removed: the seat change itself leaves the link as it was; the worker\'s next tick flips it to principal_invalid, one audit row names the change, and the owner is told; the removed member and the viewer are not [red if: a removal leaves the link ok, or writes no audit row, or tells a viewer]', async () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.manager);
    expect(await asOwner(h.owner, REMOVE, [h.entity, h.manager])).toBe(1);
    expect([health(c), audits(c), stored(c)]).toEqual(['ok', [], []]);
    expect(await sweep()).toBe(1);
    expect(health(c)).toBe('principal_invalid');
    expect(await sweep(), 'a second tick finds nothing').toBe(0);
    const a = audits(c);
    expect(a.map((r) => [r[0], r[1]])).toEqual([['connection.health_changed', h.entity]]);
    expect(JSON.parse(a[0]![3]!)).toEqual({ connection_id: c, provider: 'fake', from: 'ok', to: 'principal_invalid' });
    expect(recipients(stored(c), 'connection.principal_invalid')).toEqual([h.owner]);
    expect(await read(h.owner)).toEqual([{ kind: 'link_principal_invalid', entity_id: h.entity, entity_name: nameOf(h.entity), subject: 'fake', role: null, since: null }]);
    for (const who of [h.manager, h.viewer]) expect(await read(who), who).toEqual([]);
  });

  it('lowered to viewer: the connection flips, and the lowered member, now a viewer, is not told [red if: only a DELETE flips the link, or the recipients are read before the role changed]', async () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.manager);
    expect(await asOwner(h.owner, LOWER, [h.entity, h.manager, 'viewer'])).toBe(1);
    expect(await sweep()).toBe(1);
    expect(health(c)).toBe('principal_invalid');
    expect(recipients(stored(c), 'connection.principal_invalid')).toEqual([h.owner]);
    expect(await read(h.manager)).toEqual([]);
  });

  it('only that member\'s linked connections on that entity flip [red if: the flip drops the linker, the entity or the linked state from its filter]', async () => {
    const h = household(db);
    const other = business(db);
    seat(db, other.entity, h.manager, 'manager');
    const mine = seedConnection(db, h.entity, h.manager);
    const owners = seedConnection(db, h.entity, h.owner);
    const elsewhere = seedConnection(db, other.entity, h.manager);
    const gone = seedConnection(db, h.entity, h.manager);
    must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${gone}'`, db);
    must(`UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${gone}'`, db);
    expect(await asOwner(h.owner, REMOVE, [h.entity, h.manager])).toBe(1);
    expect(await sweep()).toBe(1);
    expect([health(mine), health(owners), health(elsewhere), health(gone)]).toEqual(['principal_invalid', 'ok', 'ok', 'ok']);
    expect(stored(owners).concat(stored(elsewhere), stored(gone))).toEqual([]);
  });

  it('a member who keeps a manager or owner seat, and a viewer who leaves, flip nothing [red if: any role change of the linker flips the link]', async () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.manager);
    expect(await asOwner(h.owner, REMOVE, [h.entity, h.viewer])).toBe(1);
    must(`UPDATE public.membership SET role = role WHERE entity_id = '${h.entity}' AND user_id = '${h.manager}'`, db);
    expect(await sweep()).toBe(0);
    expect(health(c)).toBe('ok');
    expect(audits(c)).toEqual([]);
  });

  it('a link already flagged for another reason keeps its flag and is not told again [red if: the flip overwrites a flagged link]', async () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.manager, { health: 'key_unavailable' });
    expect(await asOwner(h.owner, REMOVE, [h.entity, h.manager])).toBe(1);
    expect(await sweep()).toBe(0);
    expect(health(c)).toBe('key_unavailable');
    expect(stored(c)).toEqual([]);
  });
});

describe('the flagging call', () => {
  it('a member lowered and raised again before the tick keeps the link  [red if: the flag is set from a past state of the seat]', async () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.manager);
    expect(await asOwner(h.owner, LOWER, [h.entity, h.manager, 'viewer'])).toBe(1);
    must(`UPDATE public.membership SET role = 'manager' WHERE entity_id = '${h.entity}' AND user_id = '${h.manager}'`, db); // a raise goes through a role offer; the seat's state is what is under test
    expect(await sweep()).toBe(0);
    expect(health(c)).toBe('ok');
  });
  it('an entity whose write-sequence row is held is left for the next tick, and another entity\'s link is flagged in the same call  [red if: one busy entity fails the whole call, or the call waits out the holder]', async () => {
    const busy = household(db);
    const free = household(db);
    const b = seedConnection(db, busy.entity, busy.manager);
    const f = seedConnection(db, free.entity, free.manager);
    expect(await asOwner(busy.owner, REMOVE, [busy.entity, busy.manager])).toBe(1);
    expect(await asOwner(free.owner, REMOVE, [free.entity, free.manager])).toBe(1);
    const n = await held(busy.entity, () => sweep());
    expect(n).toBe(1);
    expect([health(b), health(f)]).toEqual(['ok', 'principal_invalid']);
    expect(await sweep()).toBe(1);
    expect(health(b)).toBe('principal_invalid');
  });
  it('poly_app cannot call it  [red if: EXECUTE is left with PUBLIC or granted to the app role]', async () => {
    const h = household(db);
    const c = await open(db, appSession(db, h.owner, { fresh: true }));
    try { await expect(c.q('SELECT app.flag_lost_links()')).rejects.toMatchObject({ code: '42501', message: expect.stringContaining('permission denied for function flag_lost_links') }); } finally { await c.end(); }
  });
});

describe('a link health change, whoever writes it', () => {
  for (const to of ['token_expired', 'stale'] as const) {
    it(`${to}: one notice for the owner and one for the manager, none for the viewer, and one audit row [red if: ${to} is silent, or told to every seated member]`, async () => {
      const h = household(db);
      const c = seedConnection(db, h.entity, h.owner);
      setHealth(c, to);
      const rows = stored(c);
      expect(recipients(rows, `connection.${to}`)).toEqual([h.owner, h.manager].sort());
      expect(rows).toHaveLength(2);
      for (const r of rows) {
        expect(r[2], 'the entity is in the column').toBe(h.entity);
        expect(JSON.parse(r[3]!)).toEqual({ entity_id: h.entity, connection_id: c });
      }
      expect(audits(c).map((r) => JSON.parse(r[3]!))).toEqual([{ connection_id: c, provider: 'fake', from: 'ok', to }]);
      const kind = to === 'stale' ? 'link_stale' : 'link_token_expired';
      for (const who of [h.owner, h.manager]) expect((await read(who)).map((r) => r.kind), who).toEqual([kind]);
      expect(await read(h.viewer)).toEqual([]);
    });

    it(`${to}: a change that rolls back leaves no notice and no audit row [red if: the notice is written outside the event's transaction]`, () => {
      const h = household(db);
      const c = seedConnection(db, h.entity, h.owner);
      must(`BEGIN; UPDATE public.provider_connection SET link_health = '${to}' WHERE id = '${c}'; ROLLBACK;`, db);
      expect(stored(c)).toEqual([]);
      expect(audits(c)).toEqual([]);
    });
  }

  it('back to ok, and to key_unavailable: an audit row each, and no notice [red if: every health value is told]', () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.owner, { health: 'stale' });
    setHealth(c, 'ok');
    setHealth(c, 'key_unavailable');
    expect(audits(c).map((r) => { const p = JSON.parse(r[3]!); return `${p.from}>${p.to}`; })).toEqual(['stale>ok', 'ok>key_unavailable']);
    expect(stored(c)).toEqual([]);
  });

  it('an update that leaves the health as it was writes nothing [red if: every UPDATE OF link_health is audited]', () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.owner);
    setHealth(c, 'ok');
    expect(audits(c)).toEqual([]);
  });

  it('a purged entity is told nothing [red if: the writer skips the purge check]', () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.owner);
    must(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${h.entity}'`, db);
    setHealth(c, 'stale');
    expect(stored(c)).toEqual([]);
  });

  it('the stale line carries the last finished import before it [red if: since is read from a failed batch, or from a later one]', async () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.owner);
    const done = batch(h.entity, c, 'done');
    batch(h.entity, c, 'failed');
    setHealth(c, 'stale');
    const finished = must(`SELECT finished_at FROM public.import_batch WHERE id = '${done}'`, db).rows[0]![0]!;
    const got = (await read(h.owner)).filter((r) => r.kind === 'link_stale');
    expect(got).toHaveLength(1);
    expect(got[0]!.since?.getTime()).toBe(new Date(finished).getTime());
  });
});

describe('an import fails', () => {
  it('one notice for the owner and one for the manager, and an audit row with the batch and its code [red if: a failed batch is silent]', async () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.owner);
    const b = batch(h.entity, c, 'failed');
    expect(recipients(stored(c), 'import.failed')).toEqual([h.owner, h.manager].sort());
    expect(audits(c).map((r) => [r[0], r[1], JSON.parse(r[3]!)])).toEqual([['import.failed', h.entity, { connection_id: c, batch_id: b, failure_code: 'internal' }]]);
    expect((await read(h.manager)).map((r) => [r.kind, r.subject])).toEqual([['import_failed', 'fake']]);
    expect(await read(h.viewer)).toEqual([]);
  });

  it('a second failure in a row is not told again; after a finished import the next failure is [red if: every failed batch is told, or none after the first ever]', () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.owner);
    batch(h.entity, c, 'failed');
    batch(h.entity, c, 'failed');
    expect(recipients(stored(c), 'import.failed'), 'two failures, told once').toEqual([h.owner, h.manager].sort());
    expect(audits(c), 'each failure is audited').toHaveLength(2);
    batch(h.entity, c, 'done');
    batch(h.entity, c, 'failed');
    expect(recipients(stored(c), 'import.failed'), 'told again after a finished import').toHaveLength(4);
  });

  it('a batch that finishes writes nothing [red if: every status change is told]', () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.owner);
    batch(h.entity, c, 'done');
    expect(stored(c)).toEqual([]);
    expect(audits(c)).toEqual([]);
  });
});

describe('who reads a link notice', () => {
  /** A stored row addressed to `user`, written as the superuser: what a wrong writer, or an old role, would leave. */
  const plant = (entity: string, user: string, connection: string, kind = 'connection.stale', payloadEntity = entity) =>
    must(`INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload) VALUES ('${entity}', '${user}', '${kind}', '${JSON.stringify({ entity_id: payloadEntity, connection_id: connection })}') RETURNING id`, db).rows[0]![0]!;

  it('a viewer reads none, by the reader or from the table, even with a row addressed to them; the owner beside them reads theirs [red if: the reader or the policy tests the recipient alone]', async () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.owner);
    plant(h.entity, h.viewer, c);
    plant(h.entity, h.owner, c);
    expect(await read(h.viewer)).toEqual([]);
    expect(await direct(h.viewer, h.entity)).toEqual([]);
    expect((await read(h.owner)).map((r) => r.kind)).toEqual(['link_stale']);
    expect(await direct(h.owner, h.entity)).toEqual(['connection.stale']);
  });

  it('a manager lowered to viewer stops reading the notices they had [red if: the role is tested when the row is written only]', async () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.owner);
    setHealth(c, 'token_expired');
    expect((await read(h.manager)).map((r) => r.kind)).toEqual(['link_token_expired']);
    expect(await asOwner(h.owner, LOWER, [h.entity, h.manager, 'viewer'])).toBe(1);
    expect(await read(h.manager)).toEqual([]);
    expect(await direct(h.manager, h.entity)).toEqual([]);
  });

  it('a notice is about the entity in its column: an owner of two entities reads each under its own, and a row whose connection belongs to another entity reads as nothing [red if: the reader joins the connection without its entity]', async () => {
    const a = household(db);
    const b = business(db);
    seat(db, b.entity, a.manager, 'manager');
    const ca = seedConnection(db, a.entity, a.owner);
    const cb = seedConnection(db, b.entity, b.owner);
    setHealth(ca, 'stale');
    setHealth(cb, 'token_expired');
    // a.manager manages both; a.owner is on A only; b.owner is on B only.
    expect((await read(a.manager)).map((r) => [r.kind, r.entity_id]).sort()).toEqual([['link_stale', a.entity], ['link_token_expired', b.entity]].sort());
    expect((await read(a.owner)).map((r) => r.entity_id)).toEqual([a.entity]);
    expect((await read(b.owner)).map((r) => r.entity_id)).toEqual([b.entity]);
    // A's owner, with a row that names B's connection under A, and one that names B in the payload only.
    const fresh = household(db);
    plant(fresh.entity, fresh.owner, cb);
    plant(fresh.entity, fresh.owner, cb, 'connection.stale', b.entity);
    expect(await read(fresh.owner)).toEqual([]);
    expect(await direct(fresh.owner, fresh.entity), 'the payload must name the column\'s entity').toEqual(['connection.stale']);
  });

  it('a user with no seat on the entity reads nothing with a row addressed to them [red if: a seat is not required]', async () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.owner);
    const out = newUser(db).id;
    plant(h.entity, out, c);
    expect(await read(out)).toEqual([]);
    expect(await direct(out, h.entity)).toEqual([]);
  });

  it('a kind under connection. or import. that the policy does not name is read by no one [red if: the policy passes any kind with the prefix]', async () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.owner);
    plant(h.entity, h.owner, c, 'connection.other');
    plant(h.entity, h.owner, c, 'import.other');
    expect(await direct(h.owner, h.entity)).toEqual([]);
  });
});

describe('the twenty the list holds', () => {
  it('an unread link notice keeps its place under twenty newer read ones; once read it is pushed out [red if: a broken link drops off the list unread, or a read one holds a place for ever]', async () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.manager);
    setHealth(c, 'token_expired');
    const payload = JSON.stringify({ entity_id: h.entity, connection_id: c });
    must(`INSERT INTO public.notification (recipient_user_id, entity_id, kind, payload, created_at, read_at)
      SELECT '${h.owner}', '${h.entity}', 'import.failed', '${payload}'::jsonb, clock_timestamp() + (i || ' seconds')::interval, clock_timestamp() FROM generate_series(1, 20) i`, db);
    const kinds = async () => (await read(h.owner)).map((r) => r.kind);
    expect((await kinds()).filter((k) => k === 'link_token_expired')).toEqual(['link_token_expired']);
    expect(await kinds()).toHaveLength(20);
    must(`UPDATE public.notification SET read_at = clock_timestamp() WHERE recipient_user_id = '${h.owner}' AND kind = 'connection.token_expired' AND payload ->> 'connection_id' = '${c}'`, db);
    expect(await kinds()).toEqual(Array.from({ length: 20 }, () => 'import_failed'));
  });
});

describe('marking read', () => {
  it('the recipient sets read_at on their own row and no other column; another manager\'s row is not theirs to mark [red if: poly_app can rewrite a notice, or mark another recipient\'s]', async () => {
    const h = household(db);
    const c = seedConnection(db, h.entity, h.owner);
    setHealth(c, 'stale');
    const idOf = (user: string) => must(`SELECT id FROM public.notification WHERE payload ->> 'connection_id' = '${c}' AND recipient_user_id = '${user}'`, db).rows[0]![0]!;
    const s = appSession(db, h.manager, { fresh: false });
    expect(await committed(db, s, async (q) => (await q('UPDATE public.notification SET read_at = now() WHERE id = $1', [idOf(h.manager)])).rowCount)).toBe(1);
    expect(await committed(db, s, async (q) => (await q('UPDATE public.notification SET read_at = now() WHERE id = $1', [idOf(h.owner)])).rowCount), 'the owner\'s row').toBe(0);
    const refused = await committed(db, s, async (q) => q(`UPDATE public.notification SET kind = 'x' WHERE id = $1`, [idOf(h.manager)])).then(() => null, (e: any) => e.code);
    expect(refused).toBe('42501');
    const unread = async (user: string) => {
      const x = await open(db, appSession(db, user, { fresh: false }));
      try { return Number((await x.q(`SELECT count(*) AS n FROM app.my_notices() WHERE read_at IS NULL AND kind = 'link_stale'`)).rows[0].n); } finally { await x.end(); }
    };
    expect([await unread(h.manager), await unread(h.owner)]).toEqual([0, 1]);
  });
});
