// The sign-in service entrypoint (POLY-152 R1): `polycarpic auth` runs this; `polycarpic auth check-config` validates and exits.
// Order: configuration (refuse before any pool exists), the role and schema checks, then BetterAuth, then the one listener.
// startAuthService(env) is the testable core; the process wrapper at the bottom runs only when this file is the entry point.
import { pathToFileURL } from 'node:url';
import { authOptions, CommonPasswordListError, commonPasswordList, createAuth, loadCommonPasswords, type AuthInput } from '@poly/auth';
import { ConfigError, loadConfig, PROVIDER_FILES, runCheckConfig, type Config } from '@poly/config';
import { createLogger } from '@poly/config/log';
import { resendMailer, type Mailer } from '@poly/mail';
import { assertRole, onConnectionLost, assertSchemaNotBehind, closePools, configureAuthPool } from '@poly/db/startup';
import { publicPort } from './bind.ts';
import { closeServer, listen, listener } from './http.ts';
import { handlePublic } from './public.ts';

export interface AuthService {
  publicOrigin: string;
  close(): Promise<void>;
}

/** The providers that are on, with the credentials read from their files (POLY-88 R9). A provider that is off gives no entry. */
function providerInput(config: Config): Pick<AuthInput, 'google' | 'github'> {
  return Object.fromEntries(
    PROVIDER_FILES.filter((p) => config.providers.includes(p.id)).map((p) => [
      p.id,
      { clientId: config.secrets[p.clientId]!.reveal(), clientSecret: config.secrets[p.secret]!.reveal() },
    ]),
  );
}

/** Starts the service from `env`. Throws (and starts nothing) on a config fault, the wrong database role, a schema behind the image, or an unreadable secret. */
export async function startAuthService(
  env: Record<string, string | undefined> = process.env,
  deps: { mailer?: Mailer; commonPasswordsPath?: string } = {},
): Promise<AuthService> {
  const log = createLogger({ service: 'auth' });
  // POLY-160 R5: a lost database connection is a warning, not a crash. The original error never leaves pool.ts (it carries the password).
  onConnectionLost((e) => {
    const err = Object.assign(new Error(e.type), { name: e.type, ...(e.code ? { code: e.code } : {}) });
    log.warn(`db.connection_lost.${e.pool}`, { outcome: 'error', err });
  });
  const config = loadConfig('auth', env);
  // POLY-150 R4: a delivery stand-in is a development-only argument; the process wrapper passes none, and a release image refuses one.
  // POLY-168 R3.5: so is another path for the common-password list.
  for (const name of ['mailer', 'commonPasswordsPath'] as const) {
    if (deps[name] !== undefined && config.appEnv !== 'development') {
      throw new ConfigError([{ var: 'deps', fault: 'forbidden', message: `deps.${name} is accepted only when APP_ENV is development` }]);
    }
  }
  // POLY-168 R3.5 (seceng P12): a bad list refuses the start before any pool or listener.
  if (deps.commonPasswordsPath !== undefined) loadCommonPasswords(deps.commonPasswordsPath);
  else commonPasswordList();
  // POLY-137 R1.3: staging and production always have the key and the sender (check-config refused otherwise); development may have neither.
  const apiKey = config.secrets.RESEND_API_KEY_FILE;
  const mailer = deps.mailer ?? (apiKey && config.mailFrom ? resendMailer({ apiKey: apiKey.reveal(), from: config.mailFrom }) : undefined);
  const port = publicPort(env);
  const secret = config.secrets.AUTH_SECRET_FILE;
  if (!secret) throw new ConfigError([{ var: 'AUTH_SECRET_FILE', fault: 'not_set', message: 'AUTH_SECRET_FILE is not set' }]);
  configureAuthPool(env);
  try {
    await assertRole('poly_auth');
    await assertSchemaNotBehind('auth');
  } catch (e) {
    await closePools();
    throw e;
  }
  const auth = await createAuth(
    authOptions({
      secret: secret.reveal(),
      baseURL: config.publicOrigin,
      tlsMode: config.tlsMode,
      requireClientIp: true,
      mailer,
      ...providerInput(config),
      log: (event, fields) => (event === 'mail.failed' || event === 'auth.library_error' ? log.error : log.warn)(event, fields),
    }),
  );
  const onError = (e: unknown) => log.error('auth.request_failed', { outcome: 'error', err: e });
  const pub = listener(config.publicOrigin, (r) => handlePublic(r, auth), onError);
  try {
    await listen(pub, { host: env.AUTH_PUBLIC_HOST || '0.0.0.0', port });
  } catch (e) {
    await closeServer(pub);
    await closePools();
    throw e;
  }
  const publicOrigin = `http://127.0.0.1:${port}`;
  log.info('auth.started', { outcome: 'ok', ...(config.imageRevision ? { commit: config.imageRevision } : {}) });
  return {
    publicOrigin,
    close: async () => {
      await closeServer(pub);
      await closePools();
    },
  };
}

/** `check-config`'s second half (POLY-168 R3.5): the image's list loads. One stderr line and exit 1 when it does not. */
export function checkCommonPasswordList(path?: string): 0 | 1 {
  try {
    if (path === undefined) commonPasswordList();
    else loadCommonPasswords(path);
    return 0;
  } catch (e) {
    if (!(e instanceof CommonPasswordListError)) throw e;
    process.stderr.write(`check-config: ${e.message}\n`);
    return 1;
  }
}

const crash = (log: ReturnType<typeof createLogger>) => (e: unknown): never => {
  log.fatal('process.crash', { outcome: 'error', err: e });
  process.exit(1);
};

async function cli(): Promise<void> {
  const log = createLogger({ service: 'auth' });
  process.on('uncaughtException', crash(log));
  process.on('unhandledRejection', crash(log));
  if (process.argv[2] === 'check-config') process.exit(runCheckConfig('auth') || checkCommonPasswordList());
  try {
    const svc = await startAuthService(process.env);
    const stop = () => void svc.close().then(() => process.exit(0));
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
  } catch (e) {
    if (e instanceof ConfigError) {
      for (const p of e.problems) log.error('config.refused', { var: p.var, fault: p.fault, outcome: 'refused' });
    } else {
      log.fatal('auth.refused', { outcome: 'refused', err: e });
    }
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await cli();
