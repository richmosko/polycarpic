import { defineConfig } from 'vitest/config';

// POLY-244 (lead's Dashboard addition): forms of recentHandEntries on POLY-206's 100,000-line book with no statistics. Not a CI file.
// Alone on the machine, holding the lead's container slot:
//   DIAG_NEAR=0 DIAG_OUT=temp/hand-far pnpm exec vitest run -c process/cairn/reviews/POLY-244/diag/hand/vitest.config.ts --silent=false
export default defineConfig({
  oxc: { tsconfig: false } as never,
  test: {
    globalSetup: ['tests/db/global-setup.ts'],
    include: ['process/cairn/reviews/POLY-244/diag/hand/hand.diag.ts'],
    testTimeout: 3_600_000,
    hookTimeout: 3_600_000,
    fileParallelism: false,
  },
});
