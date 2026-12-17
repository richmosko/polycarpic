import { defineConfig } from 'vitest/config';

// Run: pnpm vitest run -c tests/db/vitest.config.ts   (Docker, or POLY_TEST_PG_URL pointing at a pgtap-enabled server)
//
// Two projects in one invocation (POLY-141): every file runs in parallel (db-parallel) except SERIAL, which runs
// afterwards, one file at a time (db-serial). The cluster-wide `roles.sql` step is serialised across workers by
// helpers/bootstrap-lock.ts, so parallel files never collide on it. globalSetup stays at the root: one container.
//
// SERIAL files write or read cluster-wide state, or are timing-sensitive under contention:
//   runner         role-membership GRANT/REVOKE and cluster-wide pg_locks reads
//   template-clone asserts the login roles' stored password hashes
//   ops-hardening  a 4.8 s production timeout, not measured under contention
//   pgtap-membership role-membership GRANTs planted in pgTAP 08's rolled-back transaction (POLY-152 N2)
//   gate-check-membership role-membership GRANTs planted with the deploy-gate check, each rolled back (POLY-149e)
//   gate-check-role-setting poly_auth's cluster-wide role setting, planted and restored (POLY-137)
//   web-server*    spawn main.ts, which binds the fixed port 3000 (POLY-161)
//   locked-routes  the same server, the same port (POLY-166)
//   dashboard-timing the 2-second dashboard render (POLY-63 criterion 10), timed without contention
//   contra-race    reads pg_stat_activity to build the contra lock orders (POLY-215 S6), as account-inactive-race
//   account-move-race reads pg_stat_activity to build the move's lock orders (POLY-212 R3, R4), as contra-race
//   search-timing  POLY-225 SC6: plan shape over 200,000 foreign rows and Persona 1 timing, without contention
//   search-cost    POLY-225 SC5: the process-wide in-flight caps and the shared pool, which a parallel file would share
//   page-reads-plan POLY-238: page plans over bulk fixtures, and the shared pool's settings after every page
export const SERIAL = ['tests/db/manual-entry-disabled.test.ts', 'tests/db/runner.test.ts', 'tests/db/template-clone.test.ts', 'tests/db/ops-hardening.test.ts', 'tests/db/pgtap-membership.test.ts', 'tests/db/gate-check-membership.test.ts', 'tests/db/gate-check-role-setting.test.ts', 'tests/db/web-server.test.ts', 'tests/db/web-server-start.test.ts', 'tests/db/web-server-limits.test.ts', 'tests/db/locked-routes.test.ts', 'tests/db/account-inactive-race.test.ts', 'tests/db/dashboard-timing.test.ts', 'tests/db/contra-race.test.ts', 'tests/db/account-move-race.test.ts', 'tests/db/search-timing.test.ts', 'tests/db/search-cost.test.ts', 'tests/db/page-reads-plan.test.ts'];

export default defineConfig({
  // POLY-129: entities-api imports apps/web, whose tsconfig extends the `$app/tsconfig` that only `svelte-kit sync` writes; the
  // tests need no SvelteKit types, so the transform reads no tsconfig (as apps/web/vitest.config.ts does).
  oxc: { tsconfig: false } as never,
  test: {
    globalSetup: ['tests/db/global-setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 300_000,
    // 4 vCPU on the CI runner, one left for Postgres; pinned so a local run has the CI shape.
    maxWorkers: 3,
    projects: [
      {
        extends: true,
        test: {
          name: 'db-parallel',
          include: ['tests/db/**/*.test.ts'],
          exclude: SERIAL,
          fileParallelism: true,
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: {
          name: 'db-serial',
          include: SERIAL,
          fileParallelism: false,
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
