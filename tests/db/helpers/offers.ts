// POLY-174 test seam (ruling process/cairn/reviews/POLY-174/ruling.md R1-R3). Test code only.
//  - Definers are called as poly_app with the identity marker of a real session, with or without a fresh step-up stamp: the check is
//    inside the definers (R7.1), so a fixture that issues or accepts needs `fresh`.
//  - Reads for assertions are superuser reads of the tables, never the reader under test.
import { committed, newUser, business, seat, stage, type As } from './founder';
import { sessionWithHandle } from './handle';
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
