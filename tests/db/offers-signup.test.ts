// POLY-174 (ruling process/cairn/reviews/POLY-174/ruling.md R1, R1.2, §UX, R8; seceng-conditions.md §2, §7; seceng-ruling-review.md
// O4, O5): the sign-in service and the worker against a real database. Sign-up claims and never consents or seats; the worker mints
// the token at send time; the new-account cap holds on every path that creates an account; an ordinary sign-in is not Confirm it's
// you. Every refusal has a positive case. Titles end [red if: <mutation>].
import { createHash } from 'node:crypto';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PW, boot, jar, post, teardown, type Env } from './helpers/auth';
import { tx } from './helpers/auth-tx';
import { businessOf, enrol as enrolAsFixture, expectAt, newUser } from './helpers/founder';
import { ENTER_SESSION, handleOf } from './helpers/handle';
import { newToken, tokenHash } from './helpers/invitation';
import { enrol as enrolOverHttp, lastTo, mailAuth, memMailer, type Mem, type Sent } from './helpers/mail';
import { OPEN, accept, address, household, issue, liveRow, notices, offered, ownerList, sent, state, tryAccept, tryWithdraw, uncapInstanceMail, ACCEPT_OFFER } from './helpers/offers';
import { callback, installIdp, providerAuth, start, userIds } from './helpers/providers';
import { codeOf, fails, msgOf, pgmod } from './helpers/second-step';
import { url } from './helpers/pg';
import { must } from './helpers/sql';

// the services' JSON log lines, collected (pino writes to the descriptor, not process.stdout.write)
const sunk = vi.hoisted(() => ({ lines: [] as string[] }));
vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m = (await orig()) as any;
  return { ...m, createLogger: (o: any) => m.createLogger({ ...o, stream: new Writable({ write(c, _e, cb) { sunk.lines.push(String(c)); cb(); } }) }) };
});

const idp = installIdp(); // before boot(): the R8 harness rule
const ORIGIN = 'https://app.qa.test';
let e: Env;
let auth: any;
let social: any;
beforeAll(async () => {
  e = await boot();
  uncapInstanceMail(e.db);
  auth = await e.mk();
  social = await providerAuth(e);
});
afterAll(() => teardown(e));

const signUp = (email: string, invitationToken: string, a = auth) =>
  e.handle(post('/sign-up/email', { email, password: PW, name: 'Invited', invitationToken }, '', { 'x-forwarded-for': '203.0.113.9' }), a);
const uidOf = (email: string): string => userIds(e.db, email)[0] ?? '';
const role = (entity: string, user: string): string => must(`SELECT role FROM public.membership WHERE entity_id = '${entity}' AND user_id = '${user}'`, e.db).rows[0]?.[0] ?? '';
const col = (id: string, c: string): string => must(`SELECT coalesce(${c}::text, '') FROM public.invitation WHERE id = '${id}'`, e.db).rows[0]![0]!;
const hashOfRow = (id: string): string => must(`SELECT coalesce(encode(token_hash, 'hex'), '') FROM public.invitation WHERE id = '${id}'`, e.db).rows[0]![0]!;
const mailRow = (id: string) => must(`SELECT id, kind, payload::text, coalesce(sent_at::text, ''), attempts, coalesce(last_status::text, '') FROM app.mail_outbox WHERE payload->>'invitation_id' = '${id}' ORDER BY created_at`, e.db).rows;
const TOKEN_SHAPED = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/;

const drain = async (mailer: Mem) => ((await import('../../apps/worker/src/jobs/mail.ts')) as any).drainMail({ mailer, origin: ORIGIN, limit: 500 });
/** The one link of a mail; fails when there is none or more than one. */
function linkIn(m: Sent): URL {
  const links = m.text.match(/https?:\/\/\S+/g) ?? [];
  expect(links, m.text).toHaveLength(1);
  return new URL(links[0]!);
}
const tokenIn = (m: Sent): string => linkIn(m).searchParams.get('token')!;
/** A send the worker has mailed, and the token of its link. */
async function mailed(by: string, entity: string, email: string, r = 'viewer') {
  const id = await issue(e.db, by, entity, email, r);
  const mm = memMailer();
  await drain(mm);
  const mail = lastTo(mm, email);
  expect(mail, 'the worker mailed it').toBeDefined();
  return { id, mail: mail!, token: tokenIn(mail!) };
}
/** poly_worker calls the arming definer, its exact statement (arm_hold_cancel's guard). */
const armCall = (mail: string, hash: Buffer, role_ = 'poly_worker', db = e.db) => tx(db, role_, (q) => q('SELECT app.arm_invitation($1, $2)', [mail, hash]), true);

describe('R1.2, SC C2.5: the worker mints the token at send time', () => {
  it('SC 7.17: before the drain the row has no hash, is not claimable and no row anywhere holds a token; after it the mail has exactly one link, <origin>/invitation?token=, and the row holds only its sha256 [red if: the token is minted at issue, put in the payload, or stored in clear]', async () => {
    const h = household(e.db);
    const email = address();
    const id = await issue(e.db, h.owner, h.entity, email);
    expect(hashOfRow(id)).toBe('');
    const dump = () => must(`SELECT (SELECT string_agg(i::text, ' ') FROM public.invitation i WHERE i.id = '${id}'), (SELECT string_agg(o::text, ' ') FROM app.mail_outbox o WHERE o.payload->>'invitation_id' = '${id}'), (SELECT coalesce(string_agg(a::text, ' '), '') FROM public.audit_event a WHERE a.entity_id = '${h.entity}')`, e.db).rows[0]!.join(' ');
    expect(dump()).not.toMatch(TOKEN_SHAPED);
    sunk.lines.length = 0;
    const consoled: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a: unknown[]) => { consoled.push(a.map(String).join(' ')); }));
    const outs = ([process.stdout, process.stderr] as const).map((s) => vi.spyOn(s, 'write').mockImplementation(((c: unknown) => { consoled.push(String(c)); return true; }) as never));
    const mm = memMailer();
    try { await drain(mm); } finally { for (const s of [...spies, ...outs]) s.mockRestore(); }
    const mail = lastTo(mm, email)!;
    const link = linkIn(mail);
    expect([link.origin, link.pathname, [...link.searchParams.keys()], link.hash]).toEqual([ORIGIN, '/invitation', ['token'], '']);
    const token = link.searchParams.get('token')!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashOfRow(id)).toBe(tokenHash(token).toString('hex'));
    expect(mailRow(id)[0]![3], 'sent').not.toBe('');
    expect(dump()).not.toContain(token);
    expect(dump()).not.toMatch(TOKEN_SHAPED);
    expect([...sunk.lines, ...consoled].join('\n'), 'no log line carries the token').not.toContain(token);
    expect(liveRow(e.db, token)).toBe(true);
  });

  it('the two mails carry the wording\'s subjects, each with its one link; a role offer says Open the offer [red if: an offer is mailed as an invitation, or a second link is added]', async () => {
    const h = household(e.db);
    must(`UPDATE public."user" SET name = 'Rich Mosko' WHERE id = '${h.owner}'`, e.db);
    must(`UPDATE public.entity SET name = 'Family Trust' WHERE id = '${h.entity}'`, e.db);
    const a = await mailed(h.owner, h.entity, address(), 'viewer');
    expect(a.mail.subject).toBe('Rich Mosko invited you to Family Trust on Polycarpic');
    expect(a.mail.text).toContain('Rich Mosko invited you to see Family Trust on Polycarpic as a viewer.');
    const o = await offered(e.db, h.owner, h.entity, h.viewer, 'manager');
    const mm = memMailer();
    await drain(mm);
    const to = must(`SELECT email FROM public."user" WHERE id = '${h.viewer}'`, e.db).rows[0]![0]!;
    const mail = lastTo(mm, to)!;
    expect(mail.subject).toBe('Rich Mosko offered you the manager role on Family Trust');
    expect(mail.text).toContain('Rich Mosko offered you the manager role on Family Trust, where you’re a viewer now.');
    expect(hashOfRow(o.id), 'the worker\'s own token replaced the fixture\'s').toBe(tokenHash(tokenIn(mail)).toString('hex'));
  });

  // seceng M1 (C8, C9): both names are the inviter's to choose, and mail clients turn link-shaped text into links.
  const LINKISH: [string, string][] = [
    ['a scheme', 'Pay at https://evil.example/now'],
    ['another scheme', 'see ftp://evil'],
    ['www.', 'Visit www.evil'],
    ['an address', 'pay@evil.example'],
    ['a bare @', 'Pay @evil'],
    ['a bare domain', 'evil.example'],
    ['a deeper domain in a sentence', 'Go to a.b.co today'],
    ['a domain split by a stripped control', 'evil.\u0007example'],
    ['a domain split by a stripped bidirectional mark', 'evil\u202E.example'],
  ];
  it.each(LINKISH)('M1: with %s as the inviter\'s name and as the entity\'s, each mail has exactly our one link, no @ and nothing else domain-shaped [red if: a name reaches the mail as text a client links]', async (_what, bad) => {
    const h = household(e.db);
    const lit = `E'${bad.replace('\u0007', '\\u0007').replace('\u202E', '\\u202E')}'`;
    must(`UPDATE public."user" SET name = ${lit} WHERE id = '${h.owner}'`, e.db);
    must(`UPDATE public.entity SET name = ${lit} WHERE id = '${h.entity}'`, e.db);
    const invited = address();
    await issue(e.db, h.owner, h.entity, invited);
    await offered(e.db, h.owner, h.entity, h.viewer, 'manager');
    const mm = memMailer();
    await drain(mm);
    const member = must(`SELECT email FROM public."user" WHERE id = '${h.viewer}'`, e.db).rows[0]![0]!;
    for (const to of [invited, member]) {
      const mail = lastTo(mm, to)!;
      expect(mail, to).toBeDefined();
      const link = linkIn(mail);
      expect(link.origin).toBe(ORIGIN);
      for (const part of [mail.subject, mail.text.replace(link.href, '')]) {
        expect(part).not.toContain('@');
        expect(part).not.toMatch(/:\/\/|www\./i);
        expect(part).not.toMatch(/[a-z0-9-]\.[a-z]{2,}/i);
      }
    }
    expect(lastTo(mm, invited)!.subject).toBe('Someone invited you to an entity on Polycarpic');
    expect(lastTo(mm, member)!.subject).toBe('Someone offered you the manager role on an entity');
    for (const to of [invited, member]) expect(lastTo(mm, to)!.text).toContain('A name was left out of this email to keep it safe.');
  });

  it('M1: each name is replaced on its own: a link-shaped inviter leaves the entity\'s name, and the other way round [red if: one bad name drops both, or only one of the two is checked]', async () => {
    const h = household(e.db);
    const named = async (inviter: string, entity: string) => {
      must(`UPDATE public."user" SET name = '${inviter}' WHERE id = '${h.owner}'`, e.db);
      must(`UPDATE public.entity SET name = '${entity}' WHERE id = '${h.entity}'`, e.db);
      return (await mailed(h.owner, h.entity, address())).mail.subject;
    };
    expect(await named('evil.example', 'Family Trust')).toBe('Someone invited you to Family Trust on Polycarpic');
    expect(await named('Rich Mosko', 'www.evil')).toBe('Rich Mosko invited you to an entity on Polycarpic');
  });

  it('M1 positive: ordinary names with initials and full stops reach the mail as typed [red if: every name with a dot is replaced]', async () => {
    const h = household(e.db);
    must(`UPDATE public."user" SET name = 'J. R. Smith Jr.' WHERE id = '${h.owner}'`, e.db);
    must(`UPDATE public.entity SET name = 'St. John Trust No. 2' WHERE id = '${h.entity}'`, e.db);
    const m = await mailed(h.owner, h.entity, address());
    expect(m.mail.subject).toBe('J. R. Smith Jr. invited you to St. John Trust No. 2 on Polycarpic');
    expect(m.mail.text).not.toContain('A name was left out');
  });

  it('a failed send is retried with a new token: the second link works and the first never does [red if: the retry reuses the token, or the first hash stays]', async () => {
    const h = household(e.db);
    const email = address();
    const id = await issue(e.db, h.owner, h.entity, email);
    const tried: Sent[] = [];
    await drain({ sent: [], fail: false, async send(m) { if (m.to === email) { tried.push(m); throw Object.assign(new Error('mail failed'), { name: 'MailError', status: 502 }); } } } as Mem);
    expect(tried).toHaveLength(1);
    expect(mailRow(id)[0]![3], 'unsent').toBe('');
    const first = tokenIn(tried[0]!);
    must(`UPDATE app.mail_outbox SET claimed_at = now() - interval '6 minutes' WHERE payload->>'invitation_id' = '${id}'`, e.db);
    const mm = memMailer();
    await drain(mm);
    const second = tokenIn(lastTo(mm, email)!);
    expect(second).not.toBe(first);
    expect(hashOfRow(id)).toBe(tokenHash(second).toString('hex'));
    expect([liveRow(e.db, first), liveRow(e.db, second)]).toEqual([false, true]);
  });

  it('R8.11: after app.mail_sent the arming definer is refused 42501 and the hash is frozen; on an unsent row the same call arms [red if: a sent link can be swapped for another]', async () => {
    const h = household(e.db);
    const m = await mailed(h.owner, h.entity, address());
    const before = hashOfRow(m.id);
    const late = await fails(armCall(mailRow(m.id)[0]![0]!, tokenHash(newToken())));
    expect(late, 'refused').not.toBeNull();
    // the definer's own refusal; behind it invitation_set_once refuses the same write (offers.test.ts pins that one)
    expect([codeOf(late), msgOf(late)]).toEqual(['42501', 'invitation_mail_sent']);
    expect(hashOfRow(m.id)).toBe(before);
    const id = await issue(e.db, h.owner, h.entity, address());
    const hash = tokenHash(newToken());
    await armCall(mailRow(id)[0]![0]!, hash);
    expect(hashOfRow(id)).toBe(hash.toString('hex'));
    must(`DELETE FROM app.mail_outbox WHERE payload->>'invitation_id' = '${id}'`, e.db);
  });

  it('arm_invitation takes the worker\'s exact statement only, and only from poly_worker [red if: it is callable inside a larger statement, or from web or the auth service]', async () => {
    const h = household(e.db);
    const id = await issue(e.db, h.owner, h.entity, address());
    const mail = mailRow(id)[0]![0]!;
    const wrapped = await fails(tx(e.db, 'poly_worker', (q) => q('SELECT app.arm_invitation($1, $2) AS again', [mail, tokenHash(newToken())]), true));
    expect(codeOf(wrapped), msgOf(wrapped)).toBe('42501');
    for (const r of ['poly_app', 'poly_auth']) {
      const x = await fails(armCall(mail, tokenHash(newToken()), r));
      expect([codeOf(x), msgOf(x)], r).toEqual(['42501', 'permission denied for function arm_invitation']);
    }
    expect(hashOfRow(id)).toBe('');
    must(`DELETE FROM app.mail_outbox WHERE payload->>'invitation_id' = '${id}'`, e.db);
  });

  it('a row withdrawn before the drain is never armed [red if: the worker arms a revoked invitation]', async () => {
    const h = household(e.db);
    const email = address();
    const id = await issue(e.db, h.owner, h.entity, email);
    expect(await tryWithdraw(e.db, h.owner, id)).toEqual({ at: 'none', refusal: null });
    await drain(memMailer());
    expect(hashOfRow(id)).toBe('');
    must(`DELETE FROM app.mail_outbox WHERE payload->>'invitation_id' = '${id}'`, e.db);
  });

  it('a resend\'s old link stops at once and its new link works [red if: both links stay live]', async () => {
    const h = household(e.db);
    const email = address();
    const a = await mailed(h.owner, h.entity, email);
    const b = await mailed(h.owner, h.entity, email);
    expect([liveRow(e.db, a.token), liveRow(e.db, b.token)]).toEqual([false, true]);
    expect((await signUp(email, a.token)).status).toBe(403);
    expect((await signUp(email, b.token)).status).toBe(200);
  });
});

describe('SC C2.2, §3: sign-up claims, and never consents or seats', () => {
  it.each(['viewer', 'manager', 'owner'] as const)('SC 7.3, R8.8: sign-up with a %s link claims the row and records signup_user_id, with no consent, acceptance or membership; enrolment without Accept seats nothing [red if: sign-up consents or seats, or enrolment seats a row that was only claimed]', async (r) => {
    const h = household(e.db);
    const email = address();
    const m = await mailed(h.owner, h.entity, email, r);
    const res = await signUp(email, m.token);
    expect(res.status, await res.clone().text()).toBe(200);
    const uid = uidOf(email);
    expect(state(e.db, m.id)).toEqual({ ...OPEN, claimed: uid });
    expect(col(m.id, 'signup_user_id')).toBe(uid);
    expect(role(h.entity, uid)).toBe('');
    await enrolAsFixture(e.db, uid);
    expect(role(h.entity, uid)).toBe('');
    expect(state(e.db, m.id)).toEqual({ ...OPEN, claimed: uid });
    expect(notices(e.db, h.entity)).toEqual([]);
  });
  it('R8.8 positive: sign-up, Accept (setup), then enrolment seats at the role and notifies the inviter once [red if: the consented row is not seated, or two notices are written]', async () => {
    const h = household(e.db);
    const email = address();
    const m = await mailed(h.owner, h.entity, email, 'manager');
    expect((await signUp(email, m.token)).status).toBe(200);
    const uid = uidOf(email);
    expect(await accept(e.db, uid, m.id)).toBe('setup');
    expect(role(h.entity, uid)).toBe('');
    await enrolAsFixture(e.db, uid);
    expect(role(h.entity, uid)).toBe('manager');
    expect(notices(e.db, h.entity)).toEqual([[h.owner, 'invitation.joined']]);
  });

  it('SC C2.3: a link past expires_at refuses sign-up even after nothing else changed; a row claimed at sign-up and never accepted refuses Accept once past expiry [red if: the exemption keys on claimed_at]', async () => {
    const h = household(e.db);
    const email = address();
    const m = await mailed(h.owner, h.entity, email);
    must(`UPDATE public.invitation SET expires_at = now() - interval '1 minute' WHERE id = '${m.id}'`, e.db);
    expect((await signUp(email, m.token)).status).toBe(403);
    expect(uidOf(email)).toBe('');
    const later = address();
    const n = await mailed(h.owner, h.entity, later);
    expect((await signUp(later, n.token)).status).toBe(200);
    must(`UPDATE public.invitation SET expires_at = now() - interval '1 minute' WHERE id = '${n.id}'`, e.db);
    expectAt(await tryAccept(e.db, uidOf(later), n.id), 'statement', 'P0001', 'not_found');
    expect(liveRow(e.db, n.token)).toBe(false);
  });

  it('SC 1.12: an existing account signing in with the token held claims, consents and seats nothing [red if: sign-in runs the claim]', async () => {
    const h = household(e.db);
    const u = e.seedUser();
    const m = await mailed(h.owner, h.entity, u.email);
    const res = await e.handle(post('/sign-in/email', { email: u.email, password: PW, invitationToken: m.token }), auth);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(state(e.db, m.id)).toEqual(OPEN);
    expect(role(h.entity, u.id)).toBe('');
  });
});

// Ruling E1 (seceng's form), a fault this loop's browser walk found: a password sign-up leaves email_verified false, and send-code
// refused such an account, so it could never set up multi-factor authentication. Every other suite seeds a verified address.
describe('E1: a password invitee can set up multi-factor authentication over the real service', () => {
  const verified = (uid: string) => must(`SELECT email_verified FROM public."user" WHERE id = '${uid}'`, e.db).rows[0]![0];
  async function invitee() {
    const mm = memMailer();
    const a = await mailAuth(e, mm);
    const h = household(e.db);
    const email = address();
    const m = await mailed(h.owner, h.entity, email, 'manager');
    const up = await signUp(email, m.token, a);
    expect(up.status, await up.clone().text()).toBe(200);
    const uid = uidOf(email);
    expect(verified(uid), 'a password sign-up is unverified').toBe('f');
    return { mm, a, h, email, uid, invitation: m.id, cookie: jar('', up) };
  }

  it('[red] sign up, Accept, then the emailed code and an authenticator app: send-code is 200 with one mail, the invitation seats at its role, and email_verified is still false [red if: send-code asks for a verified address, or a passed code sets it]', async () => {
    const x = await invitee();
    expect(await accept(e.db, x.uid, x.invitation)).toBe('setup');
    expect(role(x.h.entity, x.uid)).toBe('');
    await enrolOverHttp(e, x.a, x.mm, { id: x.uid, email: x.email });
    expect(x.mm.sent.filter((s) => s.to === x.email && /\b\d{6}\b/.test(s.text))).toHaveLength(1);
    expect(role(x.h.entity, x.uid)).toBe('manager');
    expect(verified(x.uid)).toBe('f');
  });

  it('the per-address cap holds for an unverified account: three codes are mailed in 15 minutes and the fourth is not [red if: dropping the precondition also drops the cap]', async () => {
    const x = await invitee();
    for (let i = 0; i < 4; i++) {
      const r = await e.handle(post('/second-step/send-code', { password: PW }, x.cookie), x.a);
      expect(r.status, `send ${i + 1}: ${await r.clone().text()}`).toBe(200); // the answer is the same whether sent or suppressed (S8)
    }
    expect(x.mm.sent.filter((s) => s.to === x.email && /\b\d{6}\b/.test(s.text))).toHaveLength(3);
    expect(verified(x.uid)).toBe('f');
  });

  it('a wrong password is still 403 invalid_password and mails nothing [red if: the password half of the anchor goes with the precondition]', async () => {
    const x = await invitee();
    const r = await e.handle(post('/second-step/send-code', { password: `${PW}x` }, x.cookie), x.a);
    expect([r.status, ((await r.json()) as { code: string }).code]).toEqual([403, 'invalid_password']);
    expect(x.mm.sent.filter((s) => s.to === x.email && /\b\d{6}\b/.test(s.text))).toEqual([]);
  });
});

describe('§UX, DECISIONS 2026-12-01: an ordinary sign-in is not Confirm it\'s you', () => {
  it('a fresh sign-in finished with a backup code carries no step-up stamp, and Accept on it is 42501 step_up_required with nothing written [red if: a sign-in stamps recent_auth_at]', async () => {
    const mm = memMailer();
    const a = await mailAuth(e, mm);
    const me = await enrolOverHttp(e, a, mm);
    const h = household(e.db);
    const s = await sent(e.db, h.owner, h.entity, me.u.email);
    const held = await e.handle(post('/sign-in/email', { email: me.u.email, password: PW }), a);
    const ok = await e.handle(post('/two-factor/verify-backup-code', { code: me.backupCodes[0] }, jar('', held)), a);
    expect(ok.status, await ok.clone().text()).toBe(200);
    const handle = handleOf(ok)!;
    expect(handle).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const c = new pgmod.Client({ connectionString: url('poly_app', e.db) });
    await c.connect();
    try {
      const q = (text: string, values?: unknown[]) => c.query({ text, values, queryMode: 'extended' });
      await q('BEGIN');
      await q(ENTER_SESSION, [handle]);
      const x = await fails(q(ACCEPT_OFFER, [s.id]));
      expect([codeOf(x), msgOf(x)]).toEqual(['42501', 'step_up_required']);
    } finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
    expect(state(e.db, s.id)).toEqual(OPEN);
    expect(role(h.entity, me.u.id)).toBe('');
    expect(await accept(e.db, me.u.id, s.id), 'positive: with a stamp it joins').toBe('joined');
  });
});

// ------------------------------------------------------------------------------------------------ the new-account cap
const CAP = 5;
/** `n` accounts already created by `inviter`'s invitations (superuser fixture). */
function priorAccounts(entity: string, inviter: string, n: number): void {
  for (let i = 0; i < n; i++) {
    const u = newUser(e.db, { enrolled: false });
    must(`INSERT INTO public.invitation (entity_id, email, role, inviter_user_id, token_hash, expires_at, claimed_user_id, claimed_at, signup_user_id)
      VALUES ('${entity}', '${u.email}', 'viewer', '${inviter}', sha256(convert_to('${u.id}', 'UTF8')), now() - interval '1 day', '${u.id}', now() - interval '2 days', '${u.id}')`, e.db);
  }
}
const created = (inviter: string): number => Number(must(`SELECT count(*) FROM public.invitation WHERE inviter_user_id = '${inviter}' AND signup_user_id IS NOT NULL`, e.db).rows[0]![0]);
const hasSession = (r: Response) => r.headers.getSetCookie().some((c) => /session_token=[^;]/.test(c) && !/max-age=0/i.test(c));

const PATHS: Record<string, (email: string, token: string) => Promise<Response>> = {
  password: (email, token) => signUp(email, token),
  ...Object.fromEntries((['google', 'github'] as const).map((p) => [p, async (email: string, token: string) => {
    const s = await start(e, social, p, { token });
    return callback(e, social, p, s.state, s.cookie, { email });
  }])),
};

describe('R1.1, SC C4.4, O5: five new accounts per inviter, on every path that creates one', () => {
  it.each(Object.keys(PATHS))('%s: at four one sign-up passes and is counted; at five the next is refused with no user row, no session and the invitation unclaimed [red if: this path does not pass the cap, or the count is not written with the sign-up]', async (path) => {
    idp.reset();
    const h = household(e.db);
    priorAccounts(h.entity, h.owner, CAP - 1);
    const email = address();
    const a = await mailed(h.owner, h.entity, email);
    const ok = await PATHS[path]!(email, a.token);
    expect(ok.status, await ok.clone().text()).toBeLessThan(400);
    expect(uidOf(email), 'created').not.toBe('');
    expect(created(h.owner)).toBe(CAP);
    const over = address();
    const b = await mailed(h.owner, h.entity, over);
    const no = await PATHS[path]!(over, b.token);
    expect(uidOf(over), `${path}: ${no.status}`).toBe('');
    expect(hasSession(no)).toBe(false);
    expect(state(e.db, b.id)).toEqual(OPEN);
    expect(created(h.owner)).toBe(CAP);
    if (path === 'password') expect([no.status, (await no.json()).code]).toEqual([403, 'new_account_cap']);
    // POLY-174 architect item 10: a provider callback refused at the cap lands on Sign up's cap note
    else expect([no.status, no.headers.get('location')]).toEqual([302, `/sign-up?error=cap&provider=${path}`]);
    // O4: on every path the refusal is noted once, in its own transaction
    expect(col(b.id, 'cap_refused_at'), `${path}: Couldn't join`).not.toBe('');
    expect(notices(e.db, h.entity).filter((n) => n[1] === 'invitation.cap_reached')).toEqual([[h.owner, 'invitation.cap_reached']]);
  });

  it('the refused password sign-up marks the row Couldn\'t join and notifies the inviter once, however often it is retried; the link stays live [red if: nothing is noted, a second notice is written, or the invitation is ended]', async () => {
    const h = household(e.db);
    priorAccounts(h.entity, h.owner, CAP);
    const email = address();
    const m = await mailed(h.owner, h.entity, email);
    for (let i = 0; i < 2; i++) {
      const r = await signUp(email, m.token);
      expect([r.status, (await r.json()).code]).toEqual([403, 'new_account_cap']);
    }
    expect(col(m.id, 'cap_refused_at')).not.toBe('');
    expect(notices(e.db, h.entity)).toEqual([[h.owner, 'invitation.cap_reached']]);
    expect((await ownerList(e.db, h.owner)).find((r) => r.id === m.id)?.status).toBe('cap_reached');
    expect(liveRow(e.db, m.token)).toBe(true);
  });

  it('SC 7.11, R8.12: two parallel sign-ups at four create one account [red if: the count is read without a lock on the inviter]', async () => {
    for (let round = 0; round < 3; round++) {
      const h = household(e.db);
      priorAccounts(h.entity, h.owner, CAP - 1);
      const [x, y] = [address(), address()];
      const a = await mailed(h.owner, h.entity, x);
      const b = await mailed(h.owner, h.entity, y);
      const rs = await Promise.all([signUp(x, a.token), signUp(y, b.token)]);
      expect(rs.map((r) => r.status).sort(), `round ${round}`).toEqual([200, 403]);
      expect([uidOf(x), uidOf(y)].filter(Boolean)).toHaveLength(1);
      expect(created(h.owner)).toBe(CAP);
    }
  });

  it('the cap is the inviter\'s across entities; another inviter and an operator invitation are untouched [red if: the count is per entity, or counts rows with no inviter]', async () => {
    const h = household(e.db);
    priorAccounts(h.entity, h.owner, CAP);
    const second = await businessOf(e.db, h.owner);
    const email = address();
    const m = await mailed(h.owner, second, email);
    expect((await signUp(email, m.token)).status).toBe(403);
    const o = household(e.db);
    const fine = address();
    expect((await signUp(fine, (await mailed(o.owner, o.entity, fine)).token)).status).toBe(200);
    const op = address();
    const token = newToken();
    must(`INSERT INTO public.invitation (email, role, token_hash, expires_at, issued_via) VALUES ('${op}', 'viewer', decode('${tokenHash(token).toString('hex')}', 'hex'), now() + interval '1 day', 'operator')`, e.db);
    expect((await signUp(op, token)).status).toBe(200);
  });
});

describe('O4: app.note_new_account_cap re-checks the cap and is the auth service\'s alone', () => {
  const NOTE = 'SELECT app.note_new_account_cap($1::bytea, $2)';
  const note = (hash: Buffer, email: string, r = 'poly_auth') => tx(e.db, r, (q) => q(NOTE, [hash, email]), true);
  const snap = (entity: string) => JSON.stringify([must(`SELECT i::text FROM public.invitation i WHERE entity_id = '${entity}' ORDER BY id`, e.db).rows, notices(e.db, entity)]);

  it('under the cap it writes nothing; at the cap it stamps once and notifies once [red if: it trusts its caller]', async () => {
    const h = household(e.db);
    priorAccounts(h.entity, h.owner, CAP - 1);
    const email = address();
    const s = await sent(e.db, h.owner, h.entity, email);
    const before = snap(h.entity);
    await note(tokenHash(s.token), email);
    expect(snap(h.entity)).toBe(before);
    priorAccounts(h.entity, h.owner, 1);
    const atCap = snap(h.entity);
    await note(createHash('sha256').update('another').digest(), email);
    await note(tokenHash(s.token), 'someone-else@qa.test');
    expect(snap(h.entity), 'a wrong hash or address writes nothing').toBe(atCap);
    await note(tokenHash(s.token), email);
    await note(tokenHash(s.token), email);
    expect(col(s.id, 'cap_refused_at')).not.toBe('');
    expect(notices(e.db, h.entity)).toEqual([[h.owner, 'invitation.cap_reached']]);
  });

  it('poly_app and poly_worker are 42501 permission denied [red if: web holds a markerless write]', async () => {
    const h = household(e.db);
    priorAccounts(h.entity, h.owner, CAP);
    const email = address();
    const s = await sent(e.db, h.owner, h.entity, email);
    for (const r of ['poly_app', 'poly_worker']) {
      const x = await fails(note(tokenHash(s.token), email, r));
      expect([codeOf(x), msgOf(x)], r).toEqual(['42501', 'permission denied for function note_new_account_cap']);
    }
    expect(col(s.id, 'cap_refused_at')).toBe('');
    expect(notices(e.db, h.entity)).toEqual([]);
  });
});
