// POLY-224: the app's config check (packages/config/src/check.ts) rejects any secret-looking variable in staging and production. A shell sandbox
// injects some of its own (CLOUDSDK_PROXY_PASSWORD, GIT_CONFIG_KEY_n), and the agent's session adds others. The harness removes them before it sets its own
// variables, so the check itself never changes. `_FILE` names and the registry's allow-list are what the check lets through, so they stay.
import { SECRET_NAME_ALLOW, SECRET_NAME_RE } from '../../../packages/config/src/registry.ts';

/** Delete every variable the config check would call a secret in the environment; return the names removed. */
export function dropSecretLooking(env: NodeJS.ProcessEnv): string[] {
  const removed: string[] = [];
  for (const k of Object.keys(env)) {
    if (env[k] !== undefined && !k.endsWith('_FILE') && SECRET_NAME_RE.test(k) && !SECRET_NAME_ALLOW.includes(k)) {
      delete env[k];
      removed.push(k);
    }
  }
  return removed;
}
