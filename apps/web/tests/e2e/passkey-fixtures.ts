// POLY-169 fixtures: the users serve.ts seeds for the passkey, offer, viewer-gate and idle specs, and Chromium's virtual authenticator over
// CDP. Plain node ESM (the e2e server runs under node). Everything is a superuser fixture; sign-ins in the specs are the real handler's.
import { createHash, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { ownPerson } from './reset-fixtures.ts';

export type PasskeyUser = { id: string; email: string; passkeyId: string; credentialId: string; privateKey: string; userHandle: string; rpId: string };

/** The code the operator "reads out" to rita. */
export const READ_OUT = '49201857';

type Seed = {
  db: string; origin: string; sharedEntityId: string; ownerId: string; hash: string; outDir: string;
  must: (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
  asUserSql: (uid: string, db: string) => string;
  softAuthenticator: (origin: string) => { credentialId: string; publicKey: string; privateKeyPkcs8: string };
};

export function seedPasskeyUsers(o: Seed): void {
  const user = (key: string, name: string): string => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', '${key}@e2e.test', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return id;
  };
  const seat = (id: string) => o.must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${o.sharedEntityId}', '${id}', 'viewer')`, o.db);
  // Viewers seated on someone else's entity with no second step (seceng A2). serve.ts then resets each by the operator's path, which is
  // what holds them on the set-up page (POLY-166). One per spec file.
  seat(user('vera', 'Vera Viewer'));
  seat(user('vigo', 'Vigo Viewer'));
  seat(user('vilma', 'Vilma Viewer'));
  // The same for the idle spec's set-up page, and a user with only their own Person for its dashboard.
  seat(user('idlev', 'Ivy Idle'));
  user('idle', 'Ian Idle');
  // A new invitee: the viewer invitation is claimed and pending, with no membership row, so nothing gates them.
  const pend = user('pend', 'Penny Pending');
  // POLY-174 (SC C2.2): "pending" is a row they accepted (consented_at): a claim alone is neither seated at set-up nor shown as waiting.
  o.must(`INSERT INTO public.invitation (entity_id, email, role, inviter_user_id, token_hash, expires_at, claimed_user_id, claimed_at, consented_at) VALUES ('${o.sharedEntityId}', 'pend@e2e.test', 'viewer', '${o.ownerId}', decode('${createHash('sha256').update(randomBytes(32)).digest('hex')}', 'hex'), now() + interval '1 day', '${pend}', now(), now())`, o.db);
  // POLY-177 (row 177-4): two accepted invitations that wait on set-up, so the waiting page offers "Decline one" and opens Notifications.
  const pend2 = user('pend2', 'Pia Pending');
  const second = o.must(`BEGIN; SET LOCAL session_replication_role = replica; INSERT INTO public.entity (type_id, name, tax_classification, founding_owner_user_id) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Second Co', 'business_pass_through', '${o.ownerId}') RETURNING id; COMMIT;`, o.db);
  const secondId = (second.rows[0] ?? o.must(`SELECT id FROM public.entity WHERE name = 'Second Co'`, o.db).rows[0])![0]!;
  for (const entity of [o.sharedEntityId, secondId]) o.must(`INSERT INTO public.invitation (entity_id, email, role, inviter_user_id, token_hash, expires_at, claimed_user_id, claimed_at, consented_at) VALUES ('${entity}', 'pend2@e2e.test', 'viewer', '${o.ownerId}', decode('${createHash('sha256').update(randomBytes(32)).digest('hex')}', 'hex'), now() + interval '1 day', '${pend2}', now(), now())`, o.db);
  // The offer: a password and no second step, own Person only.
  user('olly', 'Olly Offer');
  user('odile', 'Odile Offer');
  // The set-up dialog's answer to each status (A5.4; planted at the browser, so no limiter and no state).
  user('dina', 'Dina Dialog');
  // An operator reset is pending, with a read-out code the spec knows (R1: sha256 of code ':' row id). A superuser row, as the definer writes it.
  const rita = user('rita', 'Rita Reset');
  ownPerson(o, rita, 'Rita Reset'); // before the pending row: a real account has its Person from sign-up
  o.must(`WITH n AS (SELECT gen_random_uuid() AS id) INSERT INTO app.reset_code (user_id, id, code_hash, expires_at) SELECT '${rita}', n.id, sha256(convert_to('${READ_OUT}:' || n.id::text, 'UTF8')), now() + interval '30 minutes' FROM n`, o.db);
  // Invitations for Sign up: one to the shared entity (the waiting state), one from the operator with no entity (the plain offer).
  const tokens: Record<string, string> = {};
  for (const [key, entity] of [['entity', o.sharedEntityId], ['operator', null]] as const) {
    const bytes = randomBytes(32);
    o.must(`INSERT INTO public.invitation (entity_id, email, role, ${entity ? 'inviter_user_id' : 'issued_via'}, token_hash, expires_at) VALUES (${entity ? `'${entity}'` : 'NULL'}, 'signup-${key}@e2e.test', 'viewer', ${entity ? `'${o.ownerId}'` : `'operator'`}, decode('${createHash('sha256').update(bytes).digest('hex')}', 'hex'), now() + interval '1 day')`, o.db);
    tokens[key] = bytes.toString('base64url');
  }
  writeFileSync(join(o.outDir, 'signup-invitations.json'), JSON.stringify(tokens), { mode: 0o600 });
  // One passkey each: the button's two transports, the user-verification refusal, a held key, a key the server does not know, and one for the client-address spec (a passkey's counter rises with each sign-in, so no two specs share one).
  const keyed: Record<string, PasskeyUser> = {};
  for (const key of ['pkint', 'pkusb', 'pkuv', 'pkheld', 'pkgone', 'pkaddr'] as const) {
    const id = user(key, `${key} passkey`);
    const k = o.softAuthenticator(o.origin);
    const passkeyId = o.must(`INSERT INTO public.passkey (name, public_key, user_id, credential_id, counter, device_type, backed_up, transports) VALUES ('${key}', '${k.publicKey}', '${id}', '${k.credentialId}', 0, 'singleDevice', false, '${key === 'pkusb' ? 'usb' : 'internal'}') RETURNING id`, o.db).rows[0]![0]!;
    o.must(`UPDATE public."user" SET second_step_at = now() WHERE id = '${id}'`, o.db);
    keyed[key] = { id, email: `${key}@e2e.test`, passkeyId, credentialId: k.credentialId, privateKey: k.privateKeyPkcs8, userHandle: Buffer.from(id).toString('base64'), rpId: new URL(o.origin).hostname };
  }
  o.must(`INSERT INTO app.method_hold (user_id, method, passkey_id, usable_at, mail_id) VALUES ('${keyed.pkheld!.id}', 'passkey', '${keyed.pkheld!.passkeyId}', now() + interval '24 hours', gen_random_uuid())`, o.db);
  // pkgone's row is removed: the device still holds the credential, the server does not.
  o.must(`BEGIN; SET LOCAL session_replication_role = replica; DELETE FROM public.passkey WHERE id = '${keyed.pkgone!.passkeyId}'; COMMIT;`, o.db);
  writeFileSync(join(o.outDir, 'passkey-users.json'), JSON.stringify(keyed), { mode: 0o600 });
}

/** A ctap2 authenticator with resident keys in the page's Chromium, holding `credential` when one is given. */
export async function virtualAuthenticator(page: Page, o: { transport?: 'internal' | 'usb'; userVerified?: boolean; credential?: PasskeyUser } = {}) {
  const client = await page.context().newCDPSession(page);
  await client.send('WebAuthn.enable');
  const { authenticatorId } = await client.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: o.transport ?? 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: o.userVerified ?? true, automaticPresenceSimulation: true } });
  const c = o.credential;
  // CDP takes standard base64; the seed stores base64url.
  if (c) await client.send('WebAuthn.addCredential', { authenticatorId, credential: { credentialId: Buffer.from(c.credentialId, 'base64url').toString('base64'), isResidentCredential: true, rpId: c.rpId, privateKey: c.privateKey, userHandle: c.userHandle, signCount: 0 } });
  return { client, authenticatorId };
}
