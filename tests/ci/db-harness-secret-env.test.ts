// POLY-224: the db harness drops secret-looking variables a sandbox or an agent session injects, keeps its own, and the app's check is untouched.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dropSecretLooking } from '../db/helpers/secret-env';
import { loadConfig } from '../../packages/config/src/index';

describe('dropSecretLooking', () => {
  it('removes sandbox-style secret names and keeps the harness-owned and ordinary ones', () => {
    const env: NodeJS.ProcessEnv = {
      CLOUDSDK_PROXY_PASSWORD: 'x', GIT_CONFIG_KEY_0: 'k', GIT_CONFIG_KEY_1: 'k', CLAUDE_CODE_MESSAGING_TOKEN: 't',
      CREDENTIAL_PUBLIC_KEY_FILE: '/tmp/key', PATH: '/usr/bin', APP_ENV: 'staging', GIT_CONFIG_COUNT: '2',
    };
    expect(dropSecretLooking(env).sort()).toEqual(['CLAUDE_CODE_MESSAGING_TOKEN', 'CLOUDSDK_PROXY_PASSWORD', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_KEY_1']);
    expect(env).toEqual({ CREDENTIAL_PUBLIC_KEY_FILE: '/tmp/key', PATH: '/usr/bin', APP_ENV: 'staging', GIT_CONFIG_COUNT: '2' });
  });
  it('the app check still rejects the same names (check.ts is unchanged): they are why the harness drops them', () => {
    const base = { APP_ENV: 'staging' };
    const bad = { ...base, CLOUDSDK_PROXY_PASSWORD: 'x' };
    expect(() => loadConfig('web', bad)).toThrow(/CLOUDSDK_PROXY_PASSWORD \(secret_in_env\)/);
  });
  it('connections.ts calls it before the harness sets its own variables', () => {
    const src = readFileSync('tests/db/helpers/connections.ts', 'utf8');
    expect(src.indexOf('dropSecretLooking(process.env)')).toBeGreaterThan(-1);
    expect(src.indexOf('dropSecretLooking(process.env)')).toBeLessThan(src.indexOf("Object.assign(process.env, dbEnv("));
  });
});
