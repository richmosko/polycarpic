// @virtual-path: apps/worker/src/jobs/import-poll.ts
// @expect: poly/reserved-literal
export const n = 'SELECT * FROM app.job_schedule($1)';
