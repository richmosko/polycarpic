// The Playwright webServer command (POLY-86 ruling R10). It stands in for a globalSetup, because Playwright starts the web
// server before globalSetup runs and the server needs its database at start. Order: a disposable Postgres (the db battery's
// harness), the migrated schema, ONE user seeded here and signed in through BetterAuth in this process, the browser state
// written to tests/e2e/.auth/user.json, then `vite build` and `vite preview` with the configuration passed as env.
// Nothing in apps/web or packages/auth reads a variable for this: the invitation check is untouched (seceng S18).
import { generateKeyPairSync } from 'node:crypto';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cloneMigrated, dbEnv, setRolePasswords } from '../../../../tests/db/helpers/api.ts';
import { ensureBootstrapLockDir, releaseBootstrapLockDir } from '../../../../tests/db/helpers/bootstrap-lock.ts';
import { asUserSql } from '../../../../tests/db/helpers/marker.ts';
import { must, startServer } from '../../../../tests/db/helpers/pg.ts';

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.E2E_PORT ?? 4173);
const origin = `http://localhost:${port}`;
const NAME = 'Ada Lovelace';
const EMAIL = 'ada@e2e.test';
const PASSWORD = 'e2e correct horse battery staple';

const { server, stop: stopServer } = startServer();
process.env.POLY_TEST_SERVER = JSON.stringify(server);
// Outside vitest's globalSetup, so this entry point makes the bootstrap lock directory itself (the lock throws when it is unset).
ensureBootstrapLockDir();
let stopped = false;
const stop = () => { if (stopped) return; stopped = true; stopServer(); releaseBootstrapLockDir(); };
// The database container is this process's alone, so every way out stops it: a throw while seeding ('exit' runs after it; stop() is
// synchronous), and Playwright's shutdown, which signals SIGTERM only because playwright.config.ts asks it to (it SIGKILLs by default,
// which no handler sees). Until the previews are up, a signal exits; after that `done` below also stops the children.
process.on('exit', stop);
const early = () => process.exit(1);
process.on('SIGTERM', early);
process.on('SIGINT', early);
setRolePasswords();
const db = cloneMigrated();

const secretFile = join(mkdtempSync(join(tmpdir(), 'poly86-e2e-')), 'auth_secret');
writeFileSync(secretFile, 'e2e-auth-secret-0123456789abcdef0123456789abcdef\n');
const authPort = port + 1000; // the sign-in service's one listener (POLY-153 R9: the internal /session listener is gone)
// POLY-194f: the key that protects provider sign-ins (a public key only: web seals to it and never opens), so linking is switched on for connections.spec.ts.
const linkKeyFile = join(dirname(secretFile), 'credential_public_key');
const linkPublic = generateKeyPairSync('x25519').publicKey.export({ type: 'spki', format: 'der' }).subarray(-32); // generated at run time; nothing key-like is tracked (KP20)
writeFileSync(linkKeyFile, `k1 ${linkPublic.toString('base64url')}\n`);
const common = { APP_ENV: 'development', TLS_MODE: 'private-ca', PUBLIC_ORIGIN: origin };
// Web holds no auth secret (R1.3) and no address of the service's internal listener (POLY-153 R9).
const appEnv = { ...dbEnv('poly_app', db), ...common, AUTH_PUBLIC_PORT: String(authPort) };
const authEnv = { ...dbEnv('poly_auth', db), ...common, AUTH_SECRET_FILE: secretFile, AUTH_PUBLIC_PORT: String(authPort) };
Object.assign(process.env, appEnv);

// In-process sign-in through the same exported configuration the app uses.
const { e2eAuth, storageCookies, cookieHeader } = await import('../../../../tests/db/helpers/e2e-auth.ts');
const { totp } = await import('../../../../tests/db/helpers/totp.ts');
const { softAuthenticator } = await import('../../../../tests/db/helpers/webauthn.ts');
// The seed's own delivery stand-in (POLY-150 R4): the in-process service sends second-step codes here; the running service's stand-in is auth-entry.ts.
const sent: { email: string; code: string }[] = [];
const auth = await e2eAuth(db, origin, 'e2e-auth-secret-0123456789abcdef0123456789abcdef', async (m) => { sent.push(m); });
const { close } = auth;
const hash = await auth.hash(PASSWORD);
// POLY-205 (ruling §12): no worker runs here, so k1 is seeded as the superuser, as the worker's publish leaves it. Link refuses a key that is not published; connections.spec.ts retires and restores this row to see the switched-off page.
must(`INSERT INTO app.credential_public_key (key_id, public_key) VALUES ('k1', decode('${linkPublic.toString('hex')}', 'hex'))`, db);
const id = must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${NAME}', '${EMAIL}', true) RETURNING id`, db).rows[0]![0];
must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${hash}')`, db);
const signed = await auth.signIn(EMAIL, PASSWORD);
// Each cookie keeps its own Path: __Secure-better-auth.session_token at /api/auth, __Host-poly_handle at / (POLY-153 R10).
const cookies = storageCookies(signed);
if (!cookies.some((c) => c.name === '__Host-poly_handle') || !cookies.some((c) => c.name.startsWith('__Secure-better-auth.') && c.path === '/api/auth')) { stop(); throw new Error('the seeded sign-in did not set both cookies'); }
// A second session, so the Sessions spec can end another session. The step-up stamp it needs is NOT written here: this seed runs before `vite build`,
// and a slow build outlived the 5-minute window. The spec writes it (support.ts stampStepUp) right before its action (POLY-137 R8).
await auth.signIn(EMAIL, PASSWORD);
// POLY-89 (R7), POLY-166: managers and viewers of a shared entity. The entity belongs to an
// enrolled owner (a verified factor and the flag as superuser, then the Business as poly_app under the marker, as the db fixtures do).
const OWNER_ID = must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('Grace Owner', 'owner@e2e.test', true) RETURNING id`, db).rows[0]![0]!;
must(`BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${OWNER_ID}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${OWNER_ID}'; COMMIT;`, db);
const SHARED = must(`BEGIN; ${asUserSql(OWNER_ID, db)}
  -- POLY-209: bare keeps this fixture's chart as before 0060
  INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Shared Co', 'business_pass_through', 'bare');
  SELECT id FROM public.entity WHERE name = 'Shared Co'; COMMIT;`, db, { role: 'poly_app' }).rows.at(-1)![0]!;
// A manager with no second step, seated by a superuser statement (R1.3 as amended). On its own that user is only locked (POLY-166).
const addManager = (name: string, email: string): string => {
  const uid = must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', '${email}', true) RETURNING id`, db).rows[0]![0]!;
  must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${uid}', 'credential', '${uid}', '${hash}')`, db);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${SHARED}', '${uid}', 'manager')`, db);
  return uid;
};
// A user the set-up page holds is made by the operator's reset (reset-fixtures.ts), before they sign in: the reset ends every session.
const { operatorReset, ownPerson } = await import('./reset-fixtures.ts');
const resetCodes: Record<string, string> = {};
const hold = (key: string, userId: string, email: string, name: string): void => {
  ownPerson({ db, must, asUserSql }, userId, name);
  resetCodes[key] = operatorReset(db, email);
};
hold('manager', addManager('Manny Manager', 'manager@e2e.test'), 'manager@e2e.test', 'Manny Manager');
mkdirSync(join(here, '.auth'), { recursive: true });
// A fresh run: no ledger, no outbox, no flow records from the last one.
for (const f of ['limiter.json', 'outbox.jsonl', 'flows.jsonl', 'slot-waits.jsonl', 'slot-calls.jsonl']) writeFileSync(join(here, '.auth', f), f === 'limiter.json' ? '{}' : '', { mode: 0o600 });
const writeSecret = (name: string, v: unknown) => writeFileSync(join(here, '.auth', name), JSON.stringify(v), { mode: 0o600 });
writeSecret('db.json', { db, server }); // the database and server the specs' own helpers reach (support.ts stampStepUp)
const state = (res: Response) => ({ cookies: storageCookies(res), origins: [] });
const need = (r: Response, what: string): Response => { if (!r.ok) { stop(); throw new Error(`seed: ${what} answered ${r.status}`); } return r; };

// POLY-150 R9: one user per state-changing spec, so specs share no state. Enid and Lou: managers whose second step the operator reset, so
// the gate holds them; Pia: none. All signed in here
// (the sign-in limiter is 5 a minute for one address across the suite, so a spec that is not about signing in starts from a state file).
// Pia, Fay (the client-address spec's own user) and Vic hold no seat on a shared entity (R9 spec 2 has Pia open /entities and see the message).
const addPlain = (name: string, email: string): void => {
  const uid = must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', '${email}', true) RETURNING id`, db).rows[0]![0]!;
  must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${uid}', 'credential', '${uid}', '${hash}')`, db);
};
for (const [key, name, held] of [['enid', 'Enid Enrol', true], ['pia', 'Pia Passkey', false], ['fay', 'Fay Address', false], ['vic', 'Vic Viewer', false], ['lou', 'Lou Order', true]] as const) {
  if (held) hold(key, addManager(name, `${key}@e2e.test`), `${key}@e2e.test`, name); else addPlain(name, `${key}@e2e.test`);
  writeFileSync(join(here, '.auth', `${key}.json`), JSON.stringify(state(need(await auth.signIn(`${key}@e2e.test`, PASSWORD), `${key} sign-in`))));
}
// A TOTP factor enrolled through the real handler: password, emailed code (the in-process stand-in), enable, verify.
async function enrolTotp(email: string): Promise<{ secret: string; backupCodes: string[]; verified: Response }> {
  const cookie = cookieHeader('', need(await auth.signIn(email, PASSWORD), `${email} sign-in`));
  sent.length = 0;
  need(await auth.call('/second-step/send-code', { password: PASSWORD }, cookie), 'send-code');
  const code = sent.find((m) => m.email.toLowerCase() === email)!.code;
  need(await auth.call('/second-step/confirm-code', { code }, cookie), 'confirm-code');
  const en = need(await auth.call('/two-factor/enable', { password: PASSWORD }, cookie), 'enable');
  const j = (await en.json()) as { totpURI: string; backupCodes: string[] };
  const secret = new URL(j.totpURI).searchParams.get('secret')!;
  return { secret, backupCodes: j.backupCodes, verified: need(await auth.call('/two-factor/verify-totp', { code: totp(secret) }, cookie), 'verify-totp') };
}
// Tess: a manager with TOTP (specs 3, 4). Her secret and backup codes go to .auth/ for the spec's totp() helper.
addManager('Tess Totp', 'tess@e2e.test');
const tess = await enrolTotp('tess@e2e.test');
writeSecret('tess.json', { email: 'tess@e2e.test', password: PASSWORD, secret: tess.secret, backupCodes: tess.backupCodes });
// POLY-265 (walking the app by hand): `--print-mfa-secret` on this command's own argument list prints Tess's TOTP secret, once, so an authenticator app can enrol it.
// An argument, never an environment variable: CI and deploy set environment (ci.yml, the compose files) but never pass arguments to this entry point; the Playwright
// webServer command (playwright.config.ts) names none, and a test pins that.
if (process.argv.includes('--print-mfa-secret')) console.log(`walk: tess@e2e.test TOTP secret ${tess.secret}`);
// Sven: a manager with TOTP for the safeNext spec (POLY-161 R13), so no other spec's wrong-code count or replay window is shared with it.
addManager('Sven Safenext', 'safe@e2e.test');
const sven = await enrolTotp('safe@e2e.test');
writeSecret('safe.json', { email: 'safe@e2e.test', password: PASSWORD, secret: sven.secret, backupCodes: sven.backupCodes });
// Kay: a manager with a passkey only (spec 5). The credential is made by the software authenticator for THIS origin; its key goes to .auth/
// so the spec can load the same credential into Chromium's virtual authenticator.
const kayId = addManager('Kay Passkey', 'kay@e2e.test');
const kayKey = softAuthenticator(origin);
must(`INSERT INTO public.passkey (name, public_key, user_id, credential_id, counter, device_type, backed_up, transports) VALUES ('Kay laptop', '${kayKey.publicKey}', '${kayId}', '${kayKey.credentialId}', 0, 'singleDevice', false, 'internal')`, db);
must(`UPDATE public."user" SET second_step_at = now() WHERE id = '${kayId}'`, db);
writeSecret('kay.json', { email: 'kay@e2e.test', password: PASSWORD, credentialId: kayKey.credentialId, privateKey: kayKey.privateKeyPkcs8, userHandle: Buffer.from(kayId).toString('base64'), rpId: new URL(origin).hostname });
// Pk2 (POLY-181): a second passkey-only manager for the held page's passkey-success and passkey-failure specs. A passkey sign-in raises the stored
// sign counter, and a virtual authenticator loaded with signCount 0 is then refused, so two specs that sign in with one passkey fail by order.
const pk2Id = addManager('Pia Key Two', 'pk2@e2e.test');
const pk2Key = softAuthenticator(origin);
must(`INSERT INTO public.passkey (name, public_key, user_id, credential_id, counter, device_type, backed_up, transports) VALUES ('Second laptop', '${pk2Key.publicKey}', '${pk2Id}', '${pk2Key.credentialId}', 0, 'singleDevice', false, 'internal')`, db);
must(`UPDATE public."user" SET second_step_at = now() WHERE id = '${pk2Id}'`, db);
writeSecret('pk2.json', { email: 'pk2@e2e.test', password: PASSWORD, credentialId: pk2Key.credentialId, privateKey: pk2Key.privateKeyPkcs8, userHandle: Buffer.from(pk2Id).toString('base64'), rpId: new URL(origin).hostname });
// Una: TOTP and a passkey whose NAME is script-like (RC4), signed in, with a step-up stamp older than 5 minutes (specs 8, 9; R6's interim dialog).
const unaId = addManager('Una Both', 'una@e2e.test');
const una = await enrolTotp('una@e2e.test');
const unaKey = softAuthenticator(origin);
const XSS = '<img src=x onerror=window.__xss=1>';
must(`INSERT INTO public.passkey (name, public_key, user_id, credential_id, counter, device_type, backed_up, transports) VALUES ('${XSS}', '${unaKey.publicKey}', '${unaId}', '${unaKey.credentialId}', 0, 'singleDevice', false, 'internal')`, db);
must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.session SET recent_auth_at = now() - interval '1 hour' WHERE user_id = '${unaId}'; COMMIT;`, db);
writeFileSync(join(here, '.auth', 'una.json'), JSON.stringify(state(una.verified)));
writeSecret('una-secrets.json', { email: 'una@e2e.test', secret: una.secret, backupCodes: una.backupCodes, credentialId: unaKey.credentialId, publicKey: unaKey.publicKey, passkeyName: XSS });
// Confirm it's you (Addendum 3 T10): managers with an authenticator app AND a passkey, signed in, with a step-up stamp older than 5 minutes.
// Rex re-checks by code (a wrong code first); Kit re-checks by passkey through Chromium's virtual authenticator (his credential is exported to .auth/).
const reauthUsers: Record<string, unknown> = {};
for (const key of ['rex', 'kit'] as const) {
  const email = `${key}@e2e.test`;
  const id = addManager(`${key[0]!.toUpperCase()}${key.slice(1)} Recheck`, email);
  const f = await enrolTotp(email);
  const pk = softAuthenticator(origin);
  must(`INSERT INTO public.passkey (name, public_key, user_id, credential_id, counter, device_type, backed_up, transports) VALUES ('${key} key', '${pk.publicKey}', '${id}', '${pk.credentialId}', 0, 'singleDevice', false, 'internal')`, db);
  must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.session SET recent_auth_at = now() - interval '1 hour' WHERE user_id = '${id}'; COMMIT;`, db);
  writeFileSync(join(here, '.auth', `${key}.json`), JSON.stringify(state(f.verified)));
  reauthUsers[key] = { email, secret: f.secret, passkeyName: `${key} key`, credentialId: pk.credentialId, privateKey: pk.privateKeyPkcs8, userHandle: Buffer.from(id).toString('base64'), rpId: new URL(origin).hostname };
}
writeSecret('reauth-users.json', reauthUsers);
// Locked users for the lock-band checks (R7, D6 b): a TOTP factor whose lock has the given minutes left, set by a superuser statement in replica mode (the
// guard does not fire), one user per band plus one for the fallback (the spec removes the band from the response).
const lockUsers: Record<string, { email: string; secret: string }> = {};
for (const [key, minutes] of [['lock30', 30], ['lock120', 120], ['lock600', 600], ['lockfb', 30], ['lockexp', 30]] as const) {
  const email = `${key}@e2e.test`;
  const id = must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${key}', '${email}', true) RETURNING id`, db).rows[0]![0]!;
  must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${hash}')`, db);
  const f = await enrolTotp(email);
  must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.two_factor SET locked_until = clock_timestamp() + interval '${minutes} minutes' WHERE user_id = '${id}'; COMMIT;`, db);
  lockUsers[key] = { email, secret: f.secret };
}
writeSecret('lock-users.json', lockUsers);
// POLY-169 (passkey-fixtures.ts): one user per spec case, so no case shares a session, a passkey counter or a hold.
const { seedPasskeyUsers } = await import('./passkey-fixtures.ts');
seedPasskeyUsers({ db, origin, sharedEntityId: SHARED, ownerId: OWNER_ID, hash, outDir: join(here, '.auth'), must, softAuthenticator });
// POLY-166: the seated viewers the set-up page holds, one per spec file (viewer-gate, passkey-offer, settings-narrow, keepalive).
for (const [key, name] of [['vera', 'Vera Viewer'], ['vigo', 'Vigo Viewer'], ['vilma', 'Vilma Viewer'], ['idlev', 'Ivy Idle']] as const) {
  hold(key, must(`SELECT id FROM public."user" WHERE email = '${key}@e2e.test'`, db).rows[0]![0]!, `${key}@e2e.test`, name);
}
// Rita: a reset pending and no Person, the account a first load has to cope with (POLY-166 Addendum 4).
resetCodes.rita = operatorReset(db, 'rita@e2e.test');
for (const key of ['vera', 'vigo', 'vilma', 'pend', 'pend2', 'idle', 'idlev', 'dina', 'rita'] as const) writeSecret(`${key}.json`, state(need(await auth.signIn(`${key}@e2e.test`, PASSWORD), `${key} sign-in`)));
writeSecret('reset-codes.json', resetCodes);
// POLY-166 (locked-entities.spec.ts): managers with no second step and no reset: only locked. Lola only looks; Nils enrols.
for (const [key, name] of [['lola', 'Lola Locked'], ['nils', 'Nils Locked']] as const) {
  addManager(name, `${key}@e2e.test`);
  writeSecret(`${key}.json`, state(need(await auth.signIn(`${key}@e2e.test`, PASSWORD), `${key} sign-in`)));
}
// Hilda has an authenticator app and is signed in: the offer's "Add a passkey" for a user who already has a method (O3).
addPlain('Hilda Held', 'hilda@e2e.test');
writeSecret('hilda.json', state((await enrolTotp('hilda@e2e.test')).verified));
// POLY-129 (entities.spec.ts): its own owner, members and entities, so no other spec shares them. Entities are the owner's inserts as
// poly_app under the marker; seats are superuser statements (Part 1 has no invite); the second owner is the sole owner's own raise.
const { seedEntityUsers, seedEntities } = await import('./entities-fixtures.ts');
const entUsers = seedEntityUsers({ db, hash, must });
// enrolled through the real handler before the entities, which need an enrolled owner
for (const key of ['mona', 'jolee', 'alexr'] as const) {
  const f = await enrolTotp(`ent-${key}@e2e.test`);
  writeFileSync(join(here, '.auth', `ent-${key}.json`), JSON.stringify(state(f.verified)));
  if (key === 'mona') writeSecret('ent-mona-secrets.json', { secret: f.secret }); // Confirm it's you before a remove (S13)
}
writeFileSync(join(here, '.auth', 'ent-nora.json'), JSON.stringify(state(need(await auth.signIn('ent-nora@e2e.test', PASSWORD), 'nora sign-in'))));
// POLY-133: one entity and no shared state: the phone and selector specs read this user, since Nora's session ends when her spec enrols.
writeFileSync(join(here, '.auth', 'ent-solo.json'), JSON.stringify(state(need(await auth.signIn('ent-solo@e2e.test', PASSWORD), 'solo sign-in'))));
writeSecret('entities.json', seedEntities({ db, must, asUserSql, users: entUsers }));
// POLY-174 (offers.spec.ts): an owner and a member, each enrolled and signed in here, so the spec signs in through no page.
const { seedOfferUsers, seedOfferEntity } = await import('./offers-fixtures.ts');
const offerUsers = seedOfferUsers({ db, hash, must });
for (const key of ['owner', 'member'] as const) {
  const f = await enrolTotp(`off-${key}@e2e.test`);
  writeFileSync(join(here, '.auth', `off-${key}.json`), JSON.stringify(state(f.verified)));
  writeSecret(`off-${key}-secrets.json`, { secret: f.secret });
}
writeSecret('offers.json', seedOfferEntity({ db, must, asUserSql, users: offerUsers }));
// POLY-108 (custodial-accounts.spec.ts): its own owner and viewer, enrolled and signed in here, and three entities nobody else lists.
const { seedCustodialUsers, seedCustodial } = await import('./custodial-fixtures.ts');
const custUsers = seedCustodialUsers({ db, hash, must });
for (const key of ['owner', 'viewer'] as const) {
  const f = await enrolTotp(`cus-${key}@e2e.test`);
  writeFileSync(join(here, '.auth', `cus-${key}.json`), JSON.stringify(state(f.verified)));
}
// POLY-63 (dashboard.spec.ts): its own owner and viewer (dashboard-fixtures.ts), enrolled and signed in here; its five entities nobody else lists.
const { seedDashUsers, seedDash } = await import('./dashboard-fixtures.ts');
const dashUsers = seedDashUsers({ db, hash, must });
for (const key of ['owner', 'viewer'] as const) {
  const f = await enrolTotp(`dash-${key}@e2e.test`);
  writeFileSync(join(here, '.auth', `dash-${key}.json`), JSON.stringify(state(f.verified)));
}
// POLY-65 (chart.spec.ts, bank-categories.spec.ts): their own owner and viewer (chart-fixtures.ts), enrolled and signed in here.
const { seedChartUsers, seedChart } = await import('./chart-fixtures.ts');
const chartUsers = seedChartUsers({ db, hash, must });
for (const key of ['owner', 'viewer'] as const) {
  const f = await enrolTotp(`chart-${key}@e2e.test`);
  writeFileSync(join(here, '.auth', `chart-${key}.json`), JSON.stringify(state(f.verified)));
}
// POLY-215 (contra.spec.ts): its own owner and viewer (contra-fixtures.ts), enrolled and signed in here; Contra Co nobody else lists.
const { seedContraUsers, seedContra } = await import('./contra-fixtures.ts');
const contraUsers = seedContraUsers({ db, hash, must });
for (const key of ['owner', 'viewer'] as const) {
  const f = await enrolTotp(`contra-${key}@e2e.test`);
  writeFileSync(join(here, '.auth', `contra-${key}.json`), JSON.stringify(state(f.verified)));
}
// POLY-212 (move.spec.ts): its own owner and viewer (move-fixtures.ts), enrolled and signed in here; Move Co nobody else lists.
const { seedMoveUsers, seedMove } = await import('./move-fixtures.ts');
const moveUsers = seedMoveUsers({ db, hash, must });
for (const key of ['owner', 'viewer'] as const) {
  const f = await enrolTotp(`move-${key}@e2e.test`);
  writeFileSync(join(here, '.auth', `move-${key}.json`), JSON.stringify(state(f.verified)));
}
// POLY-225 (search.spec.ts): its own owner, viewer and one-seat user (search-fixtures.ts), enrolled and signed in here; four entities nobody else lists.
const { seedSearchUsers, seedSearch } = await import('./search-fixtures.ts');
const searchUsers = seedSearchUsers({ db, hash, must });
for (const key of ['owner', 'viewer', 'single'] as const) {
  const f = await enrolTotp(`srch-${key}@e2e.test`);
  writeFileSync(join(here, '.auth', `srch-${key}.json`), JSON.stringify(state(f.verified)));
}
// POLY-191 (transactions.spec.ts): its own owner and viewer and three entities nobody else lists (review-fixtures.ts).
const { seedReviewUsers, seedReview } = await import('./review-fixtures.ts');
const reviewUsers = seedReviewUsers({ db, hash, must });
for (const key of ['owner', 'viewer', 'lone', 'nobody'] as const) {
  const f = await enrolTotp(`rev-${key}@e2e.test`);
  writeFileSync(join(here, '.auth', `rev-${key}.json`), JSON.stringify(state(f.verified)));
}
// POLY-110 (export-fixtures.ts): the export page's owner, manager and viewer, enrolled and signed in here; the owner's TOTP secret goes to .auth/ for the step-up.
const { seedExportUsers, seedExport } = await import('./export-fixtures.ts');
const exportUsers = seedExportUsers({ db, hash, must });
for (const key of ['owner', 'coowner', 'manager', 'viewer'] as const) {
  const f = await enrolTotp(`exp-${key}@e2e.test`);
  writeFileSync(join(here, '.auth', `exp-${key}.json`), JSON.stringify(state(f.verified)));
  if (key === 'owner') writeSecret('exp-owner-secrets.json', { email: 'exp-owner@e2e.test', password: PASSWORD, secret: f.secret });
}
// POLY-194f (connections-fixtures.ts): the Connections page's owner and viewer, enrolled and signed in here, and one entity nobody else lists.
const { seedConnUsers, seedConn } = await import('./connections-fixtures.ts');
const connUsers = seedConnUsers({ db, hash, must });
for (const key of ['owner', 'viewer', 'idle'] as const) {
  const f = await enrolTotp(`conn-${key}@e2e.test`);
  writeFileSync(join(here, '.auth', `conn-${key}.json`), JSON.stringify(state(f.verified)));
}
const connSeed = seedConn({ db, must, asUserSql, users: connUsers });
// The custodial accounts and their opening entries go through the ledger package in the owner's session, as the app writes them.
const dbStart = await import('@poly/db/startup');
dbStart.configure({ app: dbEnv('poly_app', db), auth: dbEnv('poly_auth', db), worker: dbEnv('poly_worker', db), max: 2 });
const dbIndex = await import('@poly/db');
const { tenantBy } = await import('../../../../tests/db/helpers/handle.ts');
const ledger = await import('@poly/ledger');
// POLY-192: Conn Co holds one custodial account (the map-step specs choose among accounts); Bare Co holds none and nothing creates one (the no-custodial-account states).
await tenantBy(dbIndex as never, db)(connUsers.owner, (tx: any) => ledger.createCustodialAccount(tx, { entityId: connSeed.entity, name: 'Conn Checking', institution: 'Conn Bank', accountType: 'checking' }));
writeSecret('connections.json', connSeed);
// POLY-253d (connect-save.spec.ts): one entity per Save test, held by the connections owner and viewer.
const saveFx = await import('./connect-save-fixtures.ts');
const saveManagers = saveFx.seedSaveUsers({ db, hash, must });
for (const key of Object.keys(saveManagers) as (keyof typeof saveManagers)[]) {
  const f = await enrolTotp(saveFx.saveEmail(key));
  writeFileSync(join(here, '.auth', `save-${key}.json`), JSON.stringify(state(f.verified)));
}
writeSecret('connect-save.json', await saveFx.seedSave({ db, must, asUserSql, users: connUsers, managers: saveManagers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
writeSecret('dashboard.json', await seedDash({ db, must, asUserSql, users: dashUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
// POLY-226 (dashboard-rows.spec.ts): Dash Rows, held by the dashboard's owner and viewer; every kind of account row (dashboard-rows-fixtures.ts).
writeSecret('dashboard-rows.json', await (await import('./dashboard-rows-fixtures.ts')).seedDashRows({ db, must, asUserSql, users: dashUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
writeSecret('custodial.json', await seedCustodial({ db, must, asUserSql, users: custUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
writeSecret('export.json', await seedExport({ db, must, asUserSql, users: exportUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
writeSecret('chart.json', await seedChart({ db, must, asUserSql, users: chartUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
// POLY-209 (chart-templates.spec.ts): its own owner and viewer and six entities nobody else lists (chart-templates-fixtures.ts).
const { seedTplUsers, seedTpl } = await import('./chart-templates-fixtures.ts');
const tplUsers = seedTplUsers({ db, hash, must });
for (const key of ['owner', 'viewer'] as const) {
  const f = await enrolTotp(`tpl-${key}@e2e.test`);
  writeFileSync(join(here, '.auth', `tpl-${key}.json`), JSON.stringify(state(f.verified)));
}
writeSecret('chart-templates.json', await seedTpl({ db, must, asUserSql, users: tplUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
writeSecret('review.json', await seedReview({ db, must, asUserSql, users: reviewUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
// POLY-211 (journal-entry.spec.ts): Journal Trust, the review owner's, with the review viewer as a viewer (journal-fixtures.ts).
const { seedJournal } = await import('./journal-fixtures.ts');
writeSecret('journal.json', await seedJournal({ db, must, asUserSql, users: reviewUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
// POLY-216 (linked-entries.spec.ts): Linked Trust, the review owner's, with the review viewer as a viewer (linked-fixtures.ts). Seeded before the first spawn.
const { seedLinked } = await import('./linked-fixtures.ts');
writeSecret('linked.json', await seedLinked({ db, must, asUserSql, users: reviewUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
// POLY-219 (correct-imported.spec.ts): Correct Trust, the review owner's, with the review viewer as a viewer (correct-fixtures.ts).
const { seedCorrect } = await import('./correct-fixtures.ts');
writeSecret('correct.json', await seedCorrect({ db, must, asUserSql, users: reviewUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
// POLY-222 (ungroup.spec.ts): Ungroup Trust, the review owner's, with the review viewer as a viewer (ungroup-fixtures.ts).
const { seedUngroup } = await import('./ungroup-fixtures.ts');
writeSecret('ungroup.json', await seedUngroup({ db, must, asUserSql, users: reviewUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
// POLY-223 (combine.spec.ts): Combine Trust and Combine Empty Trust, the review owner's, with the review viewer as a viewer (combine-fixtures.ts).
const { seedCombine } = await import('./combine-fixtures.ts');
writeSecret('combine.json', await seedCombine({ db, must, asUserSql, users: reviewUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
// POLY-206 (gl.spec.ts and the General Ledger screenshots): Register Trust and Register Empty Trust, the review owner's, with the review viewer as a viewer (gl-fixtures.ts).
const { seedGl } = await import('./gl-fixtures.ts');
writeSecret('gl.json', await seedGl({ db, must, asUserSql, users: reviewUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
// POLY-215 (contra.spec.ts): Contra Co's accounts, through the ledger package in its owner's session.
writeSecret('contra.json', await seedContra({ db, must, asUserSql, users: contraUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
// POLY-212 (move.spec.ts): Move Co's accounts, through the ledger package in its owner's session.
writeSecret('move.json', await seedMove({ db, must, asUserSql, users: moveUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
// POLY-225 (search.spec.ts): Seeker Works, Trust, Holdings and Solo, through the ledger package in their owners' sessions.
writeSecret('search.json', await seedSearch({ db, must, asUserSql, users: searchUsers, tenant: tenantBy(dbIndex as never, db), L: ledger }));
await dbStart.close();
writeSecret('seeds.json', { password: PASSWORD, forgedAddress: '198.51.100.9', sharedEntityId: SHARED, sharedEntityName: 'Shared Co', testServer: server, db }); // the superuser read the address spec (R8) and the expiry checks use
writeFileSync(join(here, '.auth', 'user.json'), JSON.stringify({ cookies, origins: [] }));
await close();
const web = join(here, '..', '..');
// Web's and the service's output is teed to .auth/web.log and .auth/auth.log so a spec can assert no secret reached a log line (R10).
const tee = (child: ReturnType<typeof spawn>, file: string) => {
  const path = join(here, '.auth', file);
  writeFileSync(path, '', { mode: 0o600 });
  for (const [stream, out] of [[child.stdout, process.stdout], [child.stderr, process.stderr]] as const) stream?.on('data', (d: Buffer) => { appendFileSync(path, d); out.write(d); });
  return child;
};
const run = (args: string[]) => tee(spawn('pnpm', ['exec', ...args], { cwd: web, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...appEnv, CREDENTIAL_PUBLIC_KEY_FILE: linkKeyFile } }), 'web.log'); // web only: the sign-in service refuses it
// The sign-in service starts before `vite preview` and is waited for on /api/auth/ok (R1.7).
// POLY-150 R4: through auth-entry.ts, the real service with the delivery stand-in as its one injected dependency.
const service = tee(spawn('node', [join(here, '..', '..', '..', '..', 'tests', 'db', 'helpers', 'auth-entry.ts')], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...authEnv } }), 'auth.log');
for (let i = 0; ; i++) {
  if (i > 100) { service.kill(); stop(); throw new Error('the sign-in service did not start'); }
  if (await fetch(`http://127.0.0.1:${authPort}/api/auth/ok`, { headers: { 'x-forwarded-for': '127.0.0.1' } }).then((r) => r.ok, () => false)) break;
  await new Promise((r) => setTimeout(r, 200));
}
// POLY-88: the provider stacks (providers.ts). Seeded before the build; their previews start after it, from the same build.
const { seedProviderStacks } = await import('./providers.ts');
const providerStacks = await seedProviderStacks({ port, webDir: web, authEntry: join(here, '..', '..', '..', '..', 'tests', 'db', 'helpers', 'auth-entry.ts'), outDir: join(here, '.auth'), server, tee });
const build = run(['vite', 'build']);
build.on('exit', (code) => {
  if (code !== 0) { service.kill(); providerStacks.stop(); stop(); process.exit(code ?? 1); }
  providerStacks.startWeb();
  // POLY-143: only this preview runs the e2e config that takes the per-test client address; the build and the provider stacks use the shipped config.
  const preview = run(['vite', 'preview', '--config', 'tests/e2e/vite.preview.config.ts', '--port', String(port), '--strictPort']);
  const done = () => { preview.kill(); service.kill(); providerStacks.stop(); stop(); process.exit(0); };
  process.removeListener('SIGTERM', early);
  process.removeListener('SIGINT', early);
  process.on('SIGTERM', done);
  process.on('SIGINT', done);
  preview.on('exit', () => { service.kill(); providerStacks.stop(); stop(); process.exit(0); });
});
