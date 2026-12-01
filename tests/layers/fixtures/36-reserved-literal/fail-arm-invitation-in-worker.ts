// @virtual-path: apps/worker/src/jobs/mail.ts
// @expect: poly/reserved-literal
export const s = 'SELECT app.arm_invitation($1, $2)';
