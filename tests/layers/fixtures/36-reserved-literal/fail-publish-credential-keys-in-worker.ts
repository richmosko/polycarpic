// POLY-205: the publish definer's literal is reserved to packages/db/src/credential-keys.ts; the worker reaches it through that module only.
// @virtual-path: apps/worker/src/publish-keys.ts
// @expect: poly/reserved-literal
export const n = 'publish_credential_keys';
