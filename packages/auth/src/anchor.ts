// The second-step anchor (POLY-89 R2): the emailed code that first enrolment rests on. A BetterAuth plugin, so it moves to the sign-in
// service with BetterAuth (stage 2). Three routes, each for a signed-in user with no second step yet:
//   POST /second-step/send-code           password (or, with no password, a session under 5 minutes old) -> a code by mail, before commit
//   POST /second-step/confirm-reset-code  after an operator reset only: the code the operator read out (POLY-169 R4)
//   POST /second-step/confirm-code        the mailed code -> an enrolment grant for this session
// The database is the proof (app.issue_email_challenge, app.confirm_email_challenge); the password half is this file's, because
// Postgres cannot check a password. The answer to send-code is the same whether a code was sent or suppressed (R2, S8).
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint, sessionMiddleware } from 'better-auth/api';
import type { Senders } from './mail.ts';
import { lockBandHook } from './lock-band.ts';
import { passkeyAnswerHooks, type SignInLog } from './passkey-sign-in.ts';
import { noteTotpStepHook, reauthEndpoints } from './reauth.ts';
import { createRoutingPool } from './routing-pool.ts';

/** The answer a refused-but-counted confirm gives: the request transaction commits (the attempt is recorded), the status is 403. */
export const COMMIT_HEADER = 'x-poly-commit';

const pool = createRoutingPool();
const FRESH_SESSION_MS = 5 * 60_000;

const asRows = <T>(r: unknown): T[] => (r as { rows: T[] }).rows;

/** The flip, by the definer (R3 #1): the exact parameter-bound call, on the request's transaction. */
export async function setTwoFactorEnabled(on: boolean): Promise<void> {
  await pool.query('SELECT app.set_two_factor_enabled($1)', [on]);
}

/** True when the marker's user holds a live grant for the marker's session (the enrolment class, R5). */
export async function enrolmentGrantLive(): Promise<boolean> {
  const rows = asRows<{ enrolment_grant_live: boolean }>(await pool.query('SELECT app.enrolment_grant_live()', []));
  return rows[0]?.enrolment_grant_live === true;
}

/** `r•••@e•••.com`: enough to recognise the address, never the local part (POLY-150 R3). */
const maskEmail = (email: string): string => {
  const [local = '', domain = ''] = email.split('@');
  const dot = domain.lastIndexOf('.');
  return `${local.slice(0, 1)}***@${domain.slice(0, 1)}***${dot > 0 ? domain.slice(dot) : ''}`;
};

const refusal = (status: number, code: string): Response =>
  new Response(JSON.stringify({ code, message: code }), { status, headers: { 'content-type': 'application/json', [COMMIT_HEADER]: '1' } });

export function secondStepAnchor(opts: { senders: Senders; log: SignInLog }): BetterAuthPlugin {
  const { senders } = opts;
  return {
    id: 'second-step-anchor',
    hooks: { after: [lockBandHook, noteTotpStepHook, ...passkeyAnswerHooks(opts.log)] }, // POLY-150 D6 (b); POLY-169 B3, B6, K2, K4
    endpoints: {
      ...reauthEndpoints(),
      sendSecondStepCode: createAuthEndpoint('/second-step/send-code', { method: 'POST', use: [sessionMiddleware] }, async (ctx) => {
        // POLY-150 R3: no mailer, no answer to anything else: the same 503 for every caller, before the body, the password or the cap.
        if (!senders.mailer) {
          return new Response(JSON.stringify({ code: 'mailer_unavailable' }), { status: 503, headers: { 'content-type': 'application/json', [COMMIT_HEADER]: '1' } });
        }
        const { user, session } = ctx.context.session;
        // POLY-174 E1: the code goes to the account's own address, which no login role can change, verified or not: a password
        // sign-up leaves email_verified false, and this code is what proves the mailbox. Passing it does not set the flag.
        const password = (ctx.body as { password?: unknown } | undefined)?.password;
        const accounts = await ctx.context.internalAdapter.findAccounts(user.id);
        const credential = accounts.find((a) => a.providerId === 'credential' && a.password);
        if (credential) {
          // The password half of the anchor.
          if (typeof password !== 'string' || !(await ctx.context.password.verify({ hash: credential.password!, password }))) {
            throw new APIError('FORBIDDEN', { code: 'invalid_password', message: 'invalid_password' });
          }
        } else if (Date.now() - new Date(session.createdAt).getTime() > FRESH_SESSION_MS) {
          // No password: the session must be a fresh sign-in (a magic link makes one). The mailbox alone, as email is the recovery root (C-e).
          throw new APIError('FORBIDDEN', { code: 'recent_sign_in_required', message: 'recent_sign_in_required' });
        }
        // R1.8: the cap is decided before the challenge is issued, so a capped request writes no challenge row. The count is kept if the send fails.
        if (!senders.allow(user.email, user.id)) {
          return new Response(JSON.stringify({ code: 'mail_capped', message: 'mail_capped' }), { status: 429, headers: { 'content-type': 'application/json' } });
        }
        const rows = asRows<{ issue_email_challenge: string | null }>(await pool.query('SELECT app.issue_email_challenge($1)', ['first_enrolment']));
        const code = rows[0]?.issue_email_challenge ?? null;
        if (code !== null) {
          // Before commit: a failed send rolls the challenge back.
          try {
            await senders.sendCode({ email: user.email, code });
          } catch (e) {
            // POLY-169 (seceng's ruling): the send, and only the send, has its own answer, so the page can say the mail did not go.
            // No commit header. The answer and the log carry no provider text, address or message: the error's type and code, and the
            // provider's HTTP status when it answered (A5.2; a timeout has none, as mail.ts's mail.failed).
            const x = e as { name?: unknown; code?: unknown; status?: unknown } | null;
            opts.log('mail.failed', {
              err: { type: typeof x?.name === 'string' ? x.name : 'Error', ...(typeof x?.code === 'string' ? { code: x.code } : {}) },
              ...(typeof x?.status === 'number' ? { status: x.status } : {}),
            });
            return new Response(JSON.stringify({ code: 'mail_send_failed', message: 'mail_send_failed' }), { status: 502, headers: { 'content-type': 'application/json' } });
          }
        }
        return ctx.json({ status: true, sentTo: maskEmail(user.email) });
      }),
      // R3.7: the mailed cancel link's POST. No session middleware; the handler runs it with no marker (NO_MARKER). One answer for every refusal.
      cancelMethodHold: createAuthEndpoint('/second-step/cancel-hold', { method: 'POST' }, async (ctx) => {
        const invalid = () => new APIError('BAD_REQUEST', { code: 'cancel_link_invalid', message: 'cancel_link_invalid' });
        const token = (ctx.body as { token?: unknown } | undefined)?.token;
        if (typeof token !== 'string') throw invalid();
        const rows = asRows<{ cancel_method_hold: boolean }>(await pool.query('SELECT app.cancel_method_hold($1)', [token]));
        if (rows[0]?.cancel_method_hold !== true) throw invalid();
        return ctx.json({ status: true });
      }),
      // POLY-169 R4: the code the operator read out after a reset. The page sends it before the mailed code (the database mints no grant
      // otherwise). One answer for every refusal, with the commit header: the definer's count of a wrong entry must commit.
      confirmSecondStepResetCode: createAuthEndpoint('/second-step/confirm-reset-code', { method: 'POST', use: [sessionMiddleware] }, async (ctx) => {
        const given = (ctx.body as { code?: unknown } | undefined)?.code;
        const code = typeof given === 'string' ? given.replace(/ /g, '') : '';
        // A malformed entry can never be right: it is refused here (and by the definer) and counts for nothing.
        if (!/^[0-9]{8}$/.test(code)) return refusal(403, 'invalid_code');
        const rows = asRows<{ confirm_reset_code: boolean }>(await pool.query('SELECT app.confirm_reset_code($1)', [code]));
        if (rows[0]?.confirm_reset_code !== true) return refusal(403, 'invalid_code');
        return ctx.json({ status: true });
      }),
      confirmSecondStepCode: createAuthEndpoint('/second-step/confirm-code', { method: 'POST', use: [sessionMiddleware] }, async (ctx) => {
        const code = (ctx.body as { code?: unknown } | undefined)?.code;
        if (typeof code !== 'string') throw new APIError('BAD_REQUEST', { code: 'invalid_code', message: 'invalid_code' });
        const rows = asRows<{ confirm_email_challenge: boolean }>(await pool.query('SELECT app.confirm_email_challenge($1)', [code]));
        if (rows[0]?.confirm_email_challenge !== true) return refusal(403, 'invalid_code');
        return ctx.json({ status: true });
      }),
    },
  };
}
