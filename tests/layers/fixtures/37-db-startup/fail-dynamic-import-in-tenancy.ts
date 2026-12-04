// @virtual-path: packages/tenancy/src/f.ts
// @expect: poly/no-banned-specifier
export const load = () => import('@poly/db/startup');
