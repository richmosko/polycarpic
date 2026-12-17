import { defineConfig } from 'vitest/config';

// POLY-238 page timing (not a CI file). Run from the worktree root, alone on the machine, holding the lead's container slot:
//   BENCH_OUT=temp/page-timing.json pnpm exec vitest run -c process/cairn/reviews/POLY-238/bench/vitest.config.ts --silent=false
export default defineConfig({
  oxc: { tsconfig: false } as never,
  test: {
    globalSetup: ['tests/db/global-setup.ts'],
    include: ['process/cairn/reviews/POLY-238/bench/page-timing.bench.ts'],
    testTimeout: 600_000,
    hookTimeout: 900_000,
    fileParallelism: false,
  },
});
