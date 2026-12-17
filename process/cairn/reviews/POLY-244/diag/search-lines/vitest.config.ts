import { defineConfig } from 'vitest/config';

// POLY-244: header search on POLY-206's 100,000-line book with no statistics (not a CI file). Alone on the machine, holding the lead's slot:
//   DIAG_OUT=temp/search-lines pnpm exec vitest run -c process/cairn/reviews/POLY-244/diag/search-lines/vitest.config.ts --silent=false
export default defineConfig({
  oxc: { tsconfig: false } as never,
  test: {
    globalSetup: ['tests/db/global-setup.ts'],
    include: ['process/cairn/reviews/POLY-244/diag/search-lines/search-lines.diag.ts'],
    testTimeout: 3_600_000,
    hookTimeout: 3_600_000,
    fileParallelism: false,
  },
});
