import { defineConfig } from 'vitest/config';

// POLY-238 diagnosis: page and search time on an unanalyzed Persona 1 book (not a CI file). Run from the worktree root, alone on the machine, holding the lead's container slot:
//   DIAG_MONTHS=12 DIAG_OUT=temp/diag-12 pnpm exec vitest run -c process/cairn/reviews/POLY-238/diag/vitest.config.ts --silent=false
export default defineConfig({
  oxc: { tsconfig: false } as never,
  test: {
    globalSetup: ['tests/db/global-setup.ts'],
    include: ['process/cairn/reviews/POLY-238/diag/unanalyzed.diag.ts'],
    testTimeout: 600_000,
    hookTimeout: 900_000,
    fileParallelism: false,
  },
});
