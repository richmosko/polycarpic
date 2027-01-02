// POLY-96 change filter (ruling §2). Changed paths on stdin -> `key=true|false` for every key (TABLE's and the db area keys).
// Input is NUL-separated. Empty input fails closed: an empty diff is a filter failure, never "nothing changed".
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// POLY-141 R3: the db battery is split into area sub-batteries. A path in DB_SHARED runs every area; a `db` path in no
// area also runs every area (fail closed). Each area's `paths` lists what its tests import or read beyond their own files;
// tests/ci/db-filter-imports.test.ts proves the closure of each area lies inside its paths or the shared set.
export const DB_SHARED = [
  /^packages\/db\//, /^apps\/migrate\//, /^packages\/config\//,
  /^tests\/db\/helpers\//, /^tests\/db\/global-setup\.ts$/, /^tests\/db\/vitest\.config\.ts$/, /^tests\/db\/docker\//,
  /^infra\/postgres\/Dockerfile$/, /^infra\/postgres-major$/, /^pnpm-lock\.yaml$/,
  // POLY-101 B5: an install hook or a patch changes a dependency's code; B2: the db job runs auth-row.mjs.
  /^\.pnpmfile\./, /^patches\//, /^infra\/ci\/auth-row\.mjs$/,
  // S8: the root manifests and config every package resolves through.
  /^package\.json$/, /^pnpm-workspace\.yaml$/, /^\.npmrc$/, /^tsconfig[^/]*\.json$/, /^apps\/web\/package\.json$/, /^apps\/web\/tsconfig\.json$/,
  // C25: the files the db job itself executes (its steps, the area selector, the timing report, the preflight).
  /^\.github\/workflows\/ci\.yml$/, /^infra\/ci\/(changes\.mjs|db-shards\.mjs|job-report\.mjs|budgets\.json)$/,
  /^tests\/ci\/(db-filter-imports\.test\.ts|db-areas\.test\.ts|db-harness\.test\.ts|db-shards\.test\.ts|db-sandbox-gate\.test\.ts|db-sandbox-gate-sites\.test\.ts|db-harness-secret-env\.test\.ts|helpers\.ts|vitest\.config\.ts)$/,
];
const T = (names) => names.map((n) => `tests/db/${n}.test.ts`);
export const DB_AREAS = {
  auth: {
    tests: T(['auth-client-ip', 'auth-fields', 'auth-route-policy', 'auth-routing-pool', 'auth-second-step', 'auth-session', 'second-step-flow', 'second-step-gates', 'second-step-challenge', 'second-step-reset', 'auth-signup-wrap', 'auth-signup-invite', 'auth-new-user-step', 'operator-invite', 'identity-marker', 'auth-enter-session', 'auth-provision-person', 'auth-service-grants', 'auth-signin-tx', 'auth-refresh', 'auth-service-main', 'session-handle-enter', 'session-handle-attach', 'session-handle-definers', 'session-handle-signin', 'session-handle-paths', 'session-handle-pins', 'second-step-lock', 'sign-in-record', 'auth-hash-busy', 'revocation', 'enter-session-slide', 'sign-in-controls-pins', 'gate-check', 'second-step-screens', 'second-step-lock-band', 'step-up-reauth', 'method-audit', 'last-method-guard', 'auth-method-hold', 'auth-mail-flows', 'auth-notice-triggers', 'worker-mail-jobs', 'provider-signup', 'provider-callback', 'provider-deadline', 'provider-linking', 'provider-routes', 'offers-signup', 'export-mail']),
    paths: [/^apps\/auth\//, /^packages\/auth\//, /^packages\/tenancy\//, /^apps\/worker\/src\/cli\//, /^apps\/worker\/src\/startup\.ts$/, /^apps\/worker\/package\.json$/, /^bin\/polycarpic$/, /^infra\/postgres\/gate-check\.(sh|sql)$/, /^infra\/backup\/always-triggers\.txt$/,
      // POLY-137: the worker's job modules and the mailer package are imported by the auth area's mail tests
      /^apps\/worker\/src\/jobs\//, /^packages\/mail\//],
  },
  tenancy: {
    tests: T(['tenancy', 'review-reads-pin', 'founder', 'owner-transition', 'role-raise-refusal', 'matrix', 'wrappers', 'battery', 'pgtap', 'entity-members', 'entities-api', 'offers', 'offers-api', 'seat-change-notices', 'link-health-notices', 'ledger-tables', 'ledger-append-only', 'ledger-rules', 'ledger-numbering', 'ledger-migration', 'ledger-matrix', 'ledger-posting', 'ledger-mirror', 'ledger-bounds', 'ledger-property', 'ledger-chain', 'ledger-chain-grants', 'ledger-chain-text', 'ledger-chain-verify', 'ledger-chain-backfill', 'drill-trigger-list', 'custodial-tables', 'custodial-seed', 'chart-seed', 'chart-migration', 'chart-numbering', 'chart-shape', 'chart-shape-catalog', 'chart-export-recheck', 'posting-bank-basis', 'chart-provider-ingest', 'chart-provider-category', 'chart-postable', 'chart-templates', 'chart-custodial-shapes', 'chart-routes', 'account-guard-all', 'account-guard-app', 'account-add', 'account-migration', 'account-postable', 'account-routes', 'account-inactive', 'account-remove', 'account-catalog', 'account-tree', 'account-suggest', 'custodial-ledger', 'custodial-backfill', 'custodial-service', 'custodial-api', 'custodial-create-form', 'import-tables', 'import-link', 'import-link-post', 'import-fault-500', 'import-created-xid', 'import-unlink', 'import-unlink-finish', 'import-connection-request', 'import-persona-link', 'import-couple-staging', 'credential-keys', 'connections-list-route', 'connections-unlink-route', 'import-sync-request', 'import-schedule', 'import-schedule-due', 'connections-tombstone-post', 'import-enter-job', 'import-grants', 'import-policies', 'import-poll', 'import-failure', 'import-writer', 'posting-slice', 'posting-migration', 'posting-schema', 'posting-gates-db', 'posting-tables-db', 'posting-save', 'posting-post', 'posting-bulk', 'posting-list', 'per-entity-lock', 'export-lists', 'export-write-seq', 'export-definers', 'export-head', 'export-recheck', 'export-route', 'export-recheck-route', 'export-page', 'export-caps', 'manual-entry-guards', 'manual-entry-routes', 'manual-entry-reads', 'adjustment-feed', 'adjustment-routes', 'adjustment-shape', 'closed-accounts-markers', 'import-opening', 'import-revoke', 'journal-entry-marked', 'journal-entry-marked-restore', 'linked-opening', 'feed-ranges', 'feed-map', 'feed-move', 'feed-hand', 'feed-gate', 'feed-catalog', 'feed-backfill', 'feed-races', 'feed-opening-bound', 'feed-identity', 'feed-hand-spans', 'feed-races-owed', 'feed-logs', 'feeds-221', 'connect-map-refused-log', 'connect-provider-fields', 'import-first-range', 'reconciliation-seed', 'system-parent-lock', 'correct-import', 'correct-import-guards', 'correct-import-catalog', 'correct-import-routes', 'correct-import-migration', 'correct-import-reads', 'ungroup-import', 'ungroup-route-drafts', 'ungroup-routes', 'ungroup-reads', 'ungroup-cut', 'ungroup-catalog', 'ungroup-race', 'dashboard-reads', 'dashboard-sheet', 'dashboard-recent', 'dashboard-recent-hand', 'dashboard-page', 'dashboard-hand-book', 'combine-import', 'combine-guards', 'ledger-chain-v2', 'combine-routes', 'combine-reads', 'combine-catalog', 'combine-migration', 'combine-purge', 'combine-export', 'contra-guard', 'contra-change', 'contra-audit', 'contra-catalog', 'contra-routes', 'chart-templates-rows', 'chart-templates-catalog', 'chart-copy', 'chart-copy-routes', 'chart-copy-cap', 'chart-templates-backfill', 'chart-preview-routes', 'gl-totals', 'gl-reads-gate', 'gl-routes', 'chart-one-pass', 'account-move-catalog', 'account-move', 'account-move-copy', 'account-move-guard', 'account-move-routes', 'reserved-names', 'account-move-balances', 'search-rls', 'search-migration', 'search-reads', 'search-tsquery', 'search-routes', 'search-ties', 'search-unanalyzed', 'dashboard-rows', 'role-timeouts', 'busy-routes', 'account-reactivate', 'account-name-invisible', 'line-currency', 'replaced-definers', 'drill-restore-point', 'rls-policy-pin', 'guard-messages-pin', 'replacement-needs-reversal', 'drill-ledger-check', 'chart-reshape-migration', 'chart-reshape-guards', 'chart-reshape-catalog', 'chart-reshape-reads', 'picker-reads']),
    paths: [/^packages\/tenancy\//, /^tests\/db\/pgtap\//,
      // POLY-220: feed-gate runs infra/postgres/gate-check.sql against a database with ranges
      /^infra\/postgres\/gate-check\.sql$/,
      // POLY-109: the drill's trigger list is compared with the catalog, and the status item's query runs against a database
      /^infra\/backup\/restore-lib\.sh$/, /^infra\/ops\/status\/10_ledger\.py$/,
      // POLY-190: the one trigger list, and drill-restore-point sources the lib, runs drill.sh's usage check and reads the archive timeout
      /^infra\/backup\/always-triggers\.txt$/, /^infra\/drill\.sh$/, /^infra\/postgres\/postgresql\.prod\.conf$/,
      // POLY-107: the ledger files import packages/ledger, so a change there runs them
      /^packages\/ledger\//,
      // POLY-191: posting-list runs the real layout load before the Transactions page load
      /^apps\/web\/src\/routes\/\+layout\.server\.ts$/,
      // POLY-64: the import tests run packages/import and the worker's import job
      /^packages\/import\//, /^packages\/parse\//, /^apps\/parser\//, /^packages\/secrets\//, /^apps\/worker\/src\/jobs\/(import-poll|import-due|import-attempts|schedule)\.ts$/,
      // POLY-191: the posting files reach packages/posting through the drafts and rules routes, and the transactions page load
      /^packages\/posting\//, /^apps\/web\/src\/routes\/transactions\//,
      // POLY-63: dashboard-page runs the dashboard page load
      /^apps\/web\/src\/routes\/dashboard\//,
      // POLY-108: custodial-api runs the Custodial Accounts page load (apps/web/src/routes/custodial-accounts)
      // POLY-129: entities-api runs web's real hooks and /api/v1 entity routes, which enter by @poly/auth/web
      /^apps\/web\/src\/routes\/api\//, /^apps\/web\/src\/routes\/invitation\//, /^apps\/web\/src\/routes\/custodial-accounts\//, /^apps\/web\/src\/routes\/settings\/export\//, /^apps\/web\/src\/lib\//, /^apps\/web\/src\/hooks\.server\.ts$/, /^packages\/auth\/src\/web/],
  },
  migrate: {
    tests: T(['checks', 'connection', 'migrate-run-helper', 'pgtap-membership', 'gate-check-membership', 'gate-check-role-setting', 'migration-0017', 'migration-0022', 'migration-0031', 'runner', 'template-clone', 'gate-trigger-list']),
    paths: [/^infra\/postgres\/gate-check\.(sh|sql)$/, /^infra\/backup\/always-triggers\.txt$/], // POLY-190: the gate reads the trigger list
  },
  ops: {
    tests: T(['ops-status', 'ops-hardening', 'web-server', 'web-server-start', 'web-server-limits', 'web-server-timers', 'locked-routes', 'account-inactive-race', 'manual-entry-disabled', 'dashboard-timing', 'contra-race', 'account-move-race', 'search-timing', 'search-cost', 'page-reads-plan']),
    paths: [/^apps\/web\/src\/ops\//, /^apps\/web\/src\/(?!.*\.test\.ts$)/, /^apps\/web\/(static\/|vite\.config\.ts$|bundle-packages\.(ts|txt)$|svelte\.config\.js$)/, /^infra\/ci\/bundle-packages\.mjs$/, /^apps\/web\/tests\/helpers\/fake-dns\.ts$/, /^apps\/web\/src\/main\.ts$/, /^apps\/web\/src\/startup\.ts$/, /^tests\/log\//,
      // POLY-166 (ruling addendum 3): what locked-routes' answers depend on
      /^packages\/tenancy\//, /^packages\/auth\/src\/web/, /^packages\/(ledger|posting|import|parse|secrets)\//], // POLY-196: packages/import reaches packages/parse
  },
};
const areaMatches = (name, p) => DB_AREAS[name].tests.includes(p) || DB_AREAS[name].paths.some((re) => re.test(p));

export const TABLE = {
  node: [
    /^packages\//, /^apps\//, /^package\.json$/, /^pnpm-lock\.yaml$/, /^pnpm-workspace\.yaml$/, /^turbo\.json$/,
    /^tsconfig[^/]*\.json$/, /^eslint\.config\.js$/, /^\.npmrc$/, /^tests\/config\//, /^tests\/image\//, /^tests\/log\//,
    /^docs\/DESIGN\/tokens\.css$/, /^\.pnpmfile\./, /^patches\//,
  ],
  layers: [
    /^layers\.json$/, /^docs\/ARCH\/index\.html$/, /^scripts\/layers\//, /^tests\/layers\//, /^eslint\.config\.js$/,
    /^packages\/[^/]+\/package\.json$/, /^apps\/[^/]+\/package\.json$/,
  ],
  // POLY-102 R5: every path a job executes or imports, transitively, triggers that job.
  db: [
    /^tests\/db\//, /^packages\/tenancy\//, /^packages\/ledger\//, /^packages\/posting\//, /^packages\/import\//, /^packages\/parse\//, /^apps\/parser\//, /^packages\/secrets\//, /^packages\/auth\//, /^apps\/auth\//,
    /^apps\/worker\/src\/cli\//, /^apps\/worker\/src\/startup\.ts$/, /^apps\/worker\/package\.json$/, /^bin\/polycarpic$/,
    /^apps\/worker\/src\/jobs\//, /^packages\/mail\//,
    /^infra\/postgres\/gate-check\.(sh|sql)$/, /^infra\/backup\/always-triggers\.txt$/,
    /^apps\/web\/src\/ops\//, /^apps\/web\/src\/(?!.*\.test\.ts$)/, /^apps\/web\/(static\/|vite\.config\.ts$|bundle-packages\.(ts|txt)$|svelte\.config\.js$)/, /^infra\/ci\/bundle-packages\.mjs$/, /^apps\/web\/tests\/helpers\/fake-dns\.ts$/, /^apps\/web\/src\/main\.ts$/, /^apps\/web\/src\/startup\.ts$/, /^tests\/log\//,
    ...DB_SHARED,
  ],
  // POLY-97: infra/hetzner/ and infra/operator/ and the dry-run test files belong to the `provision` job. infra/provision*.sh and the
  // box helpers (Dockerfile, fakes, box.ts, pg.ts) stay here too, because tests/infra/image/provision-db.test.ts runs them.
  image: [/^Dockerfile/, /^\.dockerignore$/, /^compose[^/]*\.yml$/, /^Caddyfile/, /^infra\/(?!ci\/|hetzner\/|operator\/|ops\/)/, /^bin\//,
    /^apps\/parser\//, /^packages\/parse\//, // POLY-196: the parser sandbox's container tests and its memory record run in this job
    /^infra\/ci\/(image|install-trivy)\.sh$/, /^infra\/ops\/lib\/(release|compose_guard|ts)\.py$/, /^tests\/infra\/ops\/fixtures\//, // POLY-100: F1's built-image test feeds the bundle to the installed `read_tar`; the lint fixtures run guard_real.py (guard, release, ts) on real renders
    /^tests\/infra\/(?!operator\/|ops\/)(?!provision\/[^/]*\.test\.ts$)(?!vitest\.provision\.config\.ts$)/, /^\.trivyignore$/, /^tests\/layers\/tsc\/package\.json$/,
  ],
  // POLY-97 (CI remedy, pins-review @ 5b2a5e90): the provisioning dry run, shellcheck and the operator-tool unit tests. Reads the compose
  // files (secret table), the Postgres pin and prod config (D checks), roles.sql, and the workflow that defines the job.
  provision: [/^infra\/hetzner\//, /^infra\/provision(-check)?\.sh$/, /^infra\/operator\//, /^infra\/ops\//, /^infra\/deploy\//, /^tests\/infra\/(provision|operator|ops)\//, /^tests\/infra\/vitest\.provision\.config\.ts$/,
    /^infra\/compose\//, /^infra\/postgres\//, /^packages\/db\/sql\/roles\.sql$/, /^\.github\/workflows\/ci\.yml$/,
    /^infra\/backup\//, /^infra\/(restore|drill)\.sh$/], // POLY-99: the shellcheck step and the unit files the provision dry run installs
  // POLY-99 (ruling Guards): the backup, uploader, restore and drill container suite (tests/infra/backup) is the `backup` job of ci.yml and
  // runs only when one of the files it exercises changes; most PRs pay nothing for it.
  backup: [/^infra\/backup\//, /^infra\/(restore|drill)\.sh$/, /^infra\/postgres\//, /^packages\/db\/sql\/roles\.sql$/, /^infra\/compose\/prod\.yml$/,
    /^infra\/ops\/commands\/(backup|upload)\.py$/, /^tests\/infra\/backup\//, /^tests\/infra\/vitest\.backup\.config\.ts$/],
  ci: [/^\.github\/workflows\//, /^infra\/ci\//, /^tests\/ci\//],
  // POLY-100 T-real (ruling 3765f358): the one real deploy, the `deploy-real` job. Only what a real deploy touches: the image and its entrypoint,
  // the tool and what the bundle holds, the settings contract, migrations and their runner, startup code and the health route, and the test itself.
  deploy: [
    /^Dockerfile$/, /^\.dockerignore$/, /^bin\/polycarpic$/,
    /^infra\/(ops|deploy|compose|caddy|postgres|backup)\//, /^infra\/postgres-major$/, /^infra\/provision(-check)?\.sh$/, /^infra\/ci\/(image|images-env|install-compose|deploy-real-undo)\.sh$/, /^infra\/ci\/deploy-real-sweep\.mjs$/,
    /^packages\/config\/(src\/(?!.*\.test\.ts$)|package\.json$)/,
    /^packages\/db\/(migrations|sql)\//, /^packages\/db\/src\/(migrate|journal|connection|pool|startup|index)\.ts$/,
    /^apps\/migrate\/src\/(cli|run|index)\.ts$/, /^apps\/(web|worker)\/src\/(main|startup)\.ts$/,
    // POLY-170 R5: the job holds the burst at auth's memory limit (1-z-auth-memory), so what moves auth's memory sets the key: the service, its
    // library, and the lockfile (a library upgrade can change the hash or what is loaded). Unit tests set nothing.
    /^apps\/auth\/src\/(?!.*\.test\.ts$)/, /^packages\/auth\/(?!.*\.test\.ts$)/, /^pnpm-lock\.yaml$/,
    /^apps\/parser\/src\/(?!.*\.test\.ts$)/, /^packages\/parse\/src\/(?!.*\.test\.ts$)/, // POLY-196: the real deploy starts the parser container and waits for its health check
    /^apps\/worker\/src\/jobs\/index\.ts$/, /^apps\/web\/src\/ops\/(health|probe|server|zone|console)\.ts$/,
    // POLY-161 R9, R14, R15: the web server the image now runs: its hooks, the signed-out set, the redirect guard, the CSP, the page shell, the health route, the build's configuration and the bundle's package list
    /^apps\/web\/src\/hooks\.server\.ts$/, /^apps\/web\/src\/lib\/(public-routes|safe-next|csp)\.ts$/, /^apps\/web\/src\/app\.html$/, /^apps\/web\/src\/routes\/api\/v1\/health\/\+server\.ts$/,
    /^apps\/web\/(vite\.config|bundle-packages)\.ts$/, /^apps\/web\/package\.json$/, /^infra\/ci\/bundle-packages\.mjs$/,
    /^tests\/infra\/deploy-real\//, /^tests\/infra\/vitest\.deploy-real\.config\.ts$/, /^infra\/ci\/changes\.mjs$/, /^\.github\/workflows\/ci\.yml$/,
  ],
  // POLY-141 E1: what the web e2e server imports or reads that turbo cannot see (it follows workspace packages only):
  // the db harness helpers and image build, apps/migrate, the Postgres pin, and the job's own definition and guard inputs (ci.yml, leg-budget, slot-waits, budgets.json, playwright.config.ts). Runs only the `unit` job's e2e step.
  e2e: [/^apps\/auth\/src\//, /^packages\/mail\//, /^tests\/db\/helpers\//, /^tests\/db\/docker\//, /^apps\/migrate\//, /^infra\/postgres\/Dockerfile$/, /^infra\/postgres-major$/, /^\.github\/workflows\/ci\.yml$/, /^infra\/ci\/(leg-budget\.mjs|slot-waits\.mjs|budgets\.json)$/, /^apps\/web\/playwright\.config\.ts$/],
};

// One key per db sub-battery. `db` is always the OR of these.
export const AREA_NAMES = Object.keys(DB_AREAS);
export const AREA_KEYS = AREA_NAMES.map((n) => `db_${n}`);
export const ALL_KEYS = [...Object.keys(TABLE), ...AREA_KEYS];

export function classify(paths) {
  const out = {};
  for (const [k, res] of Object.entries(TABLE)) out[k] = paths.some((p) => res.some((re) => re.test(p)));
  for (const n of AREA_NAMES) out[`db_${n}`] = false;
  for (const p of paths.filter((q) => TABLE.db.some((re) => re.test(q)))) {
    const hit = DB_SHARED.some((re) => re.test(p)) ? AREA_NAMES : AREA_NAMES.filter((n) => areaMatches(n, p));
    for (const n of hit.length ? hit : AREA_NAMES) out[`db_${n}`] = true; // a db path in no area runs every area
  }
  return out;
}

// POLY-143 item 5: the lighter pre-PR gate. `full` when any changed path is one a light loop must not skip the local container gate for; `light` otherwise.
// An unknown path is light: a light loop still gets one full CI dispatch run, so what it gives up is local container runs, never CI coverage.
const GATE_FULL = [
  /^packages\/db\/(migrations|sql)\//, /^packages\/auth\//, /^apps\/auth\//,
  // the cairn detector's own pattern (infra/ci/cairn-changes.sh), minus the tracker records: the process workflow and its tooling
  /^(scripts\/cairn\/|\.claude\/|process\/WORKFLOW\.md$|process\/TRACKER\.md$|\.githooks\/|tests\/workflow\/)/,
  // security-relevant code outside the paths above (seceng 9)
  /^packages\/config\//, /^packages\/db\/src\//, /^apps\/web\/src\/hooks\.server\.ts$/, /^apps\/web\/src\/lib\/server\//, /^\.gitleaksignore$/,
  /^pnpm-workspace\.yaml$/, /^pnpm-lock\.yaml$/, /(^|\/)package\.json$/,
];
export function gateClass(paths) {
  const keys = classify(paths);
  return keys.deploy || keys.ci || paths.some((p) => GATE_FULL.some((re) => re.test(p))) ? 'full' : 'light';
}

// `--db-select`: env DB_AUTH DB_TENANCY DB_MIGRATE DB_OPS, each exactly true|false. Prints `all`, or the selected test files.
// Exit 1 on a map that disagrees with the disk, on no area on, or on a bad value. The caller checks every line again (S7).
async function dbSelect() {
  const fail = (m) => { console.error(`changes.mjs --db-select: ${m}`); process.exit(1); };
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const listed = AREA_NAMES.flatMap((n) => DB_AREAS[n].tests);
  const onDisk = readdirSync(join(root, 'tests/db')).filter((f) => f.endsWith('.test.ts')).map((f) => `tests/db/${f}`);
  for (const f of listed) {
    if (!/^tests\/db\/[a-z0-9-]+\.test\.ts$/.test(f)) fail(`${f} has an unexpected name`);
    if (!onDisk.includes(f)) fail(`${f} is in the area map but not on disk`);
    if (listed.filter((x) => x === f).length !== 1) fail(`${f} is in more than one area`);
  }
  for (const f of onDisk) if (!listed.includes(f)) fail(`${f} is in no area`);
  const on = [];
  for (const n of AREA_NAMES) {
    const v = process.env[`DB_${n.toUpperCase()}`];
    if (v !== 'true' && v !== 'false') fail(`DB_${n.toUpperCase()} is ${JSON.stringify(v)}, not exactly true or false`);
    if (v === 'true') on.push(n);
  }
  if (on.length === 0) fail('no area is on');
  const shard = process.env.DB_SHARD;
  if (shard !== undefined) {
    // POLY-214: one shard's part of the selection, always an explicit list (an empty one prints nothing).
    const { SHARD_COUNT, partition, loadSerial } = await import('./db-shards.mjs');
    if (!/^[1-9]$/.test(shard) || Number(shard) > SHARD_COUNT) fail(`DB_SHARD is ${JSON.stringify(shard)}, not 1..${SHARD_COUNT}`);
    const sel = on.length === AREA_NAMES.length ? onDisk : on.flatMap((n) => DB_AREAS[n].tests);
    for (const f of partition(sel, await loadSerial())[Number(shard) - 1]) console.log(f);
    return;
  }
  if (on.length === AREA_NAMES.length) console.log('all');
  else for (const f of on.flatMap((n) => DB_AREAS[n].tests).sort()) console.log(f);
}

if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  if (process.argv.includes('--db-select')) {
    await dbSelect();
  } else if (process.argv.includes('--none')) {
    // A ledger-only push (anchor.mjs): no heavy suite reruns. Every key false.
    for (const k of ALL_KEYS) console.log(`${k}=false`);
  } else {
    // stdin is NUL-separated (`git diff --no-renames -z --name-only`): a name is never quoted or split.
    const raw = readFileSync(0, 'utf8');
    // C26: git's `-z` output always ends in NUL. Anything else (newline-separated paths) would be read as one path and fail open.
    if (raw.trim() !== '' && !raw.endsWith('\0')) {
      console.error('changes.mjs: stdin is not NUL-terminated (use `git diff --no-renames -z --name-only`); failing closed');
      process.exit(1);
    }
    const paths = raw.split('\0').filter((p) => p.trim() !== '');
    if (paths.length === 0) {
      console.error('changes.mjs: no changed paths on stdin; failing closed');
      process.exit(1);
    }
    if (process.argv.includes('--gate')) {
      console.log(`gate=${gateClass(paths)}`);
    } else {
      const out = classify(paths);
      for (const k of ALL_KEYS) console.log(`${k}=${out[k]}`);
    }
  }
}
