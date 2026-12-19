// POLY-196 seceng SC1, SC2, SC3 (security-conditions.md @ e524bc14b; ruling.md Addendum 2): the compose-policy lint on the parser sandbox.
// Each case copies the repo's own infra tree, applies ONE edit to infra/compose/staging.yml (or prod.yml), and runs the lint end to end; the
// expected rule id is asserted. Control: the unedited copy is clean. Needs the compose CLI, no daemon, no container (the lint job has it).
// Plants seceng names: (a) value test dropped -> `host` on parser passes; (b) name test dropped -> `none` on worker passes; (c) a second list
// in policy.json -> tests/infra/ops/test_deploy_guard_parser.py LintGuardAgree.
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';

const ROOT = join(dirname(new URL(import.meta.url).pathname), '..', '..');
const LINT = join(ROOT, 'infra', 'lint', 'compose-policy.mjs');
const made: string[] = [];
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

function copyTree(): string {
  const d = mkdtempSync(join(tmpdir(), 'poly196-lint-'));
  made.push(d);
  cpSync(join(ROOT, 'infra'), join(d, 'infra'), { recursive: true, filter: (s) => !/node_modules/.test(s) });
  cpSync(join(ROOT, '.github'), join(d, '.github'), { recursive: true });
  mkdirSync(join(d, 'tests', 'db'), { recursive: true });
  cpSync(join(ROOT, 'tests', 'db', 'docker'), join(d, 'tests', 'db', 'docker'), { recursive: true });
  return d;
}
function lint(root: string): Promise<{ code: number | null; err: string }> {
  return new Promise((resolve) => {
    const c = spawn('node', [LINT, '--root', root], { env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', POLY_POSTGRES_IMAGE: 'ghcr.io/richmosko/polycarpic-postgres@sha256:' + 'a'.repeat(64), POLY_BIND_ADDR: '192.168.1.20' } });
    let err = '';
    c.stderr.on('data', (x) => { err += x; });
    c.stdout.on('data', () => undefined);
    c.on('close', (code) => resolve({ code, err }));
  });
}
type Y = Record<string, any>;
async function judge(file: 'staging' | 'prod', edit: (y: Y) => void) {
  const root = copyTree();
  const f = join(root, 'infra', 'compose', `${file}.yml`);
  const y = parse(readFileSync(f, 'utf8'), { merge: true });
  edit(y);
  writeFileSync(f, stringify(y));
  return lint(root);
}
const parser = (y: Y) => y.services.parser;

describe('control', () => {
  it('the repo\'s own tree, copied, is clean [red if: the copy misses a file the lint needs, making every case below vacuous]', async () => {
    const r = await lint(copyTree());
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: '' });
  }, 120_000);
});

// [label, file, edit, rule id]
const CASES: [string, 'staging' | 'prod', (y: Y) => void, string][] = [
  ['SC1 network_mode none on worker (plant b)', 'staging', (y) => { y.services.worker.network_mode = 'none'; }, 'network-mode'],
  ['SC1 network_mode host on parser (plant a)', 'staging', (y) => { parser(y).network_mode = 'host'; }, 'network-mode'],
  ['SC1 network_mode bridge on parser', 'staging', (y) => { parser(y).network_mode = 'bridge'; }, 'network-mode'],
  ['SC1 network_mode container:x on parser', 'staging', (y) => { parser(y).network_mode = 'container:x'; }, 'network-mode'],
  ['SC1 network_mode "None" on parser', 'staging', (y) => { parser(y).network_mode = 'None'; }, 'network-mode'],
  ['SC1 network_mode service:parser on worker', 'staging', (y) => { y.services.worker.network_mode = 'service:parser'; }, 'network-mode'],
  ['SC1 parser without network_mode', 'staging', (y) => { delete parser(y).network_mode; }, 'no-network'],
  ['SC2 parser with networks', 'staging', (y) => { parser(y).networks = ['default']; }, 'no-network'],
  ['SC2 parser with a secret', 'prod', (y) => { parser(y).secrets = [{ source: 'db_password_worker__worker', target: 'db_password_worker' }]; }, 'no-network'],
  ['SC2 parser with an env_file', 'staging', (y) => { parser(y).env_file = ['/etc/polycarpic/staging-host.env']; }, 'no-network'],
  ['SC2 parser with ports', 'staging', (y) => { parser(y).ports = ['9000:9000']; }, 'no-network'],
  ['SC2 parser with depends_on', 'staging', (y) => { parser(y).depends_on = ['postgres']; }, 'no-network'],
  ['SC2 parser with volumes_from', 'staging', (y) => { parser(y).volumes_from = ['postgres']; }, 'no-network'],
  ['SC2 parser with links', 'staging', (y) => { parser(y).links = ['postgres']; }, 'no-network'],
  ['SC2 parser with extra_hosts', 'staging', (y) => { parser(y).extra_hosts = ['db:10.0.0.1']; }, 'no-network'],
  ['SC2 parser with dns', 'staging', (y) => { parser(y).dns = ['1.1.1.1']; }, 'no-network'],
  ['SC2 parser with pid', 'staging', (y) => { parser(y).pid = 'container:x'; }, 'no-network'],
  ['SC2 parser with uts', 'staging', (y) => { parser(y).uts = 'host'; }, 'no-network'],
  ['SC2 parser with cgroup', 'staging', (y) => { parser(y).cgroup = 'host'; }, 'no-network'],
  ['SC2 parser with userns_mode', 'staging', (y) => { parser(y).userns_mode = 'host'; }, 'no-network'],
  ['SC2 parser with DATABASE_HOST', 'staging', (y) => { parser(y).environment.DATABASE_HOST = 'postgres'; }, 'no-network'],
  ['SC2 parser with a *_FILE variable', 'prod', (y) => { parser(y).environment.DATABASE_PASSWORD_FILE = '/run/secrets/x'; }, 'no-network'],
  ['SC2 parser with an extra harmless variable', 'staging', (y) => { parser(y).environment.TZ = 'UTC'; }, 'no-network'],
  ['SC3 parser with a tmpfs', 'staging', (y) => { parser(y).tmpfs = ['/tmp']; }, 'no-network'],
  ['SC3 parser without pids_limit', 'staging', (y) => { delete parser(y).pids_limit; }, 'no-network'],
  ['SC3 parser without ipc', 'staging', (y) => { delete parser(y).ipc; }, 'no-network'],
  ['SC3 parser without cpus', 'staging', (y) => { delete parser(y).cpus; }, 'no-network'],
  ['SC3 parser memswap_limit above mem_limit', 'prod', (y) => { parser(y).memswap_limit = '256m'; }, 'no-network'],
  ['SC3 parser read_only false', 'staging', (y) => { parser(y).read_only = false; }, 'read-only'],
  ['SC3 parser as root', 'staging', (y) => { parser(y).user = '0:0'; }, 'user-nonroot'],
  ['SC3 parser sharing the worker\'s uid:gid', 'staging', (y) => { parser(y).user = y.services.worker.user; }, 'user-unique'],
  ['SC3 parser without cap_drop', 'staging', (y) => { delete parser(y).cap_drop; }, 'cap-drop'],
];

describe.concurrent('the parser\'s rules', () => {
  for (const [label, file, edit, id] of CASES) {
    it(`${label} → [${id}] [red if: the lint admits it]`, async () => {
      const r = await judge(file, edit);
      expect(r.code, r.err).not.toBe(0);
      expect(r.err).toMatch(new RegExp(`\\[${id}\\]`));
    }, 120_000);
  }
});
