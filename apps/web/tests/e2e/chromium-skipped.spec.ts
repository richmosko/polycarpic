// POLY-224 E2: the only spec that runs when the Chromium probe is refused in a sandboxed shell with CI unset (playwright.config.ts, chromium-gate.ts). It reports one
// skipped test that names the cause, so a skipped run is visible and not "no tests found". In every other state the config does not match this file.
import { test } from '@playwright/test';

test('the e2e suite is skipped: headless Chromium is refused at start in a sandboxed shell (Mach rendezvous); it runs in CI', () => {
  test.skip(true, 'Mach rendezvous refused by the shell sandbox (POLY-224 E2)');
});
