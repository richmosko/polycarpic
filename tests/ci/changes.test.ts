// POLY-96 criteria 1, 2, 6, 10 -- the change filter, infra/ci/changes.mjs (ruling §2).
// Contract: changed paths on stdin, one per line; stdout is `key=true|false` for ALL FIVE keys
// (node, layers, db, image, ci) -- and, from POLY-141, the four db_* area keys; exit non-zero on empty/blank stdin (fail closed, never all-false).
// POLY-141 C16 (seceng S1): stdin is NUL-separated (`git diff --no-renames -z --name-only`), so a name with a newline, tab or
// non-ASCII byte arrives literal. The five original keys are checked here; the area keys are in db-areas.test.ts.
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { ci, node, ROOT } from './helpers.ts';

const KEYS = ['node', 'layers', 'db', 'image', 'ci', 'e2e', 'backup'] as const; // POLY-99: `backup` gates the backup/restore/drill container suite (ruling Guards @ 91d8e94e)
const run = (paths: string[]) => {
  const r = node('changes.mjs', { input: paths.join('\0') + '\0' });
  const out: Record<string, string> = {};
  for (const l of r.stdout.split('\n')) { const m = /^(\w+)=(true|false)$/.exec(l.trim()); if (m) out[m[1]!] = m[2]!; }
  return { r, out, trueKeys: KEYS.filter((k) => out[k] === 'true') };
};

// [paths, expected true keys, mutation that turns it red]
const CASES: [string[], string[], string][] = [
  [['docs/PRD/index.html', 'process/STATE.md', 'README.md'], [], 'a docs/process/*.md path added to any key'],
  [['layers.json'], ['layers'], 'layers.json dropped from `layers` (criterion 6)'],
  [['docs/ARCH/index.html'], ['layers'], 'docs/ARCH dropped from `layers`, or docs/** made to set `node`'],
  [['docs/ARCH/index.html', 'docs/PRD/index.html'], ['layers'], 'docs-only PR that touches ARCH must still run the layer checks'],
  [['packages/db/src/x.ts'], ['node', 'db'], '`db` dropped, or `layers` keyed to all of packages/**'],
  [['packages/db/package.json'], ['node', 'db', 'layers'], 'package.json files dropped from `layers`'],
  [['apps/web/src/a.ts'], ['node', 'db'], 'apps/** dropped from `node`, or the app\'s source dropped from `db` (the web-server suite builds and serves it, POLY-161)'],
  [['apps/web/package.json'], ['node', 'layers', 'db'], 'apps/*/package.json dropped from `layers`'],
  [['tests/db/a.test.ts'], ['db'], '`db` widened to node, or tests/db dropped from `db`'],
  [['pnpm-lock.yaml'], ['node', 'db'], 'pnpm-lock.yaml dropped from `db` (POLY-102 R5 closes POLY-96 O2) or from `node`'],
  [['turbo.json'], ['node'], 'turbo.json dropped'],
  [['eslint.config.js'], ['node', 'layers'], 'eslint.config.js dropped from either key'],
  [['Dockerfile'], ['image'], 'Dockerfile dropped from `image`'],
  [['Dockerfile.tools', '.dockerignore'], ['image'], 'Dockerfile* glob / .dockerignore dropped'],
  [['compose.prod.yml'], ['image'], 'compose*.yml dropped'],
  [['infra/caddy/Caddyfile'], ['image'], 'infra/** dropped from `image`'],
  [['infra/ci-other/x.sh'], ['image'], 'the infra/ci exception matched as a bare prefix instead of `infra/ci/`'],
  [['bin/polycarpic-ops'], ['image'], 'bin/** dropped'],
  [['infra/ci/changes.mjs'], ['ci', 'db'], 'infra/ci counted as `image`, or dropped from `ci`; changes.mjs runs in the db job (POLY-141 C25)'],
  [['.github/workflows/build.yml'], ['ci'], '.github/workflows dropped from `ci`'],
  [['tests/ci/a.test.ts'], ['ci'], 'tests/ci dropped from `ci`'],
  [['packages-old/x.ts', 'docs/packages/x.md', 'xapps/a.ts'], [], 'unanchored match (substring instead of prefix)'],
  [['docs/DESIGN/tokens.css'], ['node'], 'docs/DESIGN/tokens.css dropped from `node` (POLY-128 R2: the web token-parity test reads it)'],
  [['docs/DESIGN/index.html', 'docs/DESIGN/tokens.html'], [], 'all of docs/DESIGN made to set `node` instead of the one tokens.css file'],
  [['docs/DESIGN/tokens.css'], ['node'], 'docs/DESIGN/tokens.css dropped from `node` (POLY-128 R2: the web token-parity test reads it)'],
  [['docs/DESIGN/index.html', 'docs/DESIGN/tokens.html'], [], 'all of docs/DESIGN made to set `node` instead of the one tokens.css file'],
  // POLY-102 R5: every path a job executes or imports triggers that job.
  [['infra/ci/image.sh'], ['ci', 'image'], 'infra/ci/image.sh dropped from `image` (the POLY-132 gap), or dropped from `ci`'],
  [['infra/ci/install-trivy.sh'], ['ci', 'image'], 'infra/ci/install-trivy.sh dropped from `image`'],
  [['infra/ci/aggregate.mjs', 'infra/ci/anchor.mjs'], ['ci'], 'the image entries widened to all of infra/ci/ (the §2 exception lost)'],
  [['.trivyignore'], ['image'], '.trivyignore dropped from `image` (the scan reads it)'],
  [['tests/layers/tsc/package.json'], ['layers', 'image'], 'tests/layers/tsc/package.json dropped from `image` (it enters the image context)'],
  [['packages/config/src/index.ts', 'packages/config/log.schema.json'], ['node', 'db'], 'packages/config dropped from `db` (the closure of tests/db and of the spawned entrypoints reaches @poly/config)'],
  [['packages/db/sql/roles.sql'], ['node', 'db', 'backup'], 'packages/db/sql dropped from `db` (bootstrap reads it by join(DB_PKG, ...))'],
  [['packages/tenancy/src/index.ts'], ['node', 'db'], 'packages/tenancy dropped from `db` (tests/db imports it)'],
  [['packages/tenancy/permission-matrix.json'], ['node', 'db'], 'permission-matrix.json dropped from `db` (matrix.test reads it by join(ROOT, ...))'],
  [['apps/migrate/src/cli.ts'], ['node', 'db', 'e2e'], 'apps/migrate dropped from `db` (MIGRATE_CLI)'],
  [['apps/web/src/ops/status.ts', 'apps/web/src/ops/health.ts'], ['node', 'db'], 'apps/web/src/ops dropped from `db` (ops-status and ops-hardening import them)'],
  [['apps/web/src/main.ts'], ['node', 'db'], 'apps/web/src/main.ts dropped from `db` (ops-hardening crash handler)'],
  [['apps/web/src/routes/+page.svelte'], ['node', 'db'], 'the app\'s routes dropped from `db` (the built app is what the web-server suite serves, POLY-161)'],
  [['apps/web/src/lib/safe-next.test.ts'], ['node'], '`db` widened to the web unit tests (they need no database or build)'],
  [['tests/log/canary.ts'], ['node', 'db'], 'tests/log dropped from `db` (the canaries are imported by two db files)'],
  // POLY-95 R3: the infra suite and the Postgres FROM line are inputs of the jobs that read them.
  [['tests/infra/lint.test.ts'], ['image'], 'tests/infra dropped from `image` (the lint job and the container tests both read it)'],
  [['infra/postgres/Dockerfile'], ['image', 'db', 'e2e', 'backup'], 'infra/postgres/Dockerfile dropped from `db` (the battery builds from its FROM line)'],
  [['infra/postgres-major'], ['image', 'db', 'e2e'], 'infra/postgres-major dropped from `db`'],
  [['infra/postgres/postgresql.prod.conf', 'infra/compose/prod.yml', 'infra/lint/policy.json'], ['image', 'backup'], '`db` widened to all of infra/postgres, or infra/lint/compose dropped from `image`'],
  // POLY-97 (CI remedy, pins-review @ 5b2a5e90): the provisioning dry run is its own `provision` job; image keeps only what the database-stage test needs.
  [['infra/hetzner/create.sh'], ['provision'], 'infra/hetzner dropped from `provision`, or left in `image`'],
  [['infra/operator/dns-check.py'], ['provision'], 'infra/operator dropped from `provision`, or left in `image`'],
  [['tests/infra/operator/test_dns_check.py'], ['provision'], 'tests/infra/operator dropped from `provision`, or left in `image`'],
  [['tests/infra/provision/create.test.ts'], ['provision'], 'dry-run test files dropped from `provision`, or left in `image`'],
  [['tests/infra/vitest.provision.config.ts'], ['provision'], 'the provision vitest config dropped from `provision`, or left in `image`'],
  [['tests/infra/provision/box.ts'], ['image', 'provision'], 'the box helpers dropped from `image` (provision-db.test.ts imports them) or from `provision`'],
  [['infra/provision.sh'], ['image', 'provision'], 'infra/provision.sh dropped from `image` (the database-stage test runs it) or from `provision`'],
  [['infra/provision-check.sh'], ['image', 'provision'], 'infra/provision-check.sh dropped from `provision`'],
  [['tests/infra/image/provision-db.test.ts'], ['image'], 'the database-stage test dropped from `image`, or pulled into `provision`'],
  [['packages/db/sql/roles.sql'], ['node', 'db', 'provision', 'backup'], 'roles.sql dropped from `provision` (the database stage and D checks run it)'],
  // POLY-98 R11: polycarpic-ops (infra/ops/**) and its unit tests (tests/infra/ops/**) belong to `provision`, not `image`; the wiring pin file sits in tests/infra and stays in `image`.
  [['infra/ops/commands/status.py'], ['provision'], 'infra/ops left in `image` (the infra lookahead lacks ops/) or missing from `provision`'],
  [['infra/ops/install.sh'], ['provision'], 'infra/ops/install.sh left in `image` or missing from `provision`'],
  [['tests/infra/ops/test_status.py'], ['provision'], 'tests/infra/ops left in `image` or missing from `provision`'],
  [['tests/infra/provision/ops.test.ts'], ['provision'], 'the container test dropped from `provision`, or left in `image`'],
  [['tests/infra/ops-wiring.test.ts'], ['image'], 'the ops wiring pin (tests/infra/*.test.ts) pulled out of `image`, or caught by the ops/ exclusion'],
  [['infra/opsx/y.sh'], ['image'], 'the ops/ exclusion matching a prefix instead of the directory'],
  // POLY-141 E1: the web e2e step imports the db harness and apps/migrate
  [['tests/db/helpers/x.ts'], ['db', 'e2e'], 'tests/db/helpers dropped from `e2e`'],
  [['tests/db/docker/Dockerfile'], ['db', 'e2e'], 'tests/db/docker dropped from `e2e`'],
  [['apps/migrate/x.ts'], ['node', 'db', 'e2e'], 'apps/migrate dropped from `e2e`'],
  [['tests/db/a.test.ts'], ['db'], '`e2e` widened to all of tests/db'],
  // POLY-256: the e2e job's own definition and guard inputs run the legs
  [['.github/workflows/ci.yml'], ['db', 'ci', 'e2e'], 'ci.yml dropped from `e2e` (a PR that edits the e2e matrix then skips e2e)'],
  [['infra/ci/leg-budget.mjs'], ['ci', 'e2e'], 'leg-budget.mjs dropped from `e2e`'],
  [['infra/ci/slot-waits.mjs'], ['ci', 'e2e'], 'slot-waits.mjs dropped from `e2e`'],
  [['infra/ci/budgets.json'], ['db', 'ci', 'e2e'], 'budgets.json dropped from `e2e`'],
  [['apps/web/playwright.config.ts'], ['node', 'e2e'], 'playwright.config.ts dropped from `e2e`'],
  [['docs/PRD/index.html', 'packages/ledger/src/a.ts'], ['node', 'db'], 'a docs path anywhere in the list suppressing the code path (as-was {node}; packages/ledger joined the tenancy db paths at f89b770a because tests/db imports it)'],
];

describe('changes.mjs filter table', () => {
  for (const [paths, expected, mutation] of CASES) {
    it(`${paths.join(' + ')} -> {${expected.join(',')}}  [red if: ${mutation}]`, () => {
      const { r, out, trueKeys } = run(paths);
      expect(r.code, r.stderr).toBe(0);
      expect(Object.keys(out)).toEqual(expect.arrayContaining(['node', 'layers', 'db', 'image', 'ci'])); // the five keys are always printed (area keys: db-areas.test.ts)
      expect(trueKeys).toEqual(KEYS.filter((k) => expected.includes(k)));
    });
  }

  it('empty input fails closed (non-zero, no all-false output)  [red if: empty list maps to all-false]', () => {
    for (const input of ['', '\n', '  \n\n', '\0', ' \0\0']) {
      const r = node('changes.mjs', { input });
      expect(r.code).not.toBe(0);
      expect(r.stdout).not.toMatch(/=false/);
    }
  });
});

// POLY-141 C16 / S1: NUL-separated input. Each of these is red while changes.mjs splits on newlines.
describe('changes.mjs: NUL-separated input (POLY-141 C16, seceng S1)', () => {
  const keysOn = (paths: string[]) => run(paths).trueKeys;
  it('a later path is classified: README.md then packages/db/x.ts -> db  [red if: stdin is split on newlines, so the whole string is one path]', () => {
    expect(keysOn(['README.md', 'packages/db/x.ts'])).toEqual(['node', 'db']);
  });
  it('non-ASCII name packages/db/sql/café.sql -> db', () => { expect(keysOn(['README.md', 'packages/db/sql/café.sql'])).toContain('db'); });
  it('a tab in a name stays one path: packages/db/sql/a\tb.sql -> db', () => { expect(keysOn(['README.md', 'packages/db/sql/a\tb.sql'])).toContain('db'); });
  it('a newline in a name stays one path and does not split into a second one: docs/a\npackages/db/x.ts -> nothing', () => {
    expect(keysOn(['docs/a\npackages/db/x.ts'])).toEqual([]);
  });
  it('C26: non-empty input that does not end in NUL exits 1 with nothing on stdout (newline-separated is a fail-open otherwise)  [red while newline input is read as one path]', () => {
    for (const input of ['README.md\npackages/db/x.ts\n', 'packages/auth/src/x.ts\n', 'README.md\0packages/db/x.ts']) {
      const r = node('changes.mjs', { input });
      expect(r.code, JSON.stringify(input)).toBe(1);
      expect(r.stdout, JSON.stringify(input)).toBe('');
      expect(r.stderr).toMatch(/\S/);
    }
  });
  it('C26: NUL-terminated input still works (control)', () => {
    expect(node('changes.mjs', { input: 'README.md\0packages/db/x.ts\0' }).code).toBe(0);
  });
  it('the source reads stdin split on \\0', () => {
    const src = readFileSync(ci('changes.mjs'), 'utf8');
    expect(src).toMatch(/split\((['"])\\0\1\)/);
  });
});

// POLY-101 (seceng conditions 2 and 3, ruling §4): the paths that must start the auth row, one case each. The database paths set
// `db_auth` (RP and POOL, `db` job); every path sets `node` or `layers`, and both start `lint` (LINT). Matched on path alone: a bump
// may move only a transitive package (@better-auth/core, better-call), which no parse of "better-auth changed" would see.
describe('the auth row trigger set (POLY-101)', () => {
  const DATABASE = ['packages/auth/src/route-policy.ts', 'apps/auth/src/main.ts', 'packages/tenancy/src/index.ts', 'pnpm-lock.yaml', 'package.json', 'pnpm-workspace.yaml', '.npmrc',
    '.pnpmfile.cjs', '.pnpmfile.mjs', 'patches/better-auth@1.7.18.patch'];
  const LINT_ONLY = ['scripts/layers/generate.mjs', 'layers.json', 'eslint.config.js'];
  for (const p of [...DATABASE, ...LINT_ONLY]) {
    const db = DATABASE.includes(p);
    it(`${p} -> node or layers${db ? ', and db_auth with db' : ''}  [red if: the path is dropped from the filter]`, () => {
      const { r, out } = run([p]);
      expect(r.code, r.stderr).toBe(0);
      expect(out.node === 'true' || out.layers === 'true', `${p}: node=${out.node} layers=${out.layers}`).toBe(true);
      if (db) expect([out.db, out.db_auth], `${p}: db, db_auth`).toEqual(['true', 'true']);
    });
  }
  // B5: a patch or a pnpmfile changes what every package installs, so it is a shared path.
  for (const p of ['.pnpmfile.cjs', 'patches/better-auth@1.7.18.patch']) {
    it(`${p} -> node and every db area  [red if: it is missing from \`node\` or DB_SHARED]`, () => {
      const { out } = run([p]);
      expect([out.node, out.db_auth, out.db_tenancy, out.db_migrate, out.db_ops]).toEqual(['true', 'true', 'true', 'true', 'true']);
    });
  }
  it('the two new patterns are anchored at the root: docs/patches/x and docs/.pnpmfile.cjs set nothing', () => {
    expect(run(['docs/patches/x.md', 'docs/.pnpmfile.cjs']).trueKeys).toEqual([]);
  });
  it('every workspace manifest that names better-auth or @better-auth/* sets db_auth  [red if: a package outside the auth paths takes the dependency]', () => {
    const globs = (parse(readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf8')) as { packages: string[] }).packages;
    const dirs = globs.flatMap((g) => (g.endsWith('/*') ? readdirSync(join(ROOT, g.slice(0, -2))).map((d) => `${g.slice(0, -2)}/${d}`) : [g]));
    const manifests = ['package.json', ...dirs.map((d) => `${d}/package.json`)].filter((f) => existsSync(join(ROOT, f)));
    const naming = manifests.filter((f) => {
      const m = JSON.parse(readFileSync(join(ROOT, f), 'utf8'));
      return ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap((k) => Object.keys(m[k] ?? {})).some((n) => n === 'better-auth' || n.startsWith('@better-auth/'));
    });
    expect(naming, 'the walk found the known consumers').toEqual(expect.arrayContaining(['package.json', 'packages/auth/package.json']));
    for (const f of naming) expect(run([f]).out.db_auth, f).toBe('true');
  });
});

// POLY-143 ruling §5: `node infra/ci/changes.mjs --gate` prints `gate=full` or `gate=light` for the same NUL-separated diff.
// Full when any path is a migration or its SQL, under packages/auth or apps/auth, sets the `deploy` key, sets the `ci` key, or matches the
// cairn detector's pattern (scripts/cairn/, .claude/, process/WORKFLOW.md, process/TRACKER.md, .githooks/). Anything else is light; empty input exits 1.
describe('changes.mjs --gate: the lighter-gate classifier (POLY-143 item 5)', () => {
  const gate = (paths: string[]) => {
    const r = node('changes.mjs', { args: ['--gate'], input: paths.join('\0') + '\0' });
    return { r, g: /^gate=(full|light)$/m.exec(r.stdout)?.[1] ?? null };
  };
  const FULL: [string, string][] = [
    ['packages/db/migrations/0033_x.sql', 'migrations dropped from the full rules'],
    ['packages/db/sql/roles.sql', 'packages/db/sql dropped from the full rules'],
    ['packages/auth/src/options.ts', 'packages/auth dropped from the full rules'],
    ['packages/auth/src/options.test.ts', 'packages/auth made light for test files'],
    ['apps/auth/src/main.ts', 'apps/auth dropped from the full rules'],
    ['infra/deploy/compose-version', 'the deploy key no longer makes the gate full'],
    ['apps/web/vite.config.ts', 'a deploy-key path (the vite config) made light'],
    ['.github/workflows/ci.yml', 'the ci key no longer makes the gate full'],
    ['infra/ci/pre-pr.mjs', 'infra/ci dropped from the full rules'],
    ['tests/ci/x.test.ts', 'tests/ci dropped from the full rules'],
    ['scripts/cairn/run_tests.py', 'the cairn detector\'s scripts/cairn/ pattern dropped'],
    ['.claude/hooks/x.sh', 'the cairn detector\'s .claude/ pattern dropped'],
    ['process/WORKFLOW.md', 'process/WORKFLOW.md dropped (workflow loops means the process workflow too)'],
    ['process/TRACKER.md', 'process/TRACKER.md dropped'],
    ['.githooks/pre-push', '.githooks/ dropped'],
    // seceng 9: security-relevant code outside the listed paths; delete the rule to see its case red
    ['packages/config/src/index.ts', 'packages/config/ dropped (the loader that refuses development mode in a release image)'],
    ['packages/db/src/pool.ts', 'packages/db/src dropped (roles, pools, startup checks)'],
    ['apps/web/src/hooks.server.ts', 'web\'s security gate dropped'],
    ['apps/web/src/lib/server/limiter.ts', 'web\'s server-side limiter dropped'],
    ['.gitleaksignore', 'the secret scanner\'s ignore list dropped'],
    ['pnpm-workspace.yaml', 'pnpm-workspace.yaml dropped (dependency policy)'],
    ['pnpm-lock.yaml', 'pnpm-lock.yaml dropped (dependency changes)'],
    ['packages/ui/package.json', '**/package.json dropped (a nested manifest)'],
  ];
  for (const [p, mutation] of FULL) {
    it(`${p} -> gate=full  [red if: ${mutation}]`, () => {
      const { r, g } = gate([p]);
      expect(r.code, r.stderr).toBe(0);
      expect(g).toBe('full');
    });
  }
  it('a web route, a web unit test, a tests/db file and a doc are light  [red if: everything under apps/ or tests/ is made full]', () => {
    for (const p of ['apps/web/src/routes/x.svelte', 'apps/web/src/lib/safe-next.test.ts', 'tests/db/a.test.ts', 'docs/PRD/index.html', 'apps/web/tests/e2e/a.spec.ts']) {
      const { r, g } = gate([p]);
      expect(r.code, `${p}: ${r.stderr}`).toBe(0);
      expect(g, p).toBe('light');
    }
  });
  it('a mix of a light path and a full one is full  [red if: the first path decides]', () => {
    expect(gate(['apps/web/src/routes/x.svelte', 'packages/auth/src/a.ts']).g).toBe('full');
    expect(gate(['packages/auth/src/a.ts', 'apps/web/src/routes/x.svelte']).g).toBe('full');
  });
  it('an empty diff exits 1 and prints no gate line  [red if: empty maps to light]', () => {
    for (const input of ['', '\0']) {
      const r = node('changes.mjs', { args: ['--gate'], input });
      expect(r.code).toBe(1);
      expect(r.stdout).not.toMatch(/gate=/);
    }
  });
  it('non-NUL input exits 1 like the key mode  [red if: --gate reads newline-separated paths]', () => {
    const r = node('changes.mjs', { args: ['--gate'], input: 'packages/auth/src/a.ts\n' });
    expect(r.code).toBe(1);
    expect(r.stdout).toBe('');
  });
});
