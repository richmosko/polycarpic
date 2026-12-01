// POLY-174 test seam (ruling process/cairn/reviews/POLY-174/ruling.md R1-R3). Test code only.
//  - Definers are called as poly_app with the identity marker of a real session, with or without a fresh step-up stamp: the check is
//    inside the definers (R7.1), so a fixture that issues or accepts needs `fresh`.
//  - Reads for assertions are superuser reads of the tables, never the reader under test.
import { committed, newUser, business, seat, stage, type As } from './founder';
import { sessionWithHandle } from './handle';
import { newToken, tokenHash } from './invitation';
import { must } from './sql';

/** The poly_app identity of `user` on a new session; `fresh` stamps it as Confirm it's you would. */
export const appSession = (db: string, user: string, o: { fresh: boolean }): As & { role: 'poly_app' } =>
  ({ role: 'poly_app', user, session: sessionWithHandle(db, user, { fresh: o.fresh }).id });

export const ISSUE = 'SELECT app.issue_invitation($1, $2, $3) AS id';
export const OWNER_LIST = 'SELECT * FROM app.entity_invitations()';

/** The sole owner's send through the definer, committed; returns the invitation id. */
export const issue = (db: string, by: string, entity: string, email: string, role = 'viewer'): Promise<string> =>
  committed(db, appSession(db, by, { fresh: true }), async (q) => (await q(ISSUE, [entity, email, role])).rows[0].id as string);

/** Where a send was refused (or nowhere, and then it is committed). */
export const tryIssue = (db: string, by: string, entity: string, email: string, role = 'viewer', o: { fresh?: boolean } = {}) =>
  stage(db, appSession(db, by, { fresh: o.fresh !== false }), (q) => q(ISSUE, [entity, email, role]));

/** What app.entity_invitations() answers `user`; reading asks for no stamp. */
export const ownerList = (db: string, user: string): Promise<any[]> =>
  committed(db, appSession(db, user, { fresh: false }), async (q) => (await q(OWNER_LIST)).rows);

/** A Business with its sole owner, a seated manager and a seated viewer. */
export function household(db: string): { owner: string; manager: string; viewer: string; entity: string } {
  const b = business(db);
  const manager = newUser(db).id;
  const viewer = newUser(db).id;
  seat(db, b.entity, manager, 'manager');
  seat(db, b.entity, viewer, 'viewer');
  return { ...b, manager, viewer };
}

let n = 0;
export const address = (): string => `offer-${process.pid}-${++n}-${Math.random().toString(36).slice(2, 7)}@qa.test`;

/** Every row a refused send must leave untouched (R8.2): invitations, memberships, audit events and queued mail, whole. */
export const writes = (db: string): string[] =>
  must(`SELECT
    (SELECT coalesce(string_agg(i::text, E'\\n' ORDER BY i.id), '') FROM public.invitation i),
    (SELECT coalesce(string_agg(m::text, E'\\n' ORDER BY m.id), '') FROM public.membership m),
    (SELECT count(*) FROM public.audit_event),
    (SELECT coalesce(string_agg(o::text, E'\\n' ORDER BY o.id), '') FROM app.mail_outbox o)`, db).rows[0]!;

export type Queued = { id: string; kind: string; userId: string; to: string; payload: any; sentAt: string };
/** The outbox rows addressed to `to`, oldest first. */
export const queuedTo = (db: string, to: string): Queued[] =>
  must(`SELECT id, kind, user_id, to_address, payload::text, coalesce(sent_at::text, '') FROM app.mail_outbox WHERE lower(to_address) = lower('${to}') ORDER BY created_at, id`, db)
    .rows.map(([id, kind, userId, toAddress, payload, sentAt]) => ({ id: id!, kind: kind!, userId: userId!, to: toAddress!, payload: JSON.parse(payload!), sentAt: sentAt! }));

// ---------------------------------------------------------------------------- offer, accept, decline, withdraw
export const OFFER = 'SELECT app.issue_offer($1, $2, $3) AS id';
export const ACCEPT_OFFER = 'SELECT app.accept_offer($1) AS result';
export const DECLINE_OFFER = 'SELECT app.decline_offer($1)';
export const WITHDRAW = 'SELECT app.withdraw_invitation($1)';
export const MY_OFFERS = 'SELECT * FROM app.my_offers()';
export const BY_TOKEN = 'SELECT * FROM app.my_offer_by_token($1::bytea)';

export const offer = (db: string, by: string, entity: string, user: string, role: string): Promise<string> =>
  committed(db, appSession(db, by, { fresh: true }), async (q) => (await q(OFFER, [entity, user, role])).rows[0].id as string);
export const tryOffer = (db: string, by: string, entity: string, user: string, role: string, o: { fresh?: boolean } = {}) =>
  stage(db, appSession(db, by, { fresh: o.fresh !== false }), (q) => q(OFFER, [entity, user, role]));

/**
 * What the worker does at send time, as superuser: a token's hash is set on the row while its mail is unsent. The real arming (the
 * worker's drain and app.arm_invitation) is driven in offers-signup.test.ts. Returns the token.
 */
export function arm(db: string, invitation: string): string {
  const token = newToken();
  const r = must(`UPDATE public.invitation SET token_hash = decode('${tokenHash(token).toString('hex')}', 'hex') WHERE id = '${invitation}' RETURNING 1`, db);
  if (r.rows.length !== 1) throw new Error(`arm: no invitation ${invitation}`);
  return token;
}
export const emailOf = (db: string, user: string): string => must(`SELECT email FROM public."user" WHERE id = '${user}'`, db).rows[0]![0]!;

export type Armed = { id: string; token: string };
/** A send, armed: the invitee can act on it. */
export async function sent(db: string, by: string, entity: string, email: string, role = 'viewer'): Promise<Armed> {
  const id = await issue(db, by, entity, email, role);
  return { id, token: arm(db, id) };
}
export async function offered(db: string, by: string, entity: string, user: string, role: string): Promise<Armed> {
  const id = await offer(db, by, entity, user, role);
  return { id, token: arm(db, id) };
}
/** The invited account accepts; the definer's result ('joined' | 'raised' | 'no_change' | 'setup'). */
export const accept = (db: string, user: string, invitation: string): Promise<string> =>
  committed(db, appSession(db, user, { fresh: true }), async (q) => (await q(ACCEPT_OFFER, [invitation])).rows[0].result as string);
export const tryAccept = (db: string, user: string, invitation: string, o: { fresh?: boolean } = {}) =>
  stage(db, appSession(db, user, { fresh: o.fresh !== false }), (q) => q(ACCEPT_OFFER, [invitation]));
export const tryDecline = (db: string, user: string, invitation: string) => stage(db, appSession(db, user, { fresh: false }), (q) => q(DECLINE_OFFER, [invitation]));
export const tryWithdraw = (db: string, user: string, invitation: string) => stage(db, appSession(db, user, { fresh: false }), (q) => q(WITHDRAW, [invitation]));
export const myOffers = (db: string, user: string): Promise<any[]> => committed(db, appSession(db, user, { fresh: false }), async (q) => (await q(MY_OFFERS)).rows);
export const byToken = (db: string, user: string, token: string): Promise<any[]> =>
  committed(db, appSession(db, user, { fresh: false }), async (q) => (await q(BY_TOKEN, [tokenHash(token)])).rows);

// ---------------------------------------------------------------------------- state, read and shaped as superuser
export type State = { claimed: string; consented: boolean; accepted: boolean; declined: boolean; revoked: string };
export const state = (db: string, id: string): State => {
  const r = must(`SELECT coalesce(claimed_user_id::text, ''), consented_at IS NOT NULL, accepted_at IS NOT NULL, declined_at IS NOT NULL, coalesce(revoked_reason, '') FROM public.invitation WHERE id = '${id}'`, db).rows[0]!;
  return { claimed: r[0]!, consented: r[1] === 't', accepted: r[2] === 't', declined: r[3] === 't', revoked: r[4]! };
};
export const OPEN: State = { claimed: '', consented: false, accepted: false, declined: false, revoked: '' };
export const expire = (db: string, id: string): void => { must(`UPDATE public.invitation SET expires_at = now() - interval '1 minute' WHERE id = '${id}'`, db); };
/** [recipient, kind] of every invitation notice about `entity` (its column or, as A1 reads it, the payload's entity_id), oldest first. */
export const notices = (db: string, entity: string): string[][] =>
  must(`SELECT recipient_user_id, kind FROM public.notification WHERE coalesce(entity_id::text, payload ->> 'entity_id') = '${entity}' AND kind LIKE 'invitation.%' ORDER BY created_at, kind`, db).rows as string[][];
export const settingOf = (db: string, key: string): number => Number(must(`SELECT value FROM app.instance_setting WHERE key = '${key}'`, db).rows[0]![0]);
/** Runs `fn` with one limit set to `value`, then puts the old value back. */
export async function withSetting<T>(db: string, key: string, value: number, fn: () => Promise<T>): Promise<T> {
  const was = settingOf(db, key);
  must(`UPDATE app.instance_setting SET value = ${value} WHERE key = '${key}'`, db);
  try { return await fn(); } finally { must(`UPDATE app.instance_setting SET value = ${was} WHERE key = '${key}'`, db); }
}
/**
 * Lifts the instance's daily invitation-mail limit (seeded 50) in a suite's own database: one file sends more than that, and a send past
 * it queues nothing, so its row can never be armed. The limit itself is tested with a value set by the test (offers.test.ts).
 */
export const uncapInstanceMail = (db: string): void => { must(`UPDATE app.instance_setting SET value = 100000 WHERE key = 'invite_mails_per_instance_day'`, db); };

export const liveRow =(db: string, token: string): boolean =>
  must(`SELECT app.invitation_live(decode('${tokenHash(token).toString('hex')}', 'hex'))`, db).rows[0]![0] === 't';
