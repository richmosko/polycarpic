// POLY-85 R3/R1/R8: `check-config` on every entrypoint, the refusal-at-start log line, and the structural moves.
// Entrypoints (reconcile here only): apps/migrate/src/cli.ts (existing), apps/web/src/main.ts, apps/worker/src/main.ts.
// Output contract: `check-config: <message>` per fault on stderr (the POLY-83 shape), exit 0 / 1, no network.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CANARIES, assertNoCanary } from '../log/canary.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENTRY = { migrate: 'apps/migrate/src/cli.ts', web: 'apps/web/src/main.ts', worker: 'apps/worker/src/main.ts' } as const;
type Svc = keyof typeof ENTRY;
const DBUSER: Record<Svc, string> = { web: 'poly_app', worker: 'poly_worker', migrate: 'poly_migrator' };

const dir = mkdtempSync(join(tmpdir(), 'poly85-cc-'));
let n = 0;
const file = (c: string) => { const p = join(dir, `f${n++}`); writeFileSync(p, c); return p; };
const good = (svc: Svc, over: Record<string, string | undefined> = {}): Record<string, string | undefined> => ({
  APP_ENV: 'development', TLS_MODE: 'private-ca', PUBLIC_ORIGIN: 'http://localhost:5173',
  DATABASE_HOST: '127.0.0.1', DATABASE_PORT: '1', DATABASE_NAME: 'none', DATABASE_USER: DBUSER[svc], DATABASE_SSLMODE: 'disable',
  DATABASE_PASSWORD_FILE: file('pw\n'),
  // POLY-196: the worker requires the parser's socket path (registry); a check only, nothing connects to it
  ...(svc === 'worker' ? { PARSER_SOCKET: '/run/parser/parser.sock' } : {}), ...over,
});
const run = (svc: Svc, args: string[], env: Record<string, string | undefined>) => {
  const base: Record<string, string | undefined> = { PATH: process.env.PATH, HOME: process.env.HOME };
  const p = spawnSync('node', ['--experimental-strip-types', join(ROOT, ENTRY[svc]), ...args], { encoding: 'utf8', timeout: 30_000, cwd: ROOT, env: { ...base, ...env } as NodeJS.ProcessEnv });
  return { code: p.status ?? 127, err: p.stderr ?? '', out: p.stdout ?? '', text: (p.stderr ?? '') + (p.stdout ?? '') };
};
const SVCS: Svc[] = ['migrate', 'web', 'worker'];

describe('check-config on every entrypoint (R3: the migrate container cannot see web\'s files, so each checks its own mounts)', () => {
  for (const svc of SVCS) {
    it(`${svc}: exit 0 and silent on a good config; connects nowhere (port 1 is closed)`, () => {
      const r = run(svc, ['check-config'], good(svc));
      expect(r.text).not.toMatch(/Cannot find module|ERR_MODULE_NOT_FOUND|Unknown file extension/);
      expect(r.code, r.text).toBe(0);
    });
    it(`${svc}: exit 1 on a missing DATABASE_PASSWORD_FILE, one \`check-config:\` line naming the variable and the path`, () => {
      const p = join(dir, 'absent');
      const r = run(svc, ['check-config'], good(svc, { DATABASE_PASSWORD_FILE: p }));
      expect(r.code, r.text).toBe(1);
      expect(r.err).toContain(`check-config: DATABASE_PASSWORD_FILE does not exist: ${p}`);
    });
    it(`${svc}: an empty file is named exactly (POLY-83 text, byte-identical)`, () => {
      const p = file('');
      expect(run(svc, ['check-config'], good(svc, { DATABASE_PASSWORD_FILE: p })).err).toContain(`check-config: DATABASE_PASSWORD_FILE is empty: ${p}`);
    });
    it(`${svc}: an unset variable reads \`X is not set\``, () => {
      expect(run(svc, ['check-config'], good(svc, { DATABASE_PASSWORD_FILE: undefined })).err).toContain('check-config: DATABASE_PASSWORD_FILE is not set');
    });
    it(`${svc}: a multi-line line-secret reads \`must hold one line: <path>\``, () => {
      const p = file('a\nb\n');
      expect(run(svc, ['check-config'], good(svc, { DATABASE_PASSWORD_FILE: p })).err).toContain(`check-config: DATABASE_PASSWORD_FILE must hold one line: ${p}`);
    });
    it(`${svc}: surrounding whitespace reads \`has surrounding whitespace: <path>\``, () => {
      const p = file(' pw\n');
      expect(run(svc, ['check-config'], good(svc, { DATABASE_PASSWORD_FILE: p })).err).toContain(`check-config: DATABASE_PASSWORD_FILE has surrounding whitespace: ${p}`);
    });
    it(`${svc}: an unreadable path (a directory) reads \`cannot be read: <path>\``, () => {
      const p = join(dir, 'adir'); mkdirSync(p, { recursive: true });
      expect(run(svc, ['check-config'], good(svc, { DATABASE_PASSWORD_FILE: p })).err).toContain(`check-config: DATABASE_PASSWORD_FILE cannot be read: ${p}`);
    });
    it(`${svc}: every fault on its own line (TLS_MODE, PLAID_ENV, APP_ENV together) and the exit is 1`, () => {
      const r = run(svc, ['check-config'], good(svc, { TLS_MODE: undefined, APP_ENV: 'staging', PLAID_ENV: 'production', PUBLIC_ORIGIN: 'https://app.example.com' }));
      expect(r.code).toBe(1);
      const lines = r.err.split('\n').filter((l) => l.startsWith('check-config:'));
      for (const v of ['TLS_MODE', 'PLAID_ENV']) expect(lines.filter((l) => l.includes(v)), v).toHaveLength(1);
    });
    it(`${svc}: the secret file's content and a refused variable's value never reach stdout or stderr`, () => {
      const r = run(svc, ['check-config'], good(svc, { DATABASE_PASSWORD_FILE: file(CANARIES.secretFile + '\nline2\n'), AUTH_SECRET_FILE: file(CANARIES.secretFile + '\nline2\n'), DATABASE_PASSWORD: CANARIES.token, DATABASE_URL: CANARIES.url, CANARY_TOKEN: CANARIES.bearer, APP_ENV: 'production' }));
      expect(r.code).toBe(1);
      assertNoCanary(r.text, `${svc} check-config`);
    });
    it(`${svc}: check-config also covers the non-DB inputs (TLS_MODE missing refuses, naming it)`, () => {
      const r = run(svc, ['check-config'], good(svc, { TLS_MODE: undefined }));
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/check-config: .*TLS_MODE/);
    });
  }
  it('web and worker also refuse a secret file their service must not see (keyring in web)', () => {
    const r = run('web', ['check-config'], good('web', { CREDENTIAL_KEYRING_FILE: file('k\n') }));
    expect(r.code).toBe(1);
    expect(r.err).toContain('CREDENTIAL_KEYRING_FILE');
  });
  // POLY-205 §2, KP4: the worker reads its keyring at the fixed mount, so CREDENTIAL_KEYRING_FILE must stay unassigned: a compose that sets it would not start (and ops must not write it).
  it('POLY-205: the worker refuses CREDENTIAL_KEYRING_FILE as forbidden, and a worker without it starts [red if: the registry assigns the keyring variable to a service]', () => {
    expect(run('worker', ['check-config'], good('worker')).code).toBe(0);
    const r = run('worker', ['check-config'], good('worker', { CREDENTIAL_KEYRING_FILE: file('k\n') }));
    expect(r.code, r.text).toBe(1);
    expect(r.err).toContain('CREDENTIAL_KEYRING_FILE');
  });
  it('POLY-205 §2: web starts with the public key file holding `none` (link is off, the box stays healthy), and refuses neither it nor an absent file [red if: none is rejected as a malformed key]', () => {
    expect(run('web', ['check-config'], good('web', { CREDENTIAL_PUBLIC_KEY_FILE: file('none\n') })).code).toBe(0);
    expect(run('web', ['check-config'], good('web')).code).toBe(0);
  });
  it('POLY-152 R1.3: web, migrate and worker need no AUTH_SECRET_FILE, and web refuses one as forbidden (it is the auth service\'s alone) [red if: web still lists AUTH_SECRET_FILE]', () => {
    expect(run('web', ['check-config'], good('web')).code).toBe(0);
    const r = run('web', ['check-config'], good('web', { AUTH_SECRET_FILE: file('auth\n') }));
    expect(r.code, r.text).toBe(1);
    expect(r.err).toContain('AUTH_SECRET_FILE');
    expect(run('worker', ['check-config'], good('worker')).code).toBe(0);
    expect(run('migrate', ['check-config'], good('migrate')).code).toBe(0);
  });
  it('POLY-146 AC2: a worker with AUTH_SECRET_FILE set is refused as forbidden [red if: the worker may hold the auth secret]', () => {
    const r = run('worker', ['check-config'], good('worker', { AUTH_SECRET_FILE: file('auth\n') }));
    expect(r.code, r.text).toBe(1);
    expect(r.err).toContain('AUTH_SECRET_FILE');
  });
});

describe('start refuses before any pool exists (R3 Startup)', () => {
  for (const svc of ['web', 'worker'] as const) {
    it(`${svc}: a bad config exits 1 with one config.refused JSON line per problem (var, fault; never the path), connecting nowhere`, () => {
      const p = join(dir, `missing-${svc}`);
      const bad = 'DATABASE_PASSWORD_FILE';
      const r = run(svc, [], good(svc, { [bad]: p, TLS_MODE: undefined }));
      expect(r.code, r.text).toBe(1);
      const lines = r.text.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
      const refused = lines.filter((l) => l.event === 'config.refused');
      expect(refused.map((l) => l.var).sort()).toEqual([bad, 'TLS_MODE']);
      for (const l of refused) {
        expect(l.service).toBe(svc);
        expect(typeof l.fault).toBe('string');
        expect(l.level).toMatch(/error|fatal/);
      }
      expect(r.text).not.toContain(p);
      expect(r.text).not.toMatch(/ECONNREFUSED|connect/i);
    });
  }
});

describe('structure (R1, R7)', () => {
  const layers = () => JSON.parse(readFileSync(join(ROOT, 'layers.json'), 'utf8')).packages;
  it('layers.json: config is L0, allow [], and exports exactly the ./log subpath', () => {
    const c = layers().config;
    expect(c.layer).toBe(0);
    expect(c.allow).toEqual([]);
    expect(c.subpaths).toEqual(['./log']);
  });
  it('packages/config exports "." and "./log"', () => {
    const e = JSON.parse(readFileSync(join(ROOT, 'packages/config/package.json'), 'utf8')).exports;
    expect(Object.keys(e).sort()).toEqual(['.', './log']);
  });
  it('secrets stays allow [] and reads no environment variable; only src/keyring.ts reads a file (R1, POLY-130 S6.1)', () => {
    expect(layers().secrets.allow).toEqual([]);
    const walk = (d: string): string[] => existsSync(d) ? (spawnSync('find', [d, '-name', '*.ts', '!', '-name', '*.test.ts'], { encoding: 'utf8' }).stdout ?? '').split('\n').filter(Boolean) : [];
    const READER = 'packages/secrets/src/keyring.ts';
    const FS = /node:fs|['"]fs(?:\/promises)?['"]/;
    const files = walk(join(ROOT, 'packages/secrets/src'));
    const fsUsers: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      const rel = f.slice(ROOT.length + 1);
      expect(text, f).not.toMatch(/process\.env|import\.meta\.env|readFile/);
      if (FS.test(text)) fsUsers.push(rel);
      if (rel !== READER) expect(text, f).not.toMatch(FS);
    }
    expect(fsUsers).toEqual([READER]); // positive: a renamed or emptied reader fails here, not an exemption that covers nothing
    expect(readFileSync(join(ROOT, READER), 'utf8')).toMatch(/from 'node:fs'/);
  });
  it('migrate-config.ts is gone from packages/db and @poly/db/migrate no longer exports checkConfig (one validator)', () => {
    expect(existsSync(join(ROOT, 'packages/db/src/migrate-config.ts'))).toBe(false);
    expect(readFileSync(join(ROOT, 'packages/db/src/migrate.ts'), 'utf8')).not.toMatch(/checkConfig|migrate-config/);
  });
  it('apps/migrate calls @poly/config\'s checkConfig, not its own', () => {
    const run = readFileSync(join(ROOT, 'apps/migrate/src/run.ts'), 'utf8').replace(/\/\/.*$/gm, '');
    expect(run).toMatch(/from '@poly\/config'/);
    expect(run).toMatch(/\brunCheckConfig\(\s*'migrate'/); // imported and called, so an unused import does not satisfy it
  });
  it('the schemaStatus export exists on @poly/db/startup and assertSchemaNotBehind is built on it (R7)', () => {
    const s = readFileSync(join(ROOT, 'packages/db/src/startup.ts'), 'utf8');
    expect(s).toMatch(/export (async )?function schemaStatus/);
    expect(s.match(/schemaStatus\(/g)!.length).toBeGreaterThanOrEqual(2); // the definition and a call from the guard
  });
  it('the committed log schema exists beside the package', () => expect(existsSync(join(ROOT, 'packages/config/log.schema.json'))).toBe(true));
});

// POLY-146 AC2/AC5 (ruling R3): the operator is a service of its own. In-process on the real checkConfig; no file is read from the repo.
describe('POLY-146: the operator service in the config registry', () => {
  let mod: any;
  const env = (over: Record<string, string | undefined> = {}) => ({ ...good('worker', { DATABASE_USER: 'poly_operator', PARSER_SOCKET: undefined }), ...over }); // the parser socket is the worker's alone
  const load = async () => (mod ??= await import(join(ROOT, 'packages/config/src/index.ts')));
  it('checkConfig(operator) is clean with DATABASE_USER=poly_operator and the one DB password file, no auth secret  [red if: operator is not a Service]', async () => {
    const m = await load();
    expect(m.SERVICES).toContain('operator');
    expect(m.checkConfig('operator', env())).toEqual([]);
  });
  it('operator with DATABASE_USER=poly_worker is refused on DATABASE_USER  [red if: DB_USER.operator is not poly_operator]', async () => {
    const m = await load();
    expect(m.checkConfig('operator', env({ DATABASE_USER: 'poly_worker' })).map((p: any) => p.var)).toContain('DATABASE_USER');
  });
  it('worker with DATABASE_USER=poly_operator is refused too  [red if: the user check is not per service]', async () => {
    const m = await load();
    expect(m.checkConfig('worker', good('worker', { DATABASE_USER: 'poly_operator' })).map((p: any) => p.var)).toContain('DATABASE_USER');
  });
  it('AUTH_SECRET_FILE is forbidden in operator, worker and web, not_set in auth  [red if: the registry row still names web or worker]', async () => {
    const m = await load();
    const fault = (svc: string, e: any) => m.checkConfig(svc, e).filter((p: any) => p.var === 'AUTH_SECRET_FILE').map((p: any) => p.fault);
    expect(fault('operator', env({ AUTH_SECRET_FILE: file('a\n') }))).toEqual(['forbidden']);
    expect(fault('worker', good('worker', { AUTH_SECRET_FILE: file('a\n') }))).toEqual(['forbidden']);
    expect(fault('web', good('web', { AUTH_SECRET_FILE: file('a\n') }))).toEqual(['forbidden']);
    expect(fault('auth', env({ DATABASE_USER: 'poly_auth', AUTH_SECRET_FILE: undefined }))).toEqual(['not_set']);
    expect(m.REGISTRY.find((r: any) => r.var === 'AUTH_SECRET_FILE').services).toEqual(['auth']);
  });
});

// POLY-109 ruling §5.5 (R10): a SEV1 with no recipient is silent, so a staging or production worker needs the operator's address.
describe('POLY-109: OPERATOR_ALERT_EMAIL', () => {
  let mod: any;
  const load = async () => (mod ??= await import(join(ROOT, 'packages/config/src/index.ts')));
  const faults = async (appEnv: string, value: string | undefined) =>
    (await load()).checkConfig('worker', good('worker', { APP_ENV: appEnv, OPERATOR_ALERT_EMAIL: value }))
      .filter((p: any) => p.var === 'OPERATOR_ALERT_EMAIL').map((p: any) => [p.fault, p.message]);
  const NOT_SET = [['not_set', 'OPERATOR_ALERT_EMAIL is not set']];
  const INVALID = [['invalid', 'OPERATOR_ALERT_EMAIL must be one email address']];

  it('it is a plain worker-only variable, not a secret  [red if: web or auth can read it, or it is treated as a secret file]', async () => {
    const row = (await load()).REGISTRY.find((r: any) => r.var === 'OPERATOR_ALERT_EMAIL');
    expect(row).toMatchObject({ var: 'OPERATOR_ALERT_EMAIL', services: ['worker'], required: false, shape: 'line', secret: false });
  });
  for (const appEnv of ['staging', 'production']) {
    it(`${appEnv}: missing or empty is not_set; one address passes  [red if: the worker starts with nobody to tell]`, async () => {
      expect(await faults(appEnv, undefined)).toEqual(NOT_SET);
      expect(await faults(appEnv, '')).toEqual(NOT_SET);
      expect(await faults(appEnv, 'ops@example.com')).toEqual([]);
    });
    it(`${appEnv}: anything but one address is invalid, a header injection included  [red if: a list or a second header reaches the To field]`, async () => {
      for (const bad of ['ops', 'ops@', '@example.com', 'a@example.com,b@example.com', 'a@example.com b@example.com', 'a@example.com; b@example.com', 'a@example.com\r\nBcc: x@evil.test', 'a@example.com\n', ' a@example.com']) {
        expect(await faults(appEnv, bad), JSON.stringify(bad)).toEqual(INVALID);
      }
    });
  }
  it('development needs none  [red if: a developer cannot start the worker]', async () => {
    expect(await faults('development', undefined)).toEqual([]);
  });
  it('the worker entrypoint prints the line and exits 1 in staging  [red if: check-config does not run the check]', () => {
    const r = run('worker', ['check-config'], good('worker', { APP_ENV: 'staging', PLAID_ENV: 'sandbox' }));
    expect(r.code, r.text).toBe(1);
    expect(r.err).toContain('check-config: OPERATOR_ALERT_EMAIL is not set');
  });
});
