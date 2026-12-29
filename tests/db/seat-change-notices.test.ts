// POLY-303 (the Principal's rulings on POLY-198 and POLY-303, 2026-12-28): every seated member of an entity is told when a member
// joins it, changes role on it or is removed from it; the removed member is told only that their access ended. On a real database,
// read as poly_app through app.my_notices(). Titles end [red if: <mutation>].
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { business, committed, newUser, open, raise, seat } from './helpers/founder';
import { lockOnly } from './helpers/locked';
import { appSession, household, uncapInstanceMail } from './helpers/offers';
import { must } from './helpers/sql';

let db: string;
beforeAll(() => { db = cloneMigrated(); uncapInstanceMail(db); });

type Row = { kind: string; entity_id: string; entity_name: string; subject: string | null; role: string };
const read = async (user: string): Promise<Row[]> => {
  const c = await open(db, appSession(db, user, { fresh: false }));
  try { return (await c.q('SELECT kind, entity_id, entity_name, subject, role FROM app.my_notices()')).rows; } finally { await c.end(); }
};
const SEAT_KINDS = ['member_joined', 'member_role_changed', 'member_removed', 'access_ended'];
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

  it('a lowering by an owner: the other members read it; the owner who did it and the lowered member read none [red if: a lowering is silent, or the actor is told of their own act]', async () => {
    const h = household(db);
    const m = named();
    seat(db, h.entity, m.id, 'manager');
    expect(await asOwner(h.owner, LOWER, [h.entity, m.id, 'viewer'])).toBe(1);
    const changed = { kind: 'member_role_changed', entity_id: h.entity, entity_name: nameOf(h.entity), subject: m.name, role: 'viewer' };
    for (const who of [h.manager, h.viewer]) expect((await seatNotices(who)).filter((r) => r.kind === 'member_role_changed'), who).toEqual([changed]);
    for (const who of [h.owner, m.id]) expect((await seatNotices(who)).filter((r) => r.kind === 'member_role_changed'), who).toEqual([]);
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
      must(`INSERT INTO public.notification (recipient_user_id, kind, payload) VALUES ('${out}', '${kind}', jsonb_build_object('entity_id', '${h.entity}', 'user_id', '${x.id}', 'role', 'viewer'))`, db);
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
    const age = (days: string) => must(`UPDATE public.notification SET created_at = now() - interval '${days}' WHERE kind IN ('member.removed', 'member.access_ended') AND payload ->> 'entity_id' = '${h.entity}' AND payload ->> 'user_id' = '${x.id}'`, db);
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
      must(`INSERT INTO public.notification (recipient_user_id, kind, payload) VALUES ('${recipient}', '${kind}', jsonb_build_object('entity_id', '${h.entity}', 'user_id', '${user}', 'role', '${role}'))`, db);
    const kinds = async (user: string) => (await seatNotices(user)).filter((r) => r.entity_id === h.entity).map((r) => `${r.kind}|${r.subject}|${r.role}`).sort();
    const before = await kinds(h.manager);
    plant(h.manager, 'member.joined', x.id, 'admin');
    plant(h.manager, 'member.joined', h.manager);
    expect(await kinds(h.manager), 'a bad role, and a line about the reader').toEqual(before);
    plant(h.manager, 'member.role_changed', x.id, 'manager');
    expect(await kinds(h.manager), 'the control: a good row is read').toEqual([...before, `member_role_changed|${x.name}|manager`].sort());
    const out = named();
    plant(out.id, 'member.access_ended', x.id);
    expect(await kinds(out.id), 'access ended, about another user').toEqual([]);
    plant(out.id, 'member.access_ended', out.id);
    expect(await kinds(out.id), 'the control: their own').toEqual(['access_ended|null|viewer']);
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
