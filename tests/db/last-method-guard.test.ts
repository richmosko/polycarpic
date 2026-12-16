// POLY-150 (seceng, review record 93c67eaa): the last-method guard on BOTH method tables, with the guard's OWN code and message. Since POLY-89 every passkey delete
// failed with 42703 and tests that only checked "it fails" passed it as the right failure. Each refusal here asserts SQLSTATE and message, reads the row back
// unchanged, and every refusal has a positive case beside it. Real Postgres; SQL as poly_auth under a session marker (the route-free floor).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PW, boot, post, teardown, type Env } from './helpers/auth';
import { enrolTotp } from './helpers/auth-service';
import { sessionWithHandle } from './helpers/handle';
import { codeOf, fails, fixture, msgOf } from './helpers/second-step';
import { must } from './helpers/sql';
import { softAuthenticator } from './helpers/webauthn';

vi.mock('../../packages/tenancy/src/index.ts', async (o) => (await import('./helpers/auth')).claimFactory(o as any));

let e: Env;
let fx: ReturnType<typeof fixture>;
let seq = 0;
beforeAll(async () => { e = await boot(); fx = fixture(e.db, 153); });
afterAll(() => teardown(e));

const LAST = '42501|second_step_required';
const STALE = '42501|step_up_required';
const ONLY_OWN = '42501|a second step is removed by its own user';
const sig = (x: any) => `${codeOf(x)}|${msgOf(x)}`;
const count = (sql: string) => e.count(sql);

/** Seats `uid` with `role` on a fresh shared entity of an enrolled owner; returns the entity id. */
async function seatOnShared(uid: string, role: 'manager' | 'viewer'): Promise<string> {
  const owner = await fx.user({ enrolled: true });
  const name = `LM-${++seq}-${owner.id}`;
  // POLY-209: bare keeps this fixture's chart as before 0060
  await fx.committed('poly_app', owner.id, null, (q) => q(`INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), $1, 'business_pass_through', 'bare')`, [name]));
  const ent = must(`SELECT id FROM public.entity WHERE name = '${name}'`, e.db).rows[0]![0]!;
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${ent}', '${uid}', '${role}')`, e.db);
  return ent;
}

/** A user with the methods given, second_step_at set by the database's own sync triggers; `manager` seats them on a shared entity (so a method is needed). */
async function user(o: { totp?: boolean; passkeys?: number; manager?: boolean }) {
  const u = await fx.user({ enrolled: !!o.totp });
  const ids: string[] = [];
  for (let i = 0; i < (o.passkeys ?? 0); i++) {
    const k = softAuthenticator();
    ids.push(must(`INSERT INTO public.passkey (public_key, user_id, credential_id, counter, device_type, backed_up, transports) VALUES ('${k.publicKey}', '${u.id}', 'lm-${++seq}-${k.credentialId}', 0, 'singleDevice', false, 'internal') RETURNING id`, e.db).rows[0]![0]!);
  }
  if (o.manager) await seatOnShared(u.id, 'manager');
  return { ...u, passkeyIds: ids };
}
const session = (uid: string, fresh: boolean) => sessionWithHandle(e.db, uid, fresh ? { fresh: true } : {}).id;
const del = (uid: string, sid: string, sql: string, values: unknown[]) => fails(fx.committed('poly_auth', uid, sid, (q) => q(sql, values)));
const refused = async (uid: string, sid: string, sql: string, values: unknown[], snap: string) => {
  const before = count(snap);
  const x = await del(uid, sid, sql, values);
  expect(x, 'the statement must be refused').not.toBeNull();
  expect(count(snap), 'and change nothing').toBe(before);
  return sig(x);
};

describe('the last method is refused with the guard\'s own code, on each table', () => {
  it('a manager\'s only verified TOTP: 42501 second_step_required, with a fresh step-up [red if: the guard is absent, or fails for another reason]', async () => {
    const u = await user({ totp: true, manager: true });
    const s = session(u.id, true);
    expect(await refused(u.id, s, 'DELETE FROM public.two_factor WHERE user_id = $1', [u.id], `SELECT 1 FROM public.two_factor WHERE user_id = '${u.id}'`)).toBe(LAST);
  });
  it('a manager\'s only passkey (no TOTP): the same refusal on the passkey table [red if: the passkey table\'s delete guard is broken (42703) or absent]', async () => {
    const u = await user({ passkeys: 1, manager: true });
    const s = session(u.id, true);
    expect(await refused(u.id, s, 'DELETE FROM public.passkey WHERE id = $1', [u.passkeyIds[0]], `SELECT 1 FROM public.passkey WHERE user_id = '${u.id}'`)).toBe(LAST);
  });
  it('without a fresh step-up the refusal is step_up_required, on both tables [red if: a stale session can remove a method]', async () => {
    const u = await user({ totp: true, passkeys: 1, manager: true });
    const s = session(u.id, false);
    expect(await refused(u.id, s, 'DELETE FROM public.passkey WHERE id = $1', [u.passkeyIds[0]], `SELECT 1 FROM public.passkey WHERE user_id = '${u.id}'`)).toBe(STALE);
    expect(await refused(u.id, s, 'DELETE FROM public.two_factor WHERE user_id = $1', [u.id], `SELECT 1 FROM public.two_factor WHERE user_id = '${u.id}'`)).toBe(STALE);
  });
  it('another user\'s passkey cannot be deleted: 42501 "removed by its own user" [red if: the ownership floor is missing]', async () => {
    const victim = await user({ totp: true, passkeys: 1 });
    const attacker = await user({ totp: true });
    const s = session(attacker.id, true);
    expect(await refused(attacker.id, s, 'DELETE FROM public.passkey WHERE id = $1', [victim.passkeyIds[0]], `SELECT 1 FROM public.passkey WHERE user_id = '${victim.id}'`)).toBe(ONLY_OWN);
  });
});

// POLY-169 V4 (seceng conditions §4): the same guard for a viewer on someone else's entity. A refusal keeps the row and writes no audit row
// and no outbox row.
describe('POLY-169 V4: a viewer cannot remove their last second-step method', () => {
  const traces = (uid: string) => [count(`SELECT 1 FROM public.audit_event WHERE subject_user_id = '${uid}'`), count(`SELECT 1 FROM app.mail_outbox WHERE user_id = '${uid}'`)];
  async function viewer(o: { totp?: boolean; passkeys?: number }) {
    const u = await user(o);
    const ent = await seatOnShared(u.id, 'viewer');
    return { ...u, ent };
  }
  const passkeyRows = (uid: string) => `SELECT 1 FROM public.passkey WHERE user_id = '${uid}'`;
  const totpRows = (uid: string) => `SELECT 1 FROM public.two_factor WHERE user_id = '${uid}'`;
  const delPasskey = 'DELETE FROM public.passkey WHERE id = $1';
  const delTotp = 'DELETE FROM public.two_factor WHERE user_id = $1';

  it('V4 [red]: the only passkey, with a fresh step-up: 42501 second_step_required, the row kept, no audit and no outbox row [red if: second_step_needed() leaves viewers out]', async () => {
    const u = await viewer({ passkeys: 1 });
    const before = traces(u.id);
    expect(await refused(u.id, session(u.id, true), delPasskey, [u.passkeyIds[0]], passkeyRows(u.id))).toBe(LAST);
    expect(traces(u.id)).toEqual(before);
  });
  it('V4 [red]: the only authenticator app, the same [red if: only the passkey table is guarded]', async () => {
    const u = await viewer({ totp: true });
    const before = traces(u.id);
    expect(await refused(u.id, session(u.id, true), delTotp, [u.id], totpRows(u.id))).toBe(LAST);
    expect(traces(u.id)).toEqual(before);
  });
  it('V4: with two working methods one can be removed, and then [red] the one that remains cannot [red if: every viewer removal is refused, or the second one passes]', async () => {
    const u = await viewer({ totp: true, passkeys: 1 });
    const s = session(u.id, true);
    expect(await del(u.id, s, delPasskey, [u.passkeyIds[0]])).toBeNull();
    expect(count(passkeyRows(u.id))).toBe(0);
    expect(await refused(u.id, s, delTotp, [u.id], totpRows(u.id))).toBe(LAST);
  });
  it('V4 [red]: a held passkey is not a working method: beside it the authenticator app is still the last [red if: a held method counts]', async () => {
    const u = await viewer({ totp: true, passkeys: 1 });
    must(`INSERT INTO app.method_hold (user_id, method, passkey_id, usable_at, mail_id) VALUES ('${u.id}', 'passkey', '${u.passkeyIds[0]}', now() + interval '24 hours', gen_random_uuid())`, e.db);
    expect(await refused(u.id, session(u.id, true), delTotp, [u.id], totpRows(u.id))).toBe(LAST);
  });
  it("V4: once the viewer's last shared membership is removed they can remove their last method [red if: the refusal outlives the membership]", async () => {
    const u = await viewer({ passkeys: 1 });
    must(`DELETE FROM public.membership WHERE entity_id = '${u.ent}' AND user_id = '${u.id}'`, e.db);
    expect(await del(u.id, session(u.id, true), delPasskey, [u.passkeyIds[0]])).toBeNull();
    expect(count(passkeyRows(u.id))).toBe(0);
  });
  it("V4 [red]: /two-factor/disable by a viewer is refused as a manager's is (same status and body), the factor kept, no audit and no outbox row [red if: the route succeeds for a viewer]", async () => {
    const mails: { email: string; code: string }[] = [];
    const auth = await e.A.createAuth({ ...e.optionsOf('real-domain', { sendSecondStepCode: async (m: any) => { mails.push({ email: String(m.email), code: Object.values(m).find((v) => typeof v === 'string' && /^\d{6}$/.test(v as string)) as string }); } }), rateLimit: { enabled: false } });
    const disable = async (role: 'manager' | 'viewer') => {
      const u = e.seedUser();
      const { cookie } = await enrolTotp(e, auth, u, mails);
      await seatOnShared(u.id, role);
      const before = traces(u.id);
      let status: number | string;
      let body = '';
      try {
        const r = await e.handle(post('/two-factor/disable', { password: PW }, cookie), auth);
        status = r.status;
        body = await r.text();
      } catch (x) { status = `threw ${sig(x)}`; }
      return { status, body, kept: count(totpRows(u.id)), traces: [before, traces(u.id)] };
    };
    const viewerAnswer = await disable('viewer');
    expect(viewerAnswer.status, 'the viewer is refused').not.toBe(200);
    expect(viewerAnswer.kept).toBe(1);
    expect(viewerAnswer.traces[1]).toEqual(viewerAnswer.traces[0]);
    const managerAnswer = await disable('manager');
    expect(managerAnswer.status, 'control: the manager is refused today').not.toBe(200);
    expect([viewerAnswer.status, viewerAnswer.body]).toEqual([managerAnswer.status, managerAnswer.body]);
    console.log(`POLY-169 V4 route refusal: ${managerAnswer.status} ${managerAnswer.body}`);
  });
});

describe('and the positive cases: a method that is not the last is removed after a fresh step-up', () => {
  it('a viewer deletes their own passkey (TOTP remains); the row is gone and the user is still enrolled [red if: every passkey delete fails, as it did from POLY-89]', async () => {
    const u = await user({ totp: true, passkeys: 1 });
    const s = session(u.id, true);
    expect(await del(u.id, s, 'DELETE FROM public.passkey WHERE id = $1', [u.passkeyIds[0]])).toBeNull();
    expect(count(`SELECT 1 FROM public.passkey WHERE user_id = '${u.id}'`)).toBe(0);
    expect(must(`SELECT second_step_at IS NOT NULL FROM public."user" WHERE id = '${u.id}'`, e.db).rows[0]![0]).toBe('t');
  });
  it('a manager deletes one of two methods (the passkey), then the TOTP that remains is the last and is refused (removing a TOTP with a passkey left is the /two-factor/disable route, covered in method-audit.test.ts) [red if: the last method can go, or the first removal fails]', async () => {
    const a = await user({ totp: true, passkeys: 1, manager: true });
    const sa = session(a.id, true);
    expect(await del(a.id, sa, 'DELETE FROM public.passkey WHERE id = $1', [a.passkeyIds[0]])).toBeNull();
    expect(await refused(a.id, sa, 'DELETE FROM public.two_factor WHERE user_id = $1', [a.id], `SELECT 1 FROM public.two_factor WHERE user_id = '${a.id}'`)).toBe(LAST);
  });
  it('an unverified two_factor row is not a method: it can be deleted with no step-up and nothing is refused [red if: an unverified row is guarded like a method]', async () => {
    const u = await fx.user({});
    must(`INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${u.id}', false)`, e.db);
    const s = session(u.id, false);
    const x = await del(u.id, s, 'DELETE FROM public.two_factor WHERE user_id = $1', [u.id]);
    expect(x === null ? 'deleted' : sig(x), 'an unverified row, deleted by its own user').toBe('deleted');
  });
});

// POLY-129 S12 (a pin, not [red]: the guard already keys on self_user_id): a Person the user created has no self_user_id, so holding
// it is a role beyond their own unshared Person, and the last method stays.
describe('POLY-129 S12: the owner of a created Person cannot remove their last method', () => {
  const rows = (uid: string) => `SELECT 1 FROM public.two_factor WHERE user_id = '${uid}'`;
  const delTotp = 'DELETE FROM public.two_factor WHERE user_id = $1';

  it('with their own Person only, the last method goes; with a created Person too, it is refused 42501 second_step_required [red if: the guard exempts every Person type, or every entity the user founded]', async () => {
    const free = await user({ totp: true });
    // removing the authenticator app also clears the flag, in the same transaction (app.two_factor_consistent, deferred)
    const off = await fails(fx.committed('poly_auth', free.id, session(free.id, true), async (q) => { await q(delTotp, [free.id]); await q('SELECT app.set_two_factor_enabled($1)', [false]); }));
    expect(off, 'positive: own Person only').toBeNull();
    expect(count(rows(free.id))).toBe(0);

    const u = await user({ totp: true });
    await fx.committed('poly_app', u.id, null, (q) => q(`INSERT INTO public.entity (type_id, name, tax_classification) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'person'), $1, 'individual')`, [`Created ${u.id}`]));
    expect(count(`SELECT 1 FROM public.entity WHERE name = 'Created ${u.id}' AND self_user_id IS NULL AND founding_owner_user_id = '${u.id}'`)).toBe(1);
    expect(await refused(u.id, session(u.id, true), delTotp, [u.id], rows(u.id))).toBe(LAST);
  });
});
