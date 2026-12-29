// POLY-303 (the Principal's rulings on POLY-198 and POLY-303, 2026-12-28): every seated member of an entity is told when a member
// joins it, changes role on it or is removed from it; the removed member is told only that their access ended. On a real database,
// read as poly_app through app.my_notices(). Titles end [red if: <mutation>].
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { business, committed, newUser, open, pidOf, raise, seat, waitingOnLock } from './helpers/founder';
import { lockOnly } from './helpers/locked';
import { appSession, household, offered, tryDecline, uncapInstanceMail } from './helpers/offers';
import { must } from './helpers/sql';

let db: string;
beforeAll(() => { db = cloneMigrated(); uncapInstanceMail(db); });

type Row = { kind: string; entity_id: string; entity_name: string; subject: string | null; role: string };
const read = async (user: string): Promise<Row[]> => {
  const c = await open(db, appSession(db, user, { fresh: false }));
  try { return (await c.q('SELECT kind, entity_id, entity_name, subject, role FROM app.my_notices()')).rows; } finally { await c.end(); }
};
const SEAT_KINDS = ['member_joined', 'member_role_changed', 'member_removed', 'access_ended', 'own_role_changed'];
const seatNotices = async (user: string) => (await read(user)).filter((r) => SEAT_KINDS.includes(r.kind));
/** The household fixture seats its manager and viewer, which is told too: a test reads the notices about its own member. */
const about = async (user: string, name: string) => (await seatNotices(user)).filter((r) => r.subject === name);
let n = 0;
/** A user with a name of their own, so a notice's subject can be told apart. */
const named = (): { id: string; name: string } => {
  const id = newUser(db).id;
  const name = `Member ${process.pid}-${++n}`;
  must(`UPDATE public."user" SET name = '${name}' WHERE id = '${id}'`, db);
  return { id, name };
};
const nameOf = (entity: string) => must(`SELECT name FROM public.entity WHERE id = '${entity}'`, db).rows[0]![0]!;
const stored = (entity: string, subject?: string) => must(`SELECT kind, recipient_user_id::text, payload::text FROM public.notification WHERE kind LIKE 'member.%' AND payload ->> 'entity_id' = '${entity}'${subject ? ` AND payload ->> 'user_id' = '${subject}'` : ''} ORDER BY kind, recipient_user_id`, db).rows;
const asOwner = (owner: string, sql: string, values: unknown[]) => committed(db, appSession(db, owner, { fresh: true }), async (q) => (await q(sql, values)).rowCount);
/** With the old role, which only the member's own line carries. */
const own = async (user: string, kind = 'own_role_changed') => {
  const c = await open(db, appSession(db, user, { fresh: false }));
  try { return (await c.q(`SELECT kind, entity_id, entity_name, subject, role, from_role FROM app.my_notices() WHERE kind = $1`, [kind])).rows; } finally { await c.end(); }
};
/** What poly_app reads from the table itself, with no definer in between: `kind|subject user id` of an entity's seat rows. */
const direct = async (user: string, entity: string): Promise<string[]> => {
  const c = await open(db, appSession(db, user, { fresh: false }));
  try { return (await c.q(`SELECT kind, payload ->> 'user_id' AS u FROM public.notification WHERE kind LIKE 'member.%' AND payload ->> 'entity_id' = $1`, [entity])).rows.map((r: any) => `${r.kind}|${r.u}`).sort(); } finally { await c.end(); }
};
const LOWER = `UPDATE public.membership SET role = $3 WHERE entity_id = $1 AND user_id = $2`;
const REMOVE = `DELETE FROM public.membership WHERE entity_id = $1 AND user_id = $2`;

describe('a member joins', () => {
  it('every other seated member, the viewer included, reads one notice with the name, the role and the entity; the one who joined reads none [red if: only owners are told, or the joiner is told]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    const want = [{ kind: 'member_joined', entity_id: h.entity, entity_name: nameOf(h.entity), subject: x.name, role: 'viewer' }];
    for (const who of [h.owner, h.manager, h.viewer]) expect(await about(who, x.name), who).toEqual(want);
    expect(await seatNotices(x.id), 'the joiner').toEqual([]);
  });

  it('the stored rows carry the entity id, the user id and the role, and no name [red if: a name is stored in a notice]', () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'manager');
    const rows = stored(h.entity, x.id);
    expect(rows.map((r) => r[0])).toEqual(['member.joined', 'member.joined', 'member.joined']);
    expect(rows.map((r) => r[1]).sort()).toEqual([h.owner, h.manager, h.viewer].sort());
    for (const r of rows) {
      expect(Object.keys(JSON.parse(r[2]!)).sort()).toEqual(['entity_id', 'role', 'user_id']);
      expect(JSON.parse(r[2]!)).toEqual({ entity_id: h.entity, user_id: x.id, role: 'manager' });
      expect(r[2]).not.toContain(x.name);
    }
  });

  it('the first seat of a new entity writes nothing [red if: the founder is told of their own seat]', () => {
    const b = business(db);
    expect(stored(b.entity)).toEqual([]);
  });
});

describe('what writes nothing', () => {
  it('a seat on a purged entity [red if: the writer skips the purge check]', () => {
    const h = household(db);
    must(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${h.entity}'`, db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    expect(stored(h.entity, x.id)).toEqual([]);
  });

  it('an update that leaves the role as it was [red if: every UPDATE OF role is told]', () => {
    const h = household(db);
    must(`UPDATE public.membership SET role = role WHERE entity_id = '${h.entity}' AND user_id = '${h.viewer}'`, db);
    expect(stored(h.entity, h.viewer).filter((r) => r[0] === 'member.role_changed')).toEqual([]);
  });
});

describe('a role changes', () => {
  it('a raise by an accepted offer: the other members read the new role; the owner who offered keeps their one line and gets no second; the raised member reads none [red if: the offering owner is told twice, or the others are not told]', async () => {
    const h = household(db);
    const v = named();
    seat(db, h.entity, v.id, 'viewer');
    await raise(db, h.owner, h.entity, v.id, 'manager');
    const changed = { kind: 'member_role_changed', entity_id: h.entity, entity_name: nameOf(h.entity), subject: v.name, role: 'manager' };
    for (const who of [h.manager, h.viewer]) expect((await seatNotices(who)).filter((r) => r.kind === 'member_role_changed'), who).toEqual([changed]);
    const owner = await read(h.owner);
    expect(owner.filter((r) => r.kind === 'offer_accepted')).toHaveLength(1);
    expect(owner.filter((r) => r.kind === 'member_role_changed'), 'no second line for the same raise').toEqual([]);
    expect((await seatNotices(v.id)).filter((r) => r.kind === 'member_role_changed'), 'the raised member').toEqual([]);
  });

  it('a lowering by an owner: the other members read it; the owner who did it reads none; the lowered member reads their own line with the old and the new role and no name (POLY-305) [red if: a lowering is silent, the actor is told of their own act, or the member is not told of their own change]', async () => {
    const h = household(db);
    const m = named();
    seat(db, h.entity, m.id, 'manager');
    expect(await asOwner(h.owner, LOWER, [h.entity, m.id, 'viewer'])).toBe(1);
    const changed = { kind: 'member_role_changed', entity_id: h.entity, entity_name: nameOf(h.entity), subject: m.name, role: 'viewer' };
    for (const who of [h.manager, h.viewer]) expect((await seatNotices(who)).filter((r) => r.kind === 'member_role_changed'), who).toEqual([changed]);
    for (const who of [h.owner, m.id]) expect((await seatNotices(who)).filter((r) => r.kind === 'member_role_changed'), who).toEqual([]);
    expect(await seatNotices(h.owner), 'the owner who lowered').toEqual((await seatNotices(h.owner)).filter((r) => r.kind === 'member_joined'));
    expect(await own(m.id)).toEqual([{ kind: 'own_role_changed', entity_id: h.entity, entity_name: nameOf(h.entity), subject: null, role: 'viewer', from_role: 'manager' }]);
    const mine = stored(h.entity, m.id).filter((r) => r[0] === 'member.role_changed');
    expect(mine.map((r) => r[1]).sort(), 'one row each for the two others and the member; none for the actor').toEqual([h.manager, h.viewer, m.id].sort());
    for (const r of mine) expect(JSON.parse(r[2]!)).toEqual({ entity_id: h.entity, user_id: m.id, role: 'viewer', from_role: 'manager' });
  });
});

describe('a member is removed', () => {
  it('each remaining member reads who was removed; the removed member reads only that access ended, with no name; the owner who removed reads none [red if: the removed member learns who is left or who removed them, or a remaining member is not told]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    expect(await asOwner(h.owner, REMOVE, [h.entity, x.id])).toBe(1);
    const removed = { kind: 'member_removed', entity_id: h.entity, entity_name: nameOf(h.entity), subject: x.name, role: 'viewer' };
    for (const who of [h.manager, h.viewer]) expect((await seatNotices(who)).filter((r) => r.kind !== 'member_joined'), who).toEqual([removed]);
    expect((await seatNotices(h.owner)).filter((r) => r.kind !== 'member_joined'), 'the owner who removed').toEqual([]);
    expect(await seatNotices(x.id), 'the removed member').toEqual([{ kind: 'access_ended', entity_id: h.entity, entity_name: nameOf(h.entity), subject: null, role: 'viewer' }]);
  });
});

describe('who reads a seat notice', () => {
  it('a member of another entity reads none of it [red if: a notice is written or read across entities]', async () => {
    const h = household(db);
    const other = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    for (const who of [other.owner, other.manager, other.viewer]) expect((await seatNotices(who)).filter((r) => r.entity_id === h.entity || r.subject === x.name), who).toEqual([]);
    expect(stored(other.entity, x.id)).toEqual([]);
    expect(must(`SELECT count(*) FROM public.notification WHERE kind LIKE 'member.%' AND payload ->> 'entity_id' = '${h.entity}' AND recipient_user_id IN ('${other.owner}', '${other.manager}', '${other.viewer}')`, db).rows[0]![0]).toBe('0');
  });

  it('a notice planted for a user with no seat on the entity is not read [red if: the reader trusts the stored row]', async () => {
    const h = household(db);
    const out = newUser(db).id;
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    for (const kind of ['member.joined', 'member.role_changed', 'member.removed']) {
      must(`INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload) VALUES ('${h.entity}', '${out}', '${kind}', jsonb_build_object('entity_id', '${h.entity}', 'user_id', '${x.id}', 'role', 'viewer'))`, db);
    }
    expect(await seatNotices(out)).toEqual([]);
  });

  it('a member who was told and then removed no longer reads the earlier notices of the entity, only that access ended [red if: a former member keeps reading names]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    expect(await about(h.viewer, x.name)).toHaveLength(1);
    expect(await asOwner(h.owner, REMOVE, [h.entity, h.viewer])).toBe(1);
    expect((await seatNotices(h.viewer)).map((r) => [r.kind, r.subject])).toEqual([['access_ended', null]]);
  });

  it('thirty days on, the removed member no longer reads the entity\'s name and the others no longer read the removed member\'s; a day short of it both still do [red if: a former member reads the entity\'s later names without end]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    expect(await asOwner(h.owner, REMOVE, [h.entity, x.id])).toBe(1);
    // The removal's audit row ages with its notices, in one transaction: the reader takes the proof from the row of the same moment.
    const age = (days: string) => must(`BEGIN; SET LOCAL session_replication_role = replica;
      UPDATE public.notification SET created_at = now() - interval '${days}' WHERE kind IN ('member.removed', 'member.access_ended') AND payload ->> 'entity_id' = '${h.entity}' AND payload ->> 'user_id' = '${x.id}';
      UPDATE public.audit_event SET created_at = now() - interval '${days}' WHERE kind = 'membership.removed' AND entity_id = '${h.entity}' AND subject_user_id = '${x.id}';
      COMMIT;`, db);
    const seen = async () => [(await seatNotices(x.id)).map((r) => r.kind), (await about(h.manager, x.name)).map((r) => r.kind)];
    age('29 days');
    expect(await seen()).toEqual([['access_ended'], ['member_removed']]);
    age('31 days');
    expect(await seen()).toEqual([[], []]);
  });

  it('once a member who joined has left, the line that they joined is no longer read [red if: a former member stays named in an old notice]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    expect((await about(h.manager, x.name)).map((r) => r.kind)).toEqual(['member_joined']);
    expect(await asOwner(h.owner, REMOVE, [h.entity, x.id])).toBe(1);
    expect((await about(h.manager, x.name)).map((r) => r.kind)).toEqual(['member_removed']);
  });

  it('a notice written before the entity was purged is not read after it [red if: the reader skips the purge check]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    expect(await about(h.manager, x.name)).toHaveLength(1);
    // The removed member's own line is the one the seat check cannot hide: it is read by a user with no seat.
    expect(await asOwner(h.owner, REMOVE, [h.entity, x.id])).toBe(1);
    expect((await seatNotices(x.id)).map((r) => r.kind)).toEqual(['access_ended']);
    must(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${h.entity}'`, db);
    expect((await seatNotices(h.manager)).filter((r) => r.entity_id === h.entity)).toEqual([]);
    expect(await seatNotices(x.id), 'the removed member, after the purge').toEqual([]);
  });

  it('planted rows the reader refuses, each beside a row it returns: a role outside the three; a joined line about the reader; an access-ended line about another user; an access-ended line once the reader holds a seat again [red if: the reader drops one of its four checks on the stored row]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    const plant = (recipient: string, kind: string, user: string, role = 'viewer') =>
      must(`INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload) VALUES ('${h.entity}', '${recipient}', '${kind}', jsonb_build_object('entity_id', '${h.entity}', 'user_id', '${user}', 'role', '${role}'))`, db);
    const kinds = async (user: string) => (await seatNotices(user)).filter((r) => r.entity_id === h.entity).map((r) => `${r.kind}|${r.subject}|${r.role}`).sort();
    const before = await kinds(h.manager);
    plant(h.manager, 'member.joined', x.id, 'admin');
    plant(h.manager, 'member.joined', h.manager);
    expect(await kinds(h.manager), 'a bad role, and a line about the reader').toEqual(before);
    plant(h.manager, 'member.role_changed', x.id, 'manager');
    expect(await kinds(h.manager), 'the control: a good row is read').toEqual([...before, `member_role_changed|${x.name}|manager`].sort());
    // POLY-305: the control is a member who really was removed; a line about a user who never held a seat is the next describe.
    const out = named();
    seat(db, h.entity, out.id, 'viewer');
    expect(await asOwner(h.owner, REMOVE, [h.entity, out.id])).toBe(1);
    plant(out.id, 'member.access_ended', x.id);
    expect(await kinds(out.id), 'access ended, about another user; the control is their own').toEqual(['access_ended|null|viewer']);
    seat(db, h.entity, out.id, 'viewer');
    expect((await kinds(out.id)).filter((k) => k.startsWith('access_ended')), 'seated again').toEqual([]);
  });

  it('a locked seat reads none; the same member read one before the lock [red if: the reader does not ask seat_locked]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    expect(await about(h.manager, x.name)).toHaveLength(1);
    lockOnly(db, h.manager);
    expect(await seatNotices(h.manager)).toEqual([]);
  });

  it('a name with a bidi control comes back without it [red if: the subject skips the strip]', async () => {
    const h = household(db);
    const x = named();
    must(`UPDATE public."user" SET name = E'Ev\\u202Eil' WHERE id = '${x.id}'`, db);
    seat(db, h.entity, x.id, 'viewer');
    expect((await seatNotices(h.viewer))[0]!.subject).toBe('Evil');
  });
});

describe('the new functions', () => {
  it('app.seated_user_ids is owned by poly_authz with EXECUTE for poly_govern alone; app.note_seat_change is owned by poly_govern with EXECUTE for no other role, the table owner included; both are definers with an empty search_path [red if: either is granted wider]', () => {
    const got = must(`SELECT p.proname, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig @> ARRAY['search_path=""'], false),
        coalesce((SELECT string_agg(CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END, ',' ORDER BY 1) FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner), '')
      FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('seated_user_ids', 'note_seat_change') ORDER BY p.proname`, db).rows;
    expect(got).toEqual([['note_seat_change', 'poly_govern', 't', 't', ''], ['seated_user_ids', 'poly_authz', 't', 't', 'poly_govern']]);
  });

  it('poly_app cannot call app.seated_user_ids [red if: a login role can list any entity\'s members]', async () => {
    const h = household(db);
    const c = await open(db, appSession(db, h.owner, { fresh: false }));
    try { await expect(c.q('SELECT * FROM app.seated_user_ids($1)', [h.entity])).rejects.toMatchObject({ code: '42501' }); } finally { await c.end(); }
  });
});

// POLY-305: the notes the two reviewers of POLY-303 left open, and the Principal's two rulings of 2026-12-29.
describe('the table itself (POLY-305): poly_app reads public.notification with no definer in between', () => {
  it('every seat row carries the entity in the column the read policy tests [red if: the writer leaves entity_id NULL]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'manager');
    expect(await asOwner(h.owner, LOWER, [h.entity, x.id, 'viewer'])).toBe(1);
    expect(await asOwner(h.owner, REMOVE, [h.entity, x.id])).toBe(1);
    const got = must(`SELECT DISTINCT kind, coalesce(entity_id::text, 'NULL') FROM public.notification WHERE kind LIKE 'member.%' AND payload ->> 'entity_id' = '${h.entity}' AND payload ->> 'user_id' = '${x.id}' ORDER BY 1`, db).rows;
    expect(got).toEqual([['member.access_ended', h.entity], ['member.joined', h.entity], ['member.removed', h.entity], ['member.role_changed', h.entity]]);
  });

  it('a seated member reads their rows; locked, the same member reads none [red if: the policy does not test the entity of a seat row]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    expect(await direct(h.manager, h.entity)).toContain(`member.joined|${x.id}`);
    lockOnly(db, h.manager);
    expect(await direct(h.manager, h.entity)).toEqual([]);
  });

  it('a removed member reads only their own access-ended row, cannot mark an earlier row read, and reads nothing thirty days on [red if: a former member keeps reading ids and roles from the table]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'manager');
    expect(await asOwner(h.owner, LOWER, [h.entity, x.id, 'viewer'])).toBe(1);
    expect(await asOwner(h.owner, REMOVE, [h.entity, x.id])).toBe(1);
    expect(await direct(h.viewer, h.entity), 'the control: seated, one row of each kind about another member').toEqual([`member.joined|${x.id}`, `member.removed|${x.id}`, `member.role_changed|${x.id}`]);
    expect(await asOwner(h.owner, REMOVE, [h.entity, h.viewer])).toBe(1);
    expect(await direct(h.viewer, h.entity)).toEqual([`member.access_ended|${h.viewer}`]);
    const marked = await committed(db, appSession(db, h.viewer, { fresh: false }), async (q) => (await q(`UPDATE public.notification SET read_at = now() WHERE kind = 'member.joined' AND payload ->> 'entity_id' = $1`, [h.entity])).rowCount);
    expect(marked, 'an earlier row is not theirs to write').toBe(0);
    must(`UPDATE public.notification SET entity_id = NULL WHERE kind = 'member.access_ended' AND recipient_user_id = '${h.viewer}'`, db);
    expect(await direct(h.viewer, h.entity), 'their own row with no entity in the column').toEqual([]);
    must(`UPDATE public.notification SET entity_id = '${h.entity}' WHERE kind = 'member.access_ended' AND recipient_user_id = '${h.viewer}'`, db);
    expect(await direct(h.viewer, h.entity)).toEqual([`member.access_ended|${h.viewer}`]);
    must(`UPDATE public.notification SET created_at = now() - interval '31 days' WHERE kind = 'member.access_ended' AND recipient_user_id = '${h.viewer}'`, db);
    expect(await direct(h.viewer, h.entity)).toEqual([]);
  });

  it('a removal row is read from the table for thirty days by a seated member, and no longer [red if: the table outlives the reader]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    expect(await asOwner(h.owner, REMOVE, [h.entity, x.id])).toBe(1);
    const age = (days: string) => must(`UPDATE public.notification SET created_at = now() - interval '${days}' WHERE kind = 'member.removed' AND payload ->> 'user_id' = '${x.id}'`, db);
    age('29 days');
    expect(await direct(h.manager, h.entity)).toContain(`member.removed|${x.id}`);
    age('31 days');
    expect(await direct(h.manager, h.entity)).not.toContain(`member.removed|${x.id}`);
  });

  it('a seat row with no entity in the column is not read from the table [red if: the policy lets a seat row through on entity_id IS NULL]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    const before = await direct(h.manager, h.entity);
    expect(before).toContain(`member.joined|${x.id}`);
    must(`UPDATE public.notification SET entity_id = NULL WHERE kind = 'member.joined' AND recipient_user_id = '${h.manager}' AND payload ->> 'user_id' = '${x.id}'`, db);
    expect(await direct(h.manager, h.entity), 'the other rows are still read').toEqual(before.filter((r) => r !== `member.joined|${x.id}`));
    expect(await about(h.manager, x.name), 'nor through the reader').toEqual([]);
  });

  it('a seat row whose column and payload name different entities is read neither from the table nor through the reader [red if: either trusts the column alone]', async () => {
    const h = household(db);
    const other = household(db);
    const before = await direct(h.manager, other.entity);
    // The column names the reader's entity, the payload another: about a member who holds a seat on the reader's entity, so nothing else refuses it.
    must(`INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload) VALUES ('${h.entity}', '${h.manager}', 'member.joined', jsonb_build_object('entity_id', '${other.entity}', 'user_id', '${h.viewer}', 'role', 'viewer'))`, db);
    expect(await direct(h.manager, other.entity)).toEqual(before);
    const names = must(`SELECT name FROM public."user" WHERE id = '${h.viewer}'`, db).rows[0]![0]!;
    const lines = (await about(h.manager, names)).length;
    must(`UPDATE public.notification SET payload = payload || jsonb_build_object('entity_id', '${h.entity}') WHERE recipient_user_id = '${h.manager}' AND entity_id = '${h.entity}' AND payload ->> 'entity_id' = '${other.entity}'`, db);
    expect((await about(h.manager, names)).length, 'the control: the same row with one entity in both is read').toBe(lines + 1);
  });

  it('a seat row of a kind the policy does not name is read by no one, with its entity in the column and a seated recipient [red if: the policy ends in anything but false]', async () => {
    const h = household(db);
    must(`INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload) VALUES ('${h.entity}', '${h.manager}', 'member.invented', jsonb_build_object('entity_id', '${h.entity}', 'user_id', '${h.viewer}', 'role', 'viewer'))`, db);
    const read = await direct(h.manager, h.entity);
    expect(read.length, 'the control: the same member reads their other rows').toBeGreaterThan(0);
    expect(read.filter((r) => r.startsWith('member.invented'))).toEqual([]);
  });

  it('the migration fills the column of the rows written before it, and leaves a row it cannot read alone [red if: the backfill is dropped, or raises on a bad payload]', () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    const rows = must(`SELECT count(*) FROM public.notification WHERE kind LIKE 'member.%' AND payload ->> 'entity_id' = '${h.entity}'`, db).rows[0]![0]!;
    expect(Number(rows)).toBeGreaterThan(2);
    must(`UPDATE public.notification SET entity_id = NULL WHERE kind LIKE 'member.%' AND payload ->> 'entity_id' = '${h.entity}'`, db);
    must(`INSERT INTO public.notification (recipient_user_id, kind, payload) VALUES ('${h.owner}', 'member.joined', '{"entity_id": "not-a-uuid", "user_id": "x", "role": "viewer"}'),
      ('${h.owner}', 'member.joined', jsonb_build_object('entity_id', gen_random_uuid(), 'user_id', '${x.id}', 'role', 'viewer'))`, db);
    const file = readFileSync(new URL('../../packages/db/migrations/0071_seat_notice_rules.sql', import.meta.url), 'utf8');
    const part = /-- backfill:begin\n([\s\S]*?)-- backfill:end/.exec(file);
    expect(part, 'the migration marks its backfill').not.toBeNull();
    // As the tables' owner, which is who runs a migration: forced row security hides every row from it until the force is lifted.
    must(`BEGIN; SET LOCAL ROLE poly_owner;\n${part![1]!.replaceAll('--> statement-breakpoint', '')}\nCOMMIT;`, db);
    expect(must(`SELECT count(*) FILTER (WHERE entity_id = '${h.entity}'), count(*) FILTER (WHERE entity_id IS NULL) FROM public.notification WHERE kind LIKE 'member.%' AND payload ->> 'entity_id' = '${h.entity}'`, db).rows[0]).toEqual([rows, '0']);
    expect(must(`SELECT count(*) FROM public.notification WHERE kind = 'member.joined' AND recipient_user_id = '${h.owner}' AND entity_id IS NULL`, db).rows[0]![0]).toBe('2');
    expect(must(`SELECT string_agg(relforcerowsecurity::text, ',') FROM pg_class WHERE oid IN ('public.notification'::regclass, 'public.entity'::regclass)`, db).rows[0]![0], 'the force is back on, on both tables').toBe('true,true');
  });
});

describe('a removal line names a member who really was removed (POLY-305)', () => {
  it('a planted removal about a user who never held a seat is not read, beside a real one that is; nor is a planted access-ended line for such a user [red if: the reader takes the subject from the stored row alone]', async () => {
    const h = household(db);
    const x = named();
    const stranger = named();
    seat(db, h.entity, x.id, 'viewer');
    expect(await asOwner(h.owner, REMOVE, [h.entity, x.id])).toBe(1);
    const plant = (recipient: string, kind: string, user: string) =>
      must(`INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload) VALUES ('${h.entity}', '${recipient}', '${kind}', jsonb_build_object('entity_id', '${h.entity}', 'user_id', '${user}', 'role', 'viewer'))`, db);
    plant(h.manager, 'member.removed', stranger.id);
    plant(stranger.id, 'member.access_ended', stranger.id);
    expect((await seatNotices(h.manager)).filter((r) => r.kind === 'member_removed').map((r) => r.subject)).toEqual([x.name]);
    expect(await seatNotices(stranger.id)).toEqual([]);
    expect((await seatNotices(x.id)).map((r) => r.kind), 'the control: the one really removed').toEqual(['access_ended']);
  });

  it('a removal recorded for another entity does not vouch for this one [red if: the proof is not tied to the entity]', async () => {
    const h = household(db);
    const other = household(db);
    const x = named();
    seat(db, other.entity, x.id, 'viewer');
    expect(await asOwner(other.owner, REMOVE, [other.entity, x.id])).toBe(1);
    // Stamped with the moment of that other removal, so only the entity stands between this row and its proof.
    must(`INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload, created_at) SELECT '${h.entity}', '${h.manager}', 'member.removed', jsonb_build_object('entity_id', '${h.entity}', 'user_id', '${x.id}', 'role', 'viewer'), a.created_at
      FROM public.audit_event a WHERE a.entity_id = '${other.entity}' AND a.subject_user_id = '${x.id}' AND a.kind = 'membership.removed'`, db);
    expect(must(`SELECT count(*) FROM public.notification WHERE recipient_user_id = '${h.manager}' AND kind = 'member.removed' AND payload ->> 'user_id' = '${x.id}'`, db).rows[0]![0], 'the row was planted').toBe('1');
    expect((await seatNotices(h.manager)).filter((r) => r.kind === 'member_removed')).toEqual([]);
  });

  it('an audit row of another kind about the same user and entity does not vouch [red if: the proof takes any audit row the reader can see]', async () => {
    const h = household(db);
    const stranger = named();
    // The reader's owner can also read second-step audit rows: one of those, carrying this entity, is the nearest row that is not a removal.
    // One transaction, so both rows carry the same moment and only the kind stands between the notice and its proof.
    must(`BEGIN; INSERT INTO public.audit_event (entity_id, actor, kind, subject_user_id, payload) VALUES ('${h.entity}', 'operator', 'second_step.method_removed', '${stranger.id}', '{}'::jsonb);
      INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload) VALUES ('${h.entity}', '${h.manager}', 'member.removed', jsonb_build_object('entity_id', '${h.entity}', 'user_id', '${stranger.id}', 'role', 'viewer')); COMMIT;`, db);
    expect(must(`SELECT count(*) FROM public.notification n JOIN public.audit_event a ON a.created_at = n.created_at AND a.subject_user_id = '${stranger.id}' WHERE n.recipient_user_id = '${h.manager}' AND n.kind = 'member.removed'`, db).rows[0]![0], 'the two rows share their moment').toBe('1');
    expect((await seatNotices(h.manager)).filter((r) => r.kind === 'member_removed')).toEqual([]);
  });

  it('a removal vouches for its own line only: a later planted line about the same member is not read [red if: any past removal of that member is the proof]', async () => {
    const h = household(db);
    const x = named();
    seat(db, h.entity, x.id, 'viewer');
    expect(await asOwner(h.owner, REMOVE, [h.entity, x.id])).toBe(1);
    must(`INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload, created_at) VALUES ('${h.entity}', '${h.manager}', 'member.removed', jsonb_build_object('entity_id', '${h.entity}', 'user_id', '${x.id}', 'role', 'owner'), now() + interval '1 second')`, db);
    expect((await seatNotices(h.manager)).filter((r) => r.kind === 'member_removed').map((r) => `${r.subject}|${r.role}`)).toEqual([`${x.name}|viewer`]);
  });
});

describe('invitation lines keep their place (the Principal\'s ruling, 2026-12-29)', () => {
  it('three unread invitation lines under twenty-five newer seat lines are all still listed, last; once read, seat lines take their places [red if: one newest-twenty cap covers both kinds, or a read line keeps a place]', async () => {
    const h = household(db);
    const decliners = [h.viewer, named().id, named().id];
    for (const m of decliners.slice(1)) seat(db, h.entity, m, 'viewer');
    for (const m of decliners) {
      const o = await offered(db, h.owner, h.entity, m, 'manager');
      expect((await tryDecline(db, m, o.id)).refusal).toBeNull();
    }
    must(`UPDATE public.notification SET created_at = now() - interval '2 days' WHERE recipient_user_id = '${h.owner}' AND kind = 'invitation.declined'`, db);
    for (let i = 0; i < 25; i++) seat(db, h.entity, named().id, 'viewer');
    const first = (await read(h.owner)).map((r) => r.kind);
    expect(first).toHaveLength(20);
    expect(first.slice(0, 17).every((k) => k === 'member_joined'), 'seat lines fill the rest, newest first').toBe(true);
    expect(first.slice(17), 'the list is still in time order').toEqual(['offer_declined', 'offer_declined', 'offer_declined']);
    must(`UPDATE public.notification SET read_at = now() WHERE recipient_user_id = '${h.owner}' AND kind = 'invitation.declined'`, db);
    const then = (await read(h.owner)).map((r) => r.kind);
    expect([then.length, then.filter((k) => k === 'offer_declined').length]).toEqual([20, 0]);
  });
});

describe('two seat changes at once (POLY-305)', () => {
  it('a second seat waits for the first to commit, and the first member is told of the second [red if: the writer reads the seats without the entity\'s lock]', async () => {
    const h = household(db);
    const x = named();
    const y = named();
    const a = await open(db, { role: 'super' });
    const b = await open(db, { role: 'super' });
    try {
      await a.q(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ($1, $2, 'viewer')`, [h.entity, x.id]);
      const pid = await pidOf(b);
      const second = b.q(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ($1, $2, 'viewer')`, [h.entity, y.id]);
      await waitingOnLock(db, [pid]);
      expect(await a.commit()).toBeNull();
      await second;
      expect(await b.commit()).toBeNull();
    } finally { await a.end(); await b.end(); }
    expect((await about(x.id, y.name)).map((r) => r.kind)).toEqual(['member_joined']);
  });

  it('a removal by an owner waits for a seat that is not yet committed, and the one who joined is told of it [red if: the removal reads the seats before the seat it waits for is committed]', async () => {
    const h = household(db);
    const x = named();
    const a = await open(db, { role: 'super' });
    const b = await open(db, appSession(db, h.owner, { fresh: true }));
    try {
      await a.q(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ($1, $2, 'viewer')`, [h.entity, x.id]);
      const pid = await pidOf(b);
      const removal = b.q(REMOVE, [h.entity, h.viewer]);
      await waitingOnLock(db, [pid]);
      expect(await a.commit()).toBeNull();
      await removal;
      expect(await b.commit()).toBeNull();
    } finally { await a.end(); await b.end(); }
    expect((await seatNotices(x.id)).map((r) => r.kind)).toEqual(['member_removed']);
  });
});

describe('a member\'s own role change (the Principal\'s ruling, 2026-12-29)', () => {
  it('the line is gone once the member is locked, and once they are removed [red if: the own line skips the lock or the seat check]', async () => {
    const h = household(db);
    const m = named();
    seat(db, h.entity, m.id, 'manager');
    expect(await asOwner(h.owner, LOWER, [h.entity, m.id, 'viewer'])).toBe(1);
    expect(await own(m.id)).toHaveLength(1);
    lockOnly(db, m.id);
    expect(await own(m.id), 'locked').toEqual([]);
    const k = named();
    seat(db, h.entity, k.id, 'manager');
    expect(await asOwner(h.owner, LOWER, [h.entity, k.id, 'viewer'])).toBe(1);
    expect(await own(k.id)).toHaveLength(1);
    expect(await asOwner(h.owner, REMOVE, [h.entity, k.id])).toBe(1);
    expect(await own(k.id), 'removed').toEqual([]);
  });

  it('a planted own line with an old role outside the three is not read, beside a real one [red if: the old role is taken from the stored row unchecked]', async () => {
    const h = household(db);
    const m = named();
    seat(db, h.entity, m.id, 'manager');
    expect(await asOwner(h.owner, LOWER, [h.entity, m.id, 'viewer'])).toBe(1);
    must(`INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload) VALUES ('${h.entity}', '${m.id}', 'member.role_changed', jsonb_build_object('entity_id', '${h.entity}', 'user_id', '${m.id}', 'role', 'viewer', 'from_role', '<b>admin</b>'))`, db);
    expect((await own(m.id)).map((r: any) => r.from_role)).toEqual(['manager']);
  });

  it('a line about another member never carries an old role outside the three [red if: the reader returns the stored old role unchecked]', async () => {
    const h = household(db);
    const m = named();
    seat(db, h.entity, m.id, 'manager');
    must(`INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload) VALUES ('${h.entity}', '${h.manager}', 'member.role_changed', jsonb_build_object('entity_id', '${h.entity}', 'user_id', '${m.id}', 'role', 'viewer', 'from_role', '<b>admin</b>'))`, db);
    const rows = (await own(h.manager, 'member_role_changed')).filter((r: any) => r.subject === m.name);
    expect(rows.map((r: any) => r.from_role)).toEqual([null]);
  });
});

describe('what the reader may read of the audit trail (POLY-305)', () => {
  it('poly_govern reads audit rows of a removal and of the two second-step kinds, and no other kind [red if: the policy is wider than the proof needs]', () => {
    const got = must(`SELECT policyname, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'audit_event' AND 'poly_govern' = ANY (roles) AND cmd = 'SELECT' ORDER BY 1`, db).rows;
    expect(got.map((r) => r[0])).toEqual(['audit_event_removal_govern', 'audit_event_second_step_govern']);
    expect(got[0]![1]).toBe("(kind = 'membership.removed'::text)");
    const cols = must(`SELECT string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.column_privileges WHERE table_schema = 'public' AND table_name = 'audit_event' AND grantee = 'poly_govern' AND privilege_type = 'SELECT'`, db).rows[0]![0];
    expect(cols).toBe('actor,created_at,entity_id,kind,subject_user_id');
  });
});
