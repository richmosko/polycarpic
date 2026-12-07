// POLY-166: the one way a spec makes a user the set-up page holds: the operator's own command (`polycarpic cli user reset-mfa`), connected
// as the operator's role, which leaves a pending reset. A user with no multi-factor authentication and no pending reset is only locked, and
// is not redirected. Plain node ESM (the e2e server runs under node).
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dbEnv } from '../../../../tests/db/helpers/api.ts';

type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

/**
 * The user's own Person, as their first load makes it. A real account has one from sign-up, so a user is given theirs before the reset:
 * once a reset is pending the database hides it, and it cannot be made then.
 */
export function ownPerson(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string }, userId: string, name: string): void {
  o.must(`BEGIN; ${o.asUserSql(userId, o.db)}
    INSERT INTO public.entity (type_id, name, self_user_id) SELECT t.id, '${name}', app.current_user_id() FROM public.entity_type t WHERE t.system_key = 'person'; COMMIT;`, o.db, { role: 'poly_app' });
}

/** Ends every session and method of the user and leaves the reset pending; returns the code the command prints to read out (30 minutes). */
export function operatorReset(db: string, email: string): string {
  const origin = `http://localhost:${process.env.E2E_PORT ?? 4173}`;
  const printed = execFileSync('sh', [join(root, 'bin', 'polycarpic'), 'cli', 'user', 'reset-mfa', email], { encoding: 'utf8', timeout: 60_000, env: { PATH: process.env.PATH!, ...dbEnv('poly_operator', db), APP_ENV: 'development', TLS_MODE: 'private-ca', PUBLIC_ORIGIN: origin } });
  const code = /on the call: (\d{4}) (\d{4}) /.exec(printed)?.slice(1).join('') ?? '';
  if (!/^\d{8}$/.test(code)) throw new Error(`reset-mfa for ${email} printed no code to read out`);
  return code;
}
