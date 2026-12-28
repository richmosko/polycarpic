// POLY-129 Part 1 (ruling process/cairn/reviews/POLY-129/ruling.md §R1, §R6; seceng-conditions.md S3-S6): app.my_entity_members(),
// the one definer of migration 0029. It is called as poly_app under a real session marker; superuser SQL builds fixtures only.
// Titles end [red if: <mutation>].
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { business, committed, newUser, open, raise, seat, stage } from './helpers/founder';
import { url } from './helpers/pg';
import { pgmod } from './helpers/second-step';
import { must } from './helpers/sql';

let db: string;
beforeAll(() => { db = cloneMigrated(); });

const CALL = 'SELECT * FROM app.my_entity_members()';
type Row = { entity_id: string; user_id: string; name: string; role: string; founder: boolean };
const as = (user: string, d = db) => ({ role: 'poly_app', user }) as const;
const members = (user: string, d = db): Promise<Row[]> => committed(d, as(user, d), async (q) => (await q(CALL)).rows as Row[]);
const of = async (user: string, entity: string) => (await members(user)).filter((r) => r.entity_id === entity);
const rename = (user: string, name: string) => must(`UPDATE public."user" SET name = E'${name}' WHERE id = '${user}'`, db);

/** A Business with a founder-owner (Oz), two managers, two viewers: enough to see order and visibility. */
function household() {
  const b = business(db);
  rename(b.owner, 'Oz');
  const make = (name: string, role: 'viewer' | 'manager') => {
    const id = newUser(db).id;
    rename(id, name);
    seat(db, b.entity, id, role);
    return id;
  };
  // Names are chosen so that name order and role order disagree.
  const vAnn = make('Ann', 'viewer');
  const vZoe = make('Zoe', 'viewer');
  const mMia = make('Mia', 'manager');
  const mBob = make('Bob', 'manager');
  return { ...b, vAnn, vZoe, mMia, mBob };
}
const row = (entity: string, user: string, name: string, role: string, founder = false): Row => ({ entity_id: entity, user_id: user, name, role, founder });

describe('who sees which rows (C1, S3)', () => {
  it('an owner, a manager and a viewer get every member, ordered by role rank then name, the founder flagged [red if: the order is by name alone, founder is not founding_owner_user_id, or a manager or a viewer is filtered to their own row]', async () => {
    const h = household();
    const want = [
      row(h.entity, h.owner, 'Oz', 'owner', true),
      row(h.entity, h.mBob, 'Bob', 'manager'), row(h.entity, h.mMia, 'Mia', 'manager'),
      row(h.entity, h.vAnn, 'Ann', 'viewer'), row(h.entity, h.vZoe, 'Zoe', 'viewer'),
    ];
    expect(await of(h.owner, h.entity)).toEqual(want);
    expect(await of(h.mMia, h.entity)).toEqual(want);
    expect(await of(h.vAnn, h.entity)).toEqual(want);
  });

  it('POLY-198: a viewer of one entity gets nothing of an entity they hold no seat on, and every member of each one they do [red if: the rows are scoped by role and not by the caller\'s own seats]', async () => {
    const h = household();
    const far = business(db);
    const near = business(db);
    seat(db, near.entity, h.vAnn, 'viewer');
    const got = await members(h.vAnn);
    expect(got.filter((r) => r.entity_id === far.entity)).toEqual([]);
    expect(got.filter((r) => r.entity_id === h.entity).length).toBe(5);
    expect(got.filter((r) => r.entity_id === near.entity).map((r) => r.user_id).sort()).toEqual([near.owner, h.vAnn].sort());
    expect((await members(far.owner)).filter((r) => r.entity_id !== far.entity)).toEqual([]);
  });

  it('a second owner is not the founder [red if: founder means "is an owner"]', async () => {
    const h = household();
    await raise(db, h.owner, h.entity, h.mMia);
    const got = await of(h.owner, h.entity);
    expect(got.filter((r) => r.role === 'owner').map((r) => [r.name, r.founder])).toEqual([['Mia', false], ['Oz', true]]);
  });

  it('another user\'s entity gives nothing [red if: the rows are not scoped to the marker user\'s memberships]', async () => {
    const h = household();
    const other = business(db);
    const got = await members(other.owner);
    expect(got.map((r) => r.entity_id)).toContain(other.entity);
    expect(got.filter((r) => r.entity_id === h.entity)).toEqual([]);
  });

  it('a purged entity gives nothing, and the caller\'s other entity is still listed [red if: purged_at is not tested]', async () => {
    const h = household();
    const kept = business(db);
    seat(db, kept.entity, h.owner, 'viewer');
    expect((await of(h.owner, h.entity)).length).toBe(5);
    must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL, self_user_id = NULL WHERE id = '${h.entity}'; COMMIT;`, db);
    expect(await of(h.owner, h.entity)).toEqual([]);
    expect((await of(h.owner, kept.entity)).map((r) => r.user_id).sort()).toEqual([kept.owner, h.owner].sort()); // POLY-198: a viewer there, so both seats
  });

  it('with no marker it returns nothing [red if: the definer lists anything for a transaction with no user]', async () => {
    household();
    const c = new pgmod.Client({ connectionString: url('poly_app', db) });
    await c.connect();
    try { expect((await c.query(CALL)).rows).toEqual([]); } finally { await c.end(); }
  });

  it('S3: on an entity where the caller is a manager or an owner, the rows are the ones RLS returns to poly_app for the same marker; where the caller is a viewer the definer gives every seated member and the table their own row alone; a non-member gets nothing from either [red if: the visibility test drifts from membership_select for a manager, or the table\'s own policy is opened to a viewer]', async () => {
    const h = household();
    const second = business(db);
    seat(db, second.entity, h.mMia, 'viewer');
    const outsider = newUser(db).id;
    for (const [who, user] of Object.entries({ viewer: h.vAnn, manager: h.mMia, owner: h.owner, nonMember: outsider, secondOwner: second.owner })) {
      const both = await committed(db, as(user), async (q) => ({
        definer: (await q(`SELECT entity_id, user_id, role FROM app.my_entity_members() ORDER BY 1, 2`)).rows,
        rls: (await q(`SELECT entity_id, user_id, role FROM public.membership ORDER BY 1, 2`)).rows,
      }));
      // Where the caller is only a viewer: Ann on the household, Mia on the second Business.
      const viewerOn = who === 'viewer' ? h.entity : who === 'manager' ? second.entity : null;
      const seats = viewerOn === h.entity ? 5 : 2;
      const on = (rows: any[], e: string | null, same: boolean) => rows.filter((r) => (r.entity_id === e) === same);
      expect(on(both.definer, viewerOn, false), who).toEqual(on(both.rls, viewerOn, false));
      if (viewerOn) {
        expect(on(both.rls, viewerOn, true), who).toEqual([{ entity_id: viewerOn, user_id: user, role: 'viewer' }]);
        const seated: [string, string][] = viewerOn === h.entity
          ? [[h.owner, 'owner'], [h.mBob, 'manager'], [h.mMia, 'manager'], [h.vAnn, 'viewer'], [h.vZoe, 'viewer']]
          : [[second.owner, 'owner'], [h.mMia, 'viewer']];
        expect(seated.length, who).toBe(seats);
        expect(on(both.definer, viewerOn, true), who).toEqual(seated.map(([user_id, role]) => ({ entity_id: viewerOn, user_id, role })).sort((x, y) => x.user_id.localeCompare(y.user_id)));
      }
      if (who !== 'nonMember') expect(both.rls.length, who).toBeGreaterThan(0);
      else expect(both.definer, who).toEqual([]);
    }
  });

  it('S3: the test is app.has_role itself, not a copy: with has_role answering false, an owner sees only their own row [red if: the definer re-implements the role test on its own join]', async () => {
    const d = cloneMigrated();
    const b = business(d);
    const m = newUser(d).id;
    seat(d, b.entity, m, 'viewer');
    expect((await members(b.owner, d)).length).toBe(2);
    must(`CREATE OR REPLACE FUNCTION app.has_role(uuid, text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT false $$`, d);
    expect((await members(b.owner, d)).map((r) => r.user_id)).toEqual([b.owner]);
    expect((await members(m, d)).map((r) => r.user_id)).toEqual([m]);
  });
});

describe('what a row says (S4, S5)', () => {
  it('S4: the columns are exactly entity_id, user_id, name, role, founder [red if: a column is added, such as an address, a sign-in method or a second-step state]', async () => {
    const b = business(db);
    const c = await open(db, as(b.owner));
    try {
      const r = await c.q(CALL);
      expect(r.fields.map((f: { name: string }) => f.name)).toEqual(['entity_id', 'user_id', 'name', 'role', 'founder']);
    } finally { await c.end(); }
  });

  const nameOf = async (stored: string) => {
    const b = business(db);
    rename(b.owner, stored);
    return (await of(b.owner, b.entity))[0]!.name;
  };

  it('control characters are removed from a name [red if: the strip is missing]', async () => {
    expect(await nameOf('A\\nB\\rC\\tD\\x01E\\x7fF')).toBe('ABCDEF');
  });

  const BIDI = [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069].map((n) => n.toString(16).toUpperCase());
  it.each(BIDI)('S5: the bidi control U+%s is removed from a name [red if: only [[:cntrl:]] is stripped]', async (hex) => {
    expect(await nameOf(`Jo\\u${hex}Lee`)).toBe('JoLee');
  });

  it('ordinary non-ASCII text is kept [red if: the strip removes more than control characters]', async () => {
    expect(await nameOf('Zo\\u00EB \\u05D0 \\u6771')).toBe('Zo\u00eb \u05d0 \u6771');
  });

  it('a name is capped at 80 characters after the strip [red if: the cap is missing, or applied before the strip]', async () => {
    expect(await nameOf(`\\u202E${'n'.repeat(200)}`)).toBe('n'.repeat(80));
  });
});

describe('S6 the catalog (R1, R6)', () => {
  const SIG = 'app.my_entity_members()';
  it('owner poly_authz, SECURITY DEFINER, STABLE, search_path empty, and the declared result [red if: another owner, an invoker, a volatile function, or a settable search_path]', () => {
    const r = must(`SELECT pg_get_userbyid(p.proowner), p.prosecdef::text, p.provolatile::text, array_to_string(p.proconfig, ','), pg_get_function_result(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure('${SIG}')`, db).rows;
    expect(r).toEqual([['poly_authz', 'true', 's', 'search_path=""', 'TABLE(entity_id uuid, user_id uuid, name text, role text, founder boolean)']]);
  });

  it('EXECUTE belongs to its owner and poly_app alone: no PUBLIC [red if: the REVOKE FROM PUBLIC is missing, or another role is granted]', () => {
    const r = must(`SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure('${SIG}') AND a.privilege_type = 'EXECUTE' ORDER BY 1`, db).rows.map((x) => x[0]);
    expect(r).toEqual(['poly_app', 'poly_authz']);
  });

  it('poly_worker is refused by name: 42501 permission denied for function my_entity_members; poly_app is not [red if: another login role can execute it]', async () => {
    const c = new pgmod.Client({ connectionString: url('poly_worker', db) });
    await c.connect();
    try {
      await expect(c.query(CALL)).rejects.toMatchObject({ code: '42501', message: 'permission denied for function my_entity_members' });
    } finally { await c.end(); }
    const b = business(db);
    expect((await stage(db, as(b.owner), (q) => q(CALL))).at).toBe('none');
  });

  it('poly_app still has no read on public."user" [red if: the migration grants poly_app a read of names]', async () => {
    const b = business(db);
    const got = await stage(db, as(b.owner), (q) => q('SELECT name FROM public."user"'));
    expect({ at: got.at, code: got.refusal?.code, message: got.refusal?.message }).toEqual({ at: 'statement', code: '42501', message: 'permission denied for table user' });
  });
});
