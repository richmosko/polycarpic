import { defineConfig } from 'vitest/config';

// POLY-244 item 2: header search on an unanalyzed Persona 1 book (not a CI file). Run from the worktree root, alone on the machine, holding the lead's container slot:
//   DIAG_MONTHS=24 DIAG_OUT=temp/search-24 pnpm exec vitest run -c process/cairn/reviews/POLY-244/diag/search/vitest.config.ts --silent=false
export default defineConfig({
  oxc: { tsconfig: false } as never,
  test: {
    globalSetup: ['tests/db/global-setup.ts'],
    include: ['process/cairn/reviews/POLY-244/diag/search/search.diag.ts'],
    testTimeout: 900_000,
    hookTimeout: 900_000,
    fileParallelism: false,
  },
});
