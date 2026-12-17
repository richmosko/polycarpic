import { defineConfig } from 'vitest/config';

// POLY-244 measurements (not a CI file). Alone on the machine, holding the lead's container slot:
//   DIAG_BOOK=lines [DIAG_FAR=1] or DIAG_BOOK=persona DIAG_MONTHS=12 DIAG_OUT=temp/diag-244-p12 pnpm exec vitest run -c process/cairn/reviews/POLY-244/diag/vitest.config.ts --silent=false
export default defineConfig({
  oxc: { tsconfig: false } as never,
  test: {
    globalSetup: ['tests/db/global-setup.ts'],
    include: ['process/cairn/reviews/POLY-244/diag/measure.diag.ts'],
    testTimeout: 600_000,
    hookTimeout: 900_000,
    fileParallelism: false,
  },
});
