import { defineConfig, devices } from '@playwright/test';
import { skipThisRun } from './tests/e2e/chromium-gate.ts';

const port = Number(process.env.E2E_PORT ?? 4173);
// POLY-224 E2: one Chromium probe per run; a refused launch in a sandboxed shell with CI unset skips the run by naming the cause, any other state goes on or fails.
const skipRun = skipThisRun();

export default defineConfig({
  testDir: 'tests/e2e',
  // A spec that takes a limiter slot (support.ts) may wait up to a minute for the shared bucket to reopen; the wait is the cost of the real limit (R8).
  timeout: 150_000,
  // POLY-170 H15: one client address holds at most 2 of the sign-in service's hash tickets, and every browser here shares one address.
  // Two workers send at most two password requests at once; a third would get the real AUTH_BUSY. CI's 4-core runner already runs two.
  workers: 2,
  projects: skipRun ? [{ name: 'skipped-no-chromium', testMatch: /chromium-skipped\.spec\.ts/ }] : [
    { name: 'chromium', testIgnore: /rate-limit\.spec|chromium-skipped\.spec/, use: { ...devices['Desktop Chrome'] } },
    // POLY-150 R8: the 429 spec runs after the main project, because it uses up the sign-in service's one shared address for a minute.
    { name: 'rate-limit', testMatch: /rate-limit\.spec/, dependencies: ['chromium'], use: { ...devices['Desktop Chrome'] } },
  ],
  // No x-forwarded-for here (POLY-150 R8): the address is set by the proxy in front of the service, and a spec that forges one proves it is ignored.
  // Signed in by default: serve.ts seeds one user and writes this file before the server answers (POLY-86 R10).
  use: { baseURL: `http://localhost:${port}`, storageState: 'tests/e2e/.auth/user.json', actionTimeout: 15_000 },
  webServer: skipRun ? undefined : {
    command: 'node tests/e2e/serve.ts',
    port,
    reuseExistingServer: false,
    timeout: 300_000,
    // Without this Playwright SIGKILLs the process group, serve.ts's cleanup never runs, and its Postgres container outlives the run.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
  },
});
