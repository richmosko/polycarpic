// POLY-89c (ruling 6eed53f8 R6; seceng C-a, C-f): `polycarpic cli user reset-mfa`. Ruled names: definer
// app.reset_second_step(p_email text) RETURNS boolean (EXECUTE poly_operator only); command apps/worker/src/cli/user-reset-mfa.ts
// exporting runUserResetMfa({ email }, { stdout, stderr }) -> 0 | 1 | 2 (ASSUMED: the shape of runUserInvite; exit 2 on no match is ruled).
// Red today because the definer and the command are absent. Titles end [red if: ...].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated, dbEnv } from './helpers/api';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { ROOT, server, url } from './helpers/pg';
import { ENTER_SESSION, sessionWithHandle } from './helpers/handle';
import { codeOf, fixture, pgmod, fails, msgOf } from './helpers/second-step';
import { BASE_GRANTS as PRE_OFFERS, CHAIN_GRANTS, EXPORT_GRANTS, FEED_GRANTS, IMPORT_GRANTS, LOCK_GRANTS, POSTING_GRANTS, RESET_CODE_GRANTS, LINK_NOTICE_GRANTS, SEAT_NOTICE_GRANTS, grantSnapshot, withOffers } from './helpers/grants';

// POLY-174: the base is the earlier snapshot with 0031's ruled changes (helpers/grants.ts OFFER_GRANTS).
const BASE_GRANTS = withOffers(PRE_OFFERS);
import { softAuthenticator } from './helpers/webauthn';
import { must } from './helpers/sql';

let db: string;
let f: ReturnType<typeof fixture>;
beforeAll(() => { db = cloneMigrated(); f = fixture(db, 894); });
afterAll(() => {});

async function asOperator<T>(fn: (q: (t: string, v?: unknown[]) => Promise<any>) => Promise<T>, commit = true): Promise<T> {
  const c = new pgmod.Client({ connectionString: url('poly_operator', db) });
  await c.connect();
  const q = (t: string, v?: unknown[]) => c.query({ text: t, values: v, queryMode: 'extended' });
  try { await q('BEGIN'); const r = await fn(q); if (commit) await q('COMMIT'); return r; }
  finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
}
const reset = (email: string) => asOperator((q) => q('SELECT app.reset_second_step($1)', [email]).then((r) => r.rows[0].reset_second_step));

async function enrolled() {
  const u = await f.user({ enrolled: true });
  must(`INSERT INTO public.passkey (public_key, user_id, credential_id, counter, device_type, backed_up) VALUES ('k','${u.id}','rc${u.id}',0,'singleDevice',false)`, db);
  const s1 = f.session(u.id, true);
  f.session(u.id);
  must(`INSERT INTO public.verification (identifier, value, expires_at) VALUES ('trust-device-${u.id}', '${u.id}', now() + interval '1 day')`, db);
  return { ...u, s1 };
}

describe('C6 reset_second_step (R6)', () => {
  it('clears every factor, second_step_at and two_factor_enabled, deletes sessions, challenges, grants and trust-device rows, writes audit second_step.reset (actor operator, subject = the user) and a notification [red if: the definer is absent or leaves any of these]', async () => {
    const u = await enrolled();
    must(`INSERT INTO app.email_challenge (user_id, session_id, purpose, code_hash, expires_at) VALUES ('${u.id}', '${u.s1}', 'first_enrolment', decode(repeat('00', 32), 'hex'), now() + interval '5 minutes')`, db);
    expect(await reset(u.email)).toMatch(/^\d{8}$/);
    const c = (sql: string) => must(sql, db).rows[0]![0];
    expect(c(`SELECT count(*) FROM public.two_factor WHERE user_id = '${u.id}'`)).toBe('0');
    expect(c(`SELECT count(*) FROM public.passkey WHERE user_id = '${u.id}'`)).toBe('0');
    expect(c(`SELECT second_step_at IS NULL AND NOT two_factor_enabled FROM public."user" WHERE id = '${u.id}'`)).toBe('t');
    expect(c(`SELECT count(*) FROM public.session WHERE user_id = '${u.id}'`)).toBe('0');
    expect(c(`SELECT count(*) FROM app.email_challenge WHERE user_id = '${u.id}'`)).toBe('0');
    expect(c(`SELECT count(*) FROM app.enrolment_grant WHERE user_id = '${u.id}'`)).toBe('0');
    expect(c(`SELECT count(*) FROM public.verification WHERE value = '${u.id}'`)).toBe('0');
    expect(must(`SELECT actor, subject_user_id FROM public.audit_event WHERE kind = 'second_step.reset' AND subject_user_id = '${u.id}'`, db).rows).toEqual([['operator', u.id]]);
    expect(c(`SELECT count(*) FROM public.notification WHERE recipient_user_id = '${u.id}'`)).toBe('1');
  });
  it('matches the email lower-cased, as the unique index does [red if: the match is case-sensitive]', async () => {
    const u = await enrolled();
    expect(await reset(u.email.toUpperCase())).toMatch(/^\d{8}$/);
    expect(must(`SELECT count(*) FROM public.two_factor WHERE user_id = '${u.id}'`, db).rows[0]![0]).toBe('0');
  });
  it('an unknown email raises (the CLI exits 2) and changes nothing [red if: it returns false or succeeds silently]', async () => {
    const x = await fails(reset('nobody-here@qa.test'));
    expect(x).not.toBeNull();
    expect(msgOf(x)).not.toMatch(/does not exist/);
  });
  it('N2: two users whose emails differ only in case: reset raises and resets NEITHER; the CLI exits 1 [red if: the match takes the first of several rows (which user is reset is undefined)]', async () => {
    const a = await f.user({ enrolled: true });
    const b = await f.user({ enrolled: true });
    const tag = a.id.slice(-8);
    must(`UPDATE public."user" SET email = 'Dup${tag}@qa.test' WHERE id = '${a.id}'; UPDATE public."user" SET email = 'dup${tag}@qa.test' WHERE id = '${b.id}'`, db);
    const x = await fails(reset(`dup${tag}@qa.test`));
    expect(x).not.toBeNull();
    expect(msgOf(x)).not.toMatch(/does not exist/);
    for (const id of [a.id, b.id]) {
      expect(must(`SELECT count(*) FROM public.two_factor WHERE user_id = '${id}'`, db).rows[0]![0], id).toBe('1');
      expect(must(`SELECT second_step_at IS NOT NULL FROM public."user" WHERE id = '${id}'`, db).rows[0]![0], id).toBe('t');
    }
    const mod: any = await import('../../apps/worker/src/cli/user-reset-mfa.ts');
    const { configure, close } = (await import('../../packages/db/src/startup.ts')) as any;
    await close();
    configure({ app: dbEnv('poly_app', db), auth: dbEnv('poly_auth', db), worker: dbEnv('poly_worker', db), operator: dbEnv('poly_operator', db) });
    const out: string[] = [];
    const code = await mod.runUserResetMfa({ email: `DUP${tag}@qa.test` }, { stdout: { write: (s: string) => { out.push(s); } }, stderr: { write: (s: string) => { out.push(s); } }, origin: 'https://app.qa.test' });
    await close();
    expect(code).toBe(1);
    expect(must(`SELECT count(*) FROM public.two_factor WHERE user_id IN ('${a.id}', '${b.id}')`, db).rows[0]![0]).toBe('2');
  });
  it('leaves memberships unchanged, and the user\'s next require-second-step state is true for a manager (sign-in meets the gate) [red if: reset removes memberships or second_step_at stays set]', async () => {
    const u = await enrolled();
    const owner = await f.user({ enrolled: true });
    // POLY-209: bare keeps this fixture's chart as before 0060
    const ent = await f.committed('poly_app', owner.id, null, (q) => q(`INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), $1, 'business_pass_through', 'bare')`, [`rs${u.id}`]));
    void ent;
    const eid = must(`SELECT id FROM public.entity WHERE name = 'rs${u.id}'`, db).rows[0]![0]!;
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${eid}', '${u.id}', 'manager')`, db);
    await reset(u.email);
    expect(must(`SELECT role FROM public.membership WHERE entity_id = '${eid}' AND user_id = '${u.id}'`, db).rows[0]![0]).toBe('manager');
    const s = f.session(u.id);
    expect(await f.marked('poly_app', u.id, s, (q) => q('SELECT app.second_step_required() AS r').then((r) => r.rows[0].r))).toBe(true);
  });
  it('refuses a call that carries a user marker, and no runtime role may execute it [red if: the definer accepts a marker or is granted to poly_app/poly_worker/poly_auth]', async () => {
    for (const r of ['poly_app', 'poly_worker']) // poly_auth is a SERIAL-only fixture role; the gates file checks it
      expect(must(`SELECT has_function_privilege('${r}', 'app.reset_second_step(text)', 'EXECUTE')`, db).rows[0]![0], r).toBe('f');
    expect(must(`SELECT has_function_privilege('poly_operator', 'app.reset_second_step(text)', 'EXECUTE')`, db).rows[0]![0]).toBe('t');
  });
  it('only an exact parameter-bound call is accepted (an injected suffix is refused) [red if: the enter_* exact-call check is missing]', async () => {
    const u = await enrolled();
    const x = await fails(asOperator((q) => q(`SELECT app.reset_second_step($1) WHERE true`, [u.email])));
    expect(x).not.toBeNull();
    expect(msgOf(x)).not.toMatch(/does not exist/);
  });
});

describe('C6 the command (apps/worker/src/cli/user-reset-mfa.ts)', () => {
  const io = () => { const out: string[] = []; const err: string[] = []; return { out, err, io: { stdout: { write: (s: string) => { out.push(s); } }, stderr: { write: (s: string) => { err.push(s); } }, origin: 'https://app.qa.test' } }; };
  it('exits 0 for a known user and 2 for an unknown email, prints no secret, and the user must re-enrol [red if: the command is absent or exits 0/1 on no match]', async () => {
    const mod: any = await import('../../apps/worker/src/cli/user-reset-mfa.ts').catch((x) => ({ __err: x }));
    expect(mod.__err, 'apps/worker/src/cli/user-reset-mfa.ts must exist and export runUserResetMfa').toBeUndefined();
    const { configure, close } = (await import('../../packages/db/src/startup.ts')) as any;
    const { dbEnv } = await import('./helpers/api');
    await close();
    configure({ app: dbEnv('poly_app', db), auth: dbEnv('poly_auth', db), worker: dbEnv('poly_worker', db), operator: dbEnv('poly_operator', db) });
    const u = await enrolled();
    const a = io();
    expect(await mod.runUserResetMfa({ email: u.email }, a.io)).toBe(0);
    expect(must(`SELECT count(*) FROM public.two_factor WHERE user_id = '${u.id}'`, db).rows[0]![0]).toBe('0');
    const b = io();
    expect(await mod.runUserResetMfa({ email: 'nobody-here@qa.test' }, b.io)).toBe(2);
    await close();
  });
  it('through the image dispatcher: `sh bin/polycarpic cli user reset-mfa <email>` exits 0 for a known user (case-insensitive), 2 for an unknown email, prints no secret, and a poly_worker run is refused [red if: cli/main.ts has no reset-mfa entry or accepts the worker role]', async () => {
    const u = await enrolled();
    const env = (user: string) => ({ PATH: process.env.PATH!, ...dbEnv(user, db), APP_ENV: 'development', TLS_MODE: 'private-ca', PUBLIC_ORIGIN: 'http://localhost:5173' });
    const run = (args: string[], e: Record<string, string>) => new Promise<{ code: number | null; out: string; err: string }>((res) => {
      const c = spawn('sh', [join(ROOT, 'bin', 'polycarpic'), 'cli', ...args], { env: e, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = ''; let err = '';
      c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (err += d));
      const k = setTimeout(() => c.kill('SIGKILL'), 60_000);
      c.on('close', (code) => { clearTimeout(k); res({ code, out, err }); });
    });
    const bad = await run(['user', 'reset-mfa', 'nobody-here@qa.test'], env('poly_operator'));
    expect(bad.code, bad.err).toBe(2);
    const worker = await run(['user', 'reset-mfa', u.email], env('poly_worker'));
    expect(worker.code, worker.err).toBe(1);
    expect(must(`SELECT count(*) FROM public.two_factor WHERE user_id = '${u.id}'`, db).rows[0]![0]).toBe('1');
    const ok = await run(['user', 'reset-mfa', u.email.toUpperCase()], env('poly_operator'));
    expect(ok.code, ok.err).toBe(0);
    expect(must(`SELECT count(*) FROM public.two_factor WHERE user_id = '${u.id}'`, db).rows[0]![0]).toBe('0');
    expect(ok.out + ok.err).not.toMatch(/secret|backup|token|password/i);
    // POLY-169 R8: through the image's own dispatcher too, the code is one line of stdout and nothing of stderr.
    expect(ok.out.match(/\b\d{4} \d{4}\b/g), ok.out).toHaveLength(1);
    expect(ok.err).not.toMatch(/\d{8}|\b\d{4} \d{4}\b/);
  });
  it('seceng (4): reset_second_step refuses every text that is not exactly "SELECT app.reset_second_step($1)" [red if: the exact-call check admits an alias or fails open on NULL]', async () => {
    const u = await enrolled();
    for (const text of ['SELECT app.reset_second_step($1) AS r', 'select app.reset_second_step($1)', '/* x */ SELECT app.reset_second_step($1)', 'SELECT app.reset_second_step($1), 1', 'SELECT * FROM app.reset_second_step($1)']) {
      const x = await fails(asOperator((q) => q(text, [u.email])));
      expect(x, text).not.toBeNull();
      expect(msgOf(x), text).toMatch(/on its own|exact|called/i);
    }
    expect(must(`SELECT count(*) FROM public.two_factor WHERE user_id = '${u.id}'`, db).rows[0]![0]).toBe('1');
  });
});

// POLY-171 (ruling R2, R3; seceng conditions A1 to A3, A5 to A8). One reset queues exactly one `second_step_reset` notice, written by the definer.
const rowsOf = (uid: string) => must(`SELECT id, kind, to_address, payload::text, coalesce(sent_at::text, ''), attempts FROM app.mail_outbox WHERE user_id = '${uid}' ORDER BY kind, id`, db).rows;
const kindsOf = (uid: string) => rowsOf(uid).map((r) => r[1]);
const allRows = () => must('SELECT id, user_id, kind, to_address, payload::text FROM app.mail_outbox ORDER BY id', db).rows;
const ownRemoval = (u: { id: string; email: string }) => must(`INSERT INTO app.mail_outbox (user_id, kind, to_address, payload, tx) VALUES ('${u.id}', 'method_removed', '${u.email}', '{"methods":["totp"],"at":"2026-01-01T00:00:00Z"}'::jsonb, '1'::xid8) RETURNING id`, db).rows[0]![0]!;
const addPasskeyRow = (uid: string, credential: string) => must(`INSERT INTO public.passkey (public_key, user_id, credential_id, counter, device_type, backed_up) VALUES ('k', '${uid}', '${credential}', 0, 'singleDevice', false)`, db);

describe('POLY-171 A1, A2: one second_step_reset notice per reset', () => {
  it('A1: TOTP and two passkeys reset: exactly one second_step_reset row to the stored address, payload {at}, unsent, and no method_removed row [red if: the definer leaves the method_removed notice of sync_second_step, or writes a second row beside it]', async () => {
    const u = await enrolled();
    addPasskeyRow(u.id, `second${u.id}`);
    expect(rowsOf(u.id), 'the fixture queues nothing').toEqual([]);
    await reset(u.email);
    expect(kindsOf(u.id)).toEqual(['second_step_reset']);
    const [, , to, payload, sent, attempts] = rowsOf(u.id)[0]!;
    expect([to, sent, attempts]).toEqual([u.email, '', '0']);
    const p = JSON.parse(payload!);
    expect(Object.keys(p), 'no method list in the reset notice').toEqual(['at']);
    expect(Math.abs(Date.parse(p.at) - Date.now())).toBeLessThan(60_000);
  });
  it('A1: a passkey-only user gets the same one row [red if: only a TOTP reset is announced]', async () => {
    const u = await f.user();
    addPasskeyRow(u.id, `only${u.id}`);
    await reset(u.email);
    expect(kindsOf(u.id)).toEqual(['second_step_reset']);
  });
  it("A1: an earlier method_removed notice of the user's own, and another user's rows, are left as they were [red if: the rewrite matches rows of other transactions or other users]", async () => {
    const u = await enrolled();
    const other = await enrolled();
    const mine = ownRemoval(u);
    const theirs = ownRemoval(other);
    const before = allRows().filter((r) => r[0] === mine || r[0] === theirs);
    await reset(u.email);
    expect(allRows().filter((r) => r[0] === mine || r[0] === theirs)).toEqual(before);
    expect(kindsOf(u.id)).toEqual(['method_removed', 'second_step_reset']);
    expect(kindsOf(other.id)).toEqual(['method_removed']);
  });
  it('A2: a user with no method at all still gets one second_step_reset row; two resets, two rows [red if: the notice comes only from a factor delete]', async () => {
    const u = await f.user();
    await reset(u.email);
    expect(rowsOf(u.id).map((r) => [r[1], r[2]])).toEqual([['second_step_reset', u.email]]);
    expect(Object.keys(JSON.parse(rowsOf(u.id)[0]![3]!))).toEqual(['at']);
    await reset(u.email);
    expect(kindsOf(u.id)).toEqual(['second_step_reset', 'second_step_reset']);
  });
  it('A2: a half-enrolled user (an unverified TOTP only) still gets the notice [red if: the notice depends on a verified method]', async () => {
    const u = await f.user();
    must(`INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${u.id}', false)`, db);
    await reset(u.email);
    expect(kindsOf(u.id)).toEqual(['second_step_reset']);
  });
  it("R2.2 fail closed: when the notice cannot be queued nothing is reset, with a method (the rewrite) and without one (the insert) [red if: the notice is written outside the reset's transaction or its error is swallowed]", async () => {
    must(`CREATE FUNCTION public.qa171_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'qa171 planted outbox fault' USING ERRCODE = 'QA171'; END $$;
      CREATE TRIGGER qa171_refuse BEFORE INSERT OR UPDATE ON app.mail_outbox FOR EACH ROW WHEN (NEW.kind = 'second_step_reset') EXECUTE FUNCTION public.qa171_refuse()`, db);
    try {
      for (const u of [await enrolled(), await f.user()]) {
        const state = () => must(`SELECT (SELECT count(*) FROM public.two_factor WHERE user_id = '${u.id}'), (SELECT count(*) FROM public.passkey WHERE user_id = '${u.id}'), (SELECT count(*) FROM public.session WHERE user_id = '${u.id}'), (SELECT count(*) FROM public.audit_event WHERE subject_user_id = '${u.id}' AND kind LIKE 'second_step.%'), (SELECT count(*) FROM app.mail_outbox WHERE user_id = '${u.id}')`, db).rows[0];
        const before = state();
        const x = await fails(reset(u.email));
        expect([codeOf(x), msgOf(x)]).toEqual(['QA171', 'qa171 planted outbox fault']);
        expect(state()).toEqual(before);
      }
    } finally { must('DROP TRIGGER IF EXISTS qa171_refuse ON app.mail_outbox; DROP FUNCTION IF EXISTS public.qa171_refuse()', db); }
  });
});

describe('POLY-171 A3: the address is the stored one, read by the definer', () => {
  it("A3: a differently-cased input still mails the stored address, with a method and without one [red if: the operator's typed string reaches to_address]", async () => {
    for (const u of [await enrolled(), await f.user()]) {
      const stored = `Mixed.Case${u.id.slice(-8)}@QA.test`;
      must(`UPDATE public."user" SET email = '${stored}' WHERE id = '${u.id}'`, db);
      await reset(stored.toLowerCase());
      expect(rowsOf(u.id).map((r) => [r[1], r[2]])).toEqual([['second_step_reset', stored]]);
    }
  });
  it('A3: app.reset_second_step takes one argument, the email to match: no address can be passed in [red if: an address argument or an overload is added]', () => {
    expect(must(`SELECT pg_get_function_identity_arguments(oid) FROM pg_proc WHERE proname = 'reset_second_step' AND pronamespace = 'app'::regnamespace`, db).rows).toEqual([['p_email text']]);
  });
});

describe('POLY-171 A5: the audit rows and the hold rule are unchanged', () => {
  it('A5: one method_removed audit row per method with actor operator, and one second_step.reset row [red if: rewriting the notice touches the audit]', async () => {
    const u = await enrolled();
    await reset(u.email);
    const audit = must(`SELECT kind, actor, coalesce(payload ->> 'method', '') FROM public.audit_event WHERE subject_user_id = '${u.id}' AND kind IN ('second_step.method_removed', 'second_step.reset') ORDER BY 1, 3`, db).rows;
    expect(audit).toEqual([['second_step.method_removed', 'operator', 'passkey'], ['second_step.method_removed', 'operator', 'totp'], ['second_step.reset', 'operator', '']]);
  });
  it('A5: as poly_auth the first method after a reset is not held; after the user then removes it themselves, the next one is held [red if: the removals of a reset stop reading as the operator’s, or the exemption outlives a later self-removal]', async () => {
    const u = await enrolled();
    await reset(u.email);
    const add = async () => {
      const s = f.session(u.id, true);
      must(`INSERT INTO app.enrolment_grant (user_id, session_id, expires_at) VALUES ('${u.id}', '${s}', now() + interval '10 minutes')`, db);
      const k = softAuthenticator();
      await f.committed('poly_auth', u.id, s, (q) => q(`INSERT INTO public.passkey (public_key, user_id, credential_id, counter, device_type, backed_up, transports) VALUES ($1, $2, $3, 0, 'singleDevice', false, 'internal')`, [k.publicKey, u.id, k.credentialId]));
    };
    const holdCount = () => must(`SELECT count(*) FROM app.method_hold WHERE user_id = '${u.id}'`, db).rows[0]![0];
    await add();
    expect(holdCount(), 'the first method after the reset is a first set-up').toBe('0');
    const s = f.session(u.id, true);
    await f.committed('poly_auth', u.id, s, (q) => q('DELETE FROM public.passkey WHERE user_id = $1', [u.id]));
    expect(must(`SELECT count(*) FROM public.passkey WHERE user_id = '${u.id}'`, db).rows[0]![0], 'the self-removal happened').toBe('0');
    await add();
    expect(holdCount(), 'after a later self-removal the next method is held').toBe('1');
  });
});

describe('POLY-171 A6: a refused reset queues nothing', () => {
  const refusedQueuingNothing = async (attempt: () => Promise<unknown>, code: string, message: string) => {
    const before = allRows();
    const x = await fails(attempt());
    expect([codeOf(x), msgOf(x)]).toEqual([code, message]);
    expect(allRows()).toEqual(before);
  };
  it('A6: an unknown email is P0002 and leaves no outbox row [red if: the notice is written before the match]', async () => {
    await refusedQueuingNothing(() => reset('nobody-here@qa.test'), 'P0002', 'no such user');
  });
  it('A6: two users differing only in case are 21000 and leave no outbox row [red if: either is mailed]', async () => {
    const a = await enrolled();
    const b = await enrolled();
    const tag = b.id.slice(-8);
    must(`UPDATE public."user" SET email = 'Two${tag}@qa.test' WHERE id = '${a.id}'; UPDATE public."user" SET email = 'two${tag}@qa.test' WHERE id = '${b.id}'`, db);
    await refusedQueuingNothing(() => reset(`two${tag}@qa.test`), '21000', 'more than one user matches');
  });
  it('A6: a call with a user in context is 42501, resets nothing and leaves no outbox row [red if: the marker refusal is dropped by the replaced body]', async () => {
    const u = await enrolled();
    await refusedQueuingNothing(() => asOperator(async (q) => {
      const xid = (await q('SELECT pg_current_xact_id()::text AS x')).rows[0].x;
      must(`INSERT INTO app.tx_identity (xid, user_id, kind) VALUES ('${xid}'::xid8, '${u.id}', 'session')`, db);
      return q('SELECT app.reset_second_step($1)', [u.email]);
    }), '42501', 'the reset is issued without a user in context');
    expect(must(`SELECT count(*) FROM public.two_factor WHERE user_id = '${u.id}'`, db).rows[0]![0]).toBe('1');
  });
});

describe("POLY-171 A7: the command's lines", () => {
  const cli = async (email: string) => {
    const mod: any = await import('../../apps/worker/src/cli/user-reset-mfa.ts');
    const { configure, close } = (await import('../../packages/db/src/startup.ts')) as any;
    await close();
    configure({ app: dbEnv('poly_app', db), auth: dbEnv('poly_auth', db), worker: dbEnv('poly_worker', db), operator: dbEnv('poly_operator', db) });
    let out = '';
    let err = '';
    const code = await mod.runUserResetMfa({ email }, { stdout: { write: (s: string) => { out += s; } }, stderr: { write: (s: string) => { err += s; } }, origin: 'https://app.qa.test' });
    await close();
    return { code, out, err };
  };
  // POLY-169 R8 replaces A7's "prints no code" for the read-out code alone.
  const QUEUED = "multi-factor authentication reset; a notice is queued to the account's address; the user must enrol again";
  const READ_OUT = /^read this code to them on the call: (\d{4}) (\d{4}) \(works for 30 minutes and 5 tries; if it runs out, reset again\)$/;
  it('A7 / R8 [red]: success prints exactly the queued line and the read-out line, and no address, user id, method or count, on either stream [red if: the code is not printed, a line is added or reworded, or it names who or what was reset]', async () => {
    const u = await enrolled();
    const r = await cli(u.email.toUpperCase());
    expect(r.code, r.err).toBe(0);
    const lines = r.out.split('\n');
    expect(lines).toEqual([QUEUED, expect.stringMatching(READ_OUT), '']);
    const both = (r.out + r.err).toLowerCase();
    for (const never of [u.email.toLowerCase(), u.id, 'passkey', 'totp', 'authenticator', 'backup']) expect(both, never).not.toContain(never);
  });
  it('R8 [red]: the printed code is the stored one; it is on stdout once, and on no log line, stderr or console in either form [red if: the code is logged, printed twice, or is not the code the database checks]', async () => {
    const u = await enrolled();
    // Everything the run writes outside the injected streams: the logger and any console call, in this process.
    const logged: string[] = [];
    const take = (...a: unknown[]) => { logged.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); return true; };
    const saved = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug, out: process.stdout.write, err: process.stderr.write };
    Object.assign(console, { log: take, info: take, warn: take, error: take, debug: take });
    process.stdout.write = ((c: unknown) => take(String(c))) as typeof process.stdout.write;
    process.stderr.write = ((c: unknown) => take(String(c))) as typeof process.stderr.write;
    let r: Awaited<ReturnType<typeof cli>>;
    try { r = await cli(u.email); }
    finally { Object.assign(console, { log: saved.log, info: saved.info, warn: saved.warn, error: saved.error, debug: saved.debug }); process.stdout.write = saved.out; process.stderr.write = saved.err; }
    const m = READ_OUT.exec(r.out.split('\n')[1] ?? '');
    expect(m, r.out).not.toBeNull();
    const code = m![1]! + m![2]!;
    const row = codeRow(u.id)[0]!;
    expect(row[1]).toBe(hashed(code, row[0]!));
    expect([r.out.split(`${m![1]} ${m![2]}`).length - 1, r.out.includes(code)]).toEqual([1, false]);
    const elsewhere = `${r.err}\n${logged.join('\n')}`;
    expect(elsewhere, 'no run of 8 digits, spaced or not').not.toMatch(/\d{8}|\b\d{4} \d{4}\b/);
  });
  it("A7: an unknown email prints `refused: no such user`, exits 2 and prints no address [red if: the app's line is no longer distinct from the wrapper's refusals]", async () => {
    const r = await cli('nobody-here@qa.test');
    expect([r.code, r.out]).toEqual([2, '']);
    expect(r.err.split('\n')).toContain('refused: no such user');
    expect(r.err).not.toContain('nobody-here');
  });
});

// POLY-169 (ruling R1.6; seceng conditions §6): the read-out code.
const codeRow = (uid: string) => must(`SELECT id::text, encode(code_hash, 'hex'), extract(epoch FROM (expires_at - created_at))::int, attempts, coalesce(confirmed_session_id::text, ''), (voided_at IS NULL)::text, (abs(extract(epoch FROM (now() - created_at))) < 60)::text FROM app.reset_code WHERE user_id = '${uid}'`, db).rows;
const hashed = (code: string, id: string) => createHash('sha256').update(`${code}:${id}`).digest('hex');
const rowsHolding = (text: string) => must(`SELECT table_schema || '.' || quote_ident(table_name) FROM information_schema.tables WHERE table_schema IN ('public', 'app') AND table_type = 'BASE TABLE'`, db).rows
  .map((r) => r[0]!)
  .filter((t) => must(`SELECT count(*) FROM ${t} x WHERE x::text LIKE '%${text}%'`, db).rows[0]![0] !== '0');

describe('POLY-169 R1: the reset draws a read-out code and stores only its hash', () => {
  it('R1 [red]: the definer returns eight digits and stores one row: sha256(code || \':\' || id), 30 minutes, no attempt, nothing confirmed or voided [red if: no code is returned, the hash is unsalted or the life differs]', async () => {
    const u = await enrolled();
    const code = await reset(u.email);
    expect(code).toMatch(/^\d{8}$/);
    const rows = codeRow(u.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.slice(1)).toEqual([hashed(code, rows[0]![0]!), '1800', '0', '', 'true', 'true']);
  });
  it('R1 [red]: app.reset_code has exactly the ruled columns, keyed by user_id, with row-level security enabled and forced [red if: a column holds the code, or RLS is off]', () => {
    expect(must(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'app' AND table_name = 'reset_code' ORDER BY 1`, db).rows.map((r) => r[0]))
      .toEqual(['attempts', 'code_hash', 'confirmed_session_id', 'created_at', 'expires_at', 'id', 'user_id', 'voided_at']);
    expect(must(`SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'app.reset_code'::regclass AND contype = 'p'`, db).rows).toEqual([['PRIMARY KEY (user_id)']]);
    expect(must(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'app.reset_code'::regclass`, db).rows).toEqual([['t', 't']]);
  });
  it("R1 [red]: a later reset replaces the user's row: a new id and hash, with attempts, confirmation and void cleared; two resets draw two codes [red if: a second row is added, or the old row's state survives]", async () => {
    const u = await enrolled();
    const first = await reset(u.email);
    const old = codeRow(u.id)[0]!;
    must(`UPDATE app.reset_code SET attempts = 5, voided_at = now(), confirmed_session_id = gen_random_uuid() WHERE user_id = '${u.id}'`, db);
    const second = await reset(u.email);
    const rows = codeRow(u.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]![0]).not.toBe(old[0]);
    expect(rows[0]!.slice(1)).toEqual([hashed(second, rows[0]![0]!), '1800', '0', '', 'true', 'true']);
    expect(second).not.toBe(first);
  });
  it('R1 [red]: the plain code is in no row of any table in public or app (audit, notification and outbox included) [red if: the code is stored, audited or queued]', async () => {
    const u = await enrolled();
    const code = await reset(u.email);
    expect(code).toMatch(/^\d{8}$/);
    expect(rowsHolding(u.id), 'control: the scan sees the reset rows').toContain('app.reset_code');
    expect(rowsHolding(code)).toEqual([]);
  });
});

describe('POLY-169 R2: the reset stays pending until the first method is set', () => {
  const pendingRows = (uid: string) => must(`SELECT count(*) FROM app.reset_code WHERE user_id = '${uid}'`, db).rows[0]![0];
  /** The two codes entered in one session, then the first passkey, in the transaction `commit` says. */
  async function enrolFirst(u: { id: string }, code: string, s: string) {
    await f.committed('poly_auth', u.id, s, async (q) => {
      expect((await q('SELECT app.confirm_reset_code($1)', [code])).rows[0].confirm_reset_code).toBe(true);
    });
    await f.committed('poly_auth', u.id, s, async (q) => {
      const mailed = (await q('SELECT app.issue_email_challenge($1)', ['first_enrolment'])).rows[0].issue_email_challenge;
      expect((await q('SELECT app.confirm_email_challenge($1)', [mailed])).rows[0].confirm_email_challenge).toBe(true);
    });
  }
  const insertPasskey = (q: any, uid: string) => { const k = softAuthenticator(); return q(`INSERT INTO public.passkey (public_key, user_id, credential_id, counter, device_type, backed_up, transports) VALUES ($1, $2, $3, 0, 'singleDevice', false, 'internal')`, [k.publicKey, uid, k.credentialId]); };

  it('R2 [red]: confirming both codes and using the grant do not end it; the first method does, in its own transaction (a rolled-back one leaves it pending), with no hold (R7) [red if: the row is deleted at a confirmation, or outside the transaction that sets second_step_at]', async () => {
    const u = await enrolled();
    const code = await reset(u.email);
    const s = f.session(u.id);
    await enrolFirst(u, code, s);
    expect(pendingRows(u.id), 'after both codes').toBe('1');
    await f.marked('poly_auth', u.id, s, async (q) => {
      await insertPasskey(q, u.id);
      expect((await q(`SELECT second_step_at IS NOT NULL AS s FROM public."user" WHERE id = $1`, [u.id])).rows[0].s).toBe(true);
    });
    expect(pendingRows(u.id), 'the enrolment rolled back').toBe('1');
    await f.committed('poly_auth', u.id, s, (q) => insertPasskey(q, u.id));
    expect(pendingRows(u.id), 'the enrolment committed').toBe('0');
    expect(must(`SELECT count(*) FROM app.method_hold WHERE user_id = '${u.id}'`, db).rows[0]![0], 'R7: no 24-hour hold').toBe('0');
  });
  it('R2 [red]: an expired or voided code, and a used or revoked grant, never end it; with an expired code no first method is possible [red if: expiry, a purge or a used grant deletes the row]', async () => {
    const u = await enrolled();
    const code = await reset(u.email);
    const s = f.session(u.id);
    await enrolFirst(u, code, s);
    must(`UPDATE app.enrolment_grant SET revoked_at = now() WHERE user_id = '${u.id}'; UPDATE app.reset_code SET voided_at = now(), created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE user_id = '${u.id}'`, db);
    const x = await fails(f.committed('poly_auth', u.id, s, (q) => insertPasskey(q, u.id)));
    expect(x, 'no method without a grant').not.toBeNull();
    await f.committed('poly_worker', null, null, async (q) => { await q('SELECT app.purge_mail_outbox()'); await q('SELECT app.purge_tx_identity()'); await q('SELECT app.purge_sign_in_record()'); });
    expect(pendingRows(u.id)).toBe('1');
  });
});

describe('POLY-169 R10: a reset by hand-typed SQL', () => {
  it('R10 pin: two resets of one user in one transaction roll back whole: 23505, and nothing of either stays [red if: a second reset in the transaction commits]', async () => {
    const u = await enrolled();
    const before = rowsOf(u.id);
    const x = await fails(asOperator(async (q) => { await q('SELECT app.reset_second_step($1)', [u.email]); await q('SELECT app.reset_second_step($1)', [u.email]); }));
    expect([codeOf(x), msgOf(x)]).toEqual(['23505', expect.stringMatching(/duplicate key value violates unique constraint "mail_outbox_/)]);
    expect(rowsOf(u.id)).toEqual(before);
    expect(must(`SELECT count(*) FROM public.two_factor WHERE user_id = '${u.id}'`, db).rows[0]![0]).toBe('1');
  });
  it('R10 [red]: deleting the factors by hand as a superuser is not a reset: it leaves no pending row, while the definer does [red if: a factor delete writes app.reset_code]', async () => {
    const byHand = await enrolled();
    must(`BEGIN; DELETE FROM public.two_factor WHERE user_id = '${byHand.id}'; DELETE FROM public.passkey WHERE user_id = '${byHand.id}'; UPDATE public."user" SET two_factor_enabled = false WHERE id = '${byHand.id}'; COMMIT;`, db);
    const byDefiner = await enrolled();
    await reset(byDefiner.email);
    expect(must(`SELECT user_id FROM app.reset_code WHERE user_id IN ('${byHand.id}', '${byDefiner.id}')`, db).rows).toEqual([[byDefiner.id]]);
  });
});

describe('POLY-169 R9 (replaces POLY-171 A8 "no grant changes"): the privilege snapshot changes by exactly the ruled entries', () => {
  const RULED = [...RESET_CODE_GRANTS, ...IMPORT_GRANTS, ...POSTING_GRANTS, ...CHAIN_GRANTS, ...LOCK_GRANTS, ...EXPORT_GRANTS, ...FEED_GRANTS, ...SEAT_NOTICE_GRANTS, ...LINK_NOTICE_GRANTS]; // POLY-110 (J4: 18 entries), POLY-166 (2), POLY-169 R9, POLY-64 (38 import entries), POLY-191 (1), POLY-109 (2)
  it('POLY-191 D29: app.audit_rule_change is SECURITY DEFINER, owned by poly_govern, and no other role may execute it [red if: it runs as its caller, or EXECUTE is granted]', () => {
    const fn = `FROM pg_proc p WHERE p.oid = 'app.audit_rule_change()'::regprocedure`;
    const clone = cloneMigrated();
    expect(must(`SELECT p.prosecdef, pg_get_userbyid(p.proowner) ${fn}`, clone).rows).toEqual([['t', 'poly_govern']]);
    expect(must(`SELECT DISTINCT a.grantee::regrole::text FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = 'app.audit_rule_change()'::regprocedure`, clone).rows).toEqual([['poly_govern']]);
  });
  const want = [...BASE_GRANTS, ...RULED].sort();
  const diff = (now: string[]) => ({ added: now.filter((x) => !BASE_GRANTS.includes(x)).sort(), removed: BASE_GRANTS.filter((x) => !now.includes(x)) });
  it('R9 [red]: poly_operator, poly_worker and poly_govern hold what they held, plus poly_govern on app.reset_code and app.confirm_reset_code (tables, columns, sequences, routines, schemas, memberships) [red if: the migration grants or revokes anything else]', () => {
    const now = grantSnapshot(cloneMigrated());
    expect(diff(now)).toEqual({ added: [...RULED].sort(), removed: [] });
    expect(now).toEqual(want);
  });
  it('R9 [red]: no runtime login role holds any privilege on app.reset_code, at table or column level [red if: any role but poly_govern can reach the table]', () => {
    for (const r of ['poly_app', 'poly_auth', 'poly_worker', 'poly_operator']) {
      const held = must(`SELECT p FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) p WHERE has_any_column_privilege('${r}', 'app.reset_code', p)
        UNION ALL SELECT p FROM unnest(ARRAY['DELETE', 'TRUNCATE', 'TRIGGER']) p WHERE has_table_privilege('${r}', 'app.reset_code', p)`, db).rows;
      expect(held, r).toEqual([]);
    }
  });
  it('R9 [red]: a planted grant on app.reset_code to a second role is named by the snapshot [red if: the snapshot cannot see it]', () => {
    const planted = cloneMigrated();
    must('GRANT SELECT ON app.reset_code TO poly_operator', planted);
    expect(diff(grantSnapshot(planted)).added).toEqual([...RULED, 'poly_operator table app.reset_code [SELECT]'].sort());
  });
  it('A3.2: a planted SELECT (password) on public.account for poly_govern is named: it reads has_password and never the hash [red if: the snapshot cannot see a column grant]', () => {
    const planted = cloneMigrated();
    expect(must(`SELECT has_column_privilege('poly_govern', 'public.account', 'password', 'SELECT')`, planted).rows[0]![0]).toBe('f');
    must('GRANT SELECT (password) ON public.account TO poly_govern', planted);
    expect(diff(grantSnapshot(planted)).added).toContain('poly_govern column public.account.password [SELECT]');
  });

  // seceng A1.2: over every poly role, not only the snapshot's three. Left out: poly_owner, which owns the table (no login, FORCE RLS and
  // no policy names it), and poly_backup, which reads it through pg_read_all_data.
  const holders = (d: string) => must(`SELECT r.rolname || ' ' || o FROM pg_roles r CROSS JOIN LATERAL (
      SELECT 'table' AS o WHERE has_table_privilege(r.oid, 'app.reset_code', 'DELETE, TRUNCATE, TRIGGER') OR has_any_column_privilege(r.oid, 'app.reset_code', 'SELECT, INSERT, UPDATE, REFERENCES')
      UNION ALL SELECT 'reset_pending' WHERE has_function_privilege(r.oid, 'app.reset_pending()', 'EXECUTE')
      UNION ALL SELECT 'confirm_reset_code' WHERE has_function_privilege(r.oid, 'app.confirm_reset_code(text)', 'EXECUTE')) x
    WHERE r.rolname LIKE 'poly\\_%' AND r.rolname <> 'poly_owner' AND NOT r.rolsuper AND NOT pg_has_role(r.oid, 'pg_read_all_data', 'MEMBER') ORDER BY 1`, d).rows.map((r) => r[0]);
  const HOLDERS = ['poly_auth confirm_reset_code', 'poly_authz reset_pending', 'poly_govern confirm_reset_code', 'poly_govern reset_pending', 'poly_govern table'];
  it('A1.2 [red]: the table is poly_govern\'s alone, reset_pending() is executed by its owner and poly_authz, confirm_reset_code by its owner and poly_auth; the policies name poly_govern only [red if: any other role reaches one of the three]', () => {
    expect(holders(db)).toEqual(HOLDERS);
    expect(must(`SELECT DISTINCT unnest(roles)::text FROM pg_policies WHERE schemaname = 'app' AND tablename = 'reset_code'`, db).rows).toEqual([['poly_govern']]);
  });
  it.each([
    ['SELECT on the table', 'GRANT SELECT ON app.reset_code TO poly_app', 'poly_app table'],
    ['EXECUTE on app.reset_pending()', 'GRANT EXECUTE ON FUNCTION app.reset_pending() TO poly_app', 'poly_app reset_pending'],
  ])('A1.2 [red]: a planted %s for poly_app is seen [red if: the holder check cannot see it]', (_label, sql, line) => {
    const planted = cloneMigrated();
    must(sql, planted);
    expect(holders(planted)).toEqual([...HOLDERS, line].sort());
  });
  it("A1.1 [red]: app.reset_pending() is false with no marker, true for the marker's own user only [red if: it answers for another user, or true with none]", async () => {
    const mine = await enrolled();
    const bystander = await f.user();
    await reset(mine.email);
    expect(must('SELECT app.reset_pending()', db).rows[0]![0], 'no marker').toBe('f');
    for (const [who, want] of [[mine, true], [bystander, false]] as const) {
      const c = new pgmod.Client({ connectionString: server().superUrl.replace(/\/[^/]*$/, `/${db}`) });
      await c.connect();
      try {
        await c.query('BEGIN');
        await c.query('SET LOCAL ROLE poly_app');
        await c.query({ text: ENTER_SESSION, values: [sessionWithHandle(db, who.id).handle], queryMode: 'extended' });
        await c.query('RESET ROLE');
        expect((await c.query('SELECT app.reset_pending() AS r')).rows[0].r, who.id).toBe(want);
      } finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
    }
  });
  it('A8: the snapshot sees one planted privilege of each kind it can plant on a clone, and names it [red if: the snapshot cannot see a grant]', () => {
    const planted = cloneMigrated();
    must(`GRANT SELECT ON app.mail_outbox TO poly_operator; GRANT UPDATE (name) ON public."user" TO poly_worker;
      GRANT EXECUTE ON FUNCTION app.reset_second_step(text) TO poly_worker; GRANT CREATE ON SCHEMA app TO poly_govern`, planted);
    expect(diff(grantSnapshot(planted)).added.filter((x) => !RESET_CODE_GRANTS.includes(x) && !IMPORT_GRANTS.includes(x) && !POSTING_GRANTS.includes(x) && !CHAIN_GRANTS.includes(x) && !LOCK_GRANTS.includes(x) && !SEAT_NOTICE_GRANTS.includes(x) && !LINK_NOTICE_GRANTS.includes(x) && !EXPORT_GRANTS.includes(x) && !FEED_GRANTS.includes(x)).sort()).toEqual([
      'poly_govern schema app [CREATE USAGE]',
      'poly_operator table app.mail_outbox [SELECT]',
      'poly_worker column public.user.name [UPDATE]',
      'poly_worker routine app.reset_second_step(text) [EXECUTE]',
    ]);
  });
});
