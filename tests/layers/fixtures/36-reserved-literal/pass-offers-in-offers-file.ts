// @virtual-path: packages/tenancy/src/offers.ts
export const a = 'SELECT app.issue_invitation($1, $2, $3)';
export const b = 'SELECT app.accept_offer($1)';
export const c = 'SELECT * FROM app.my_notices()';
