// POLY-194f: the route harness shared by the connection route tests (link persona, GET list, DELETE unlink). Same seam as import-link-post.test.ts:
// web reads CREDENTIAL_PUBLIC_KEY_FILE and its whole configuration through loadConfig('web') when its modules load, so each state loads a fresh web-api.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, vi } from 'vitest';
import { cloneMigrated, dbEnv } from './api';
import { publishKey } from './credential-keys';
import { must } from './sql';
import { dropSecretLooking } from './secret-env';

export type WebApi = typeof import('./web-api');
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64url');
const WEB_ENV = ['PLAID_ENV', 'CREDENTIAL_PUBLIC_KEY_FILE', 'APP_ENV', 'TLS_MODE', 'PUBLIC_ORIGIN', 'DATABASE_HOST', 'DATABASE_PORT', 'DATABASE_NAME', 'DATABASE_USER', 'DATABASE_SSLMODE', 'DATABASE_PASSWORD_FILE'];

export type Who = { id: string; handle: string };
export type World = { e: string; owner: Who; manager: Who; manager2: Who; viewer: Who; outsider: Who };

export function harness() {
  let db = '';
  let cur: WebApi | undefined;
  let pair: { scalar: Uint8Array; publicKey: Uint8Array };
  const tmp = mkdtempSync(join(tmpdir(), 'poly194-conn-'));
  let n = 0;
  return {
    get db() { return db; },
    /** A fresh migrated database and an X25519 pair generated here (no key material in the repo). */
    async init(): Promise<void> {
      db = cloneMigrated();
      const kp = (await crypto.subtle.generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
      const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
      pair = { scalar: pkcs8.slice(pkcs8.length - 32), publicKey: new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)) };
      await publishKey(db, 'k1', pair.publicKey); // POLY-205: the worker's publish, so the page reads linkOn true and link accepts the file's key
    },
    /** A fresh web-api in `appEnv` with a valid recipient key. */
    async web(appEnv: 'development' | 'staging' | 'production' = 'development', o: { line?: string | null } = {}): Promise<WebApi> {
      if (cur) await cur.disconnect();
      // POLY-205: `o.line` is the key file's content (null: the variable is unset); the default is the pair's key, which init() published as k1.
      if (o.line === null) delete process.env.CREDENTIAL_PUBLIC_KEY_FILE;
      else {
        const p = join(tmp, `key${n++}`);
        writeFileSync(p, o.line ?? `k1 ${b64(pair.publicKey)}\n`);
        process.env.CREDENTIAL_PUBLIC_KEY_FILE = p;
      }
      dropSecretLooking(process.env); // the agent's session token and a shell sandbox's proxy variables must not trip the config's secret_in_env check
      const live = appEnv === 'development' ? { PUBLIC_ORIGIN: 'http://localhost:5173' } : { PUBLIC_ORIGIN: 'https://app.qa.test', PLAID_ENV: appEnv === 'production' ? 'production' : 'sandbox' };
      delete process.env.PLAID_ENV;
      Object.assign(process.env, dbEnv('poly_app', db), { APP_ENV: appEnv, TLS_MODE: 'private-ca' }, live);
      vi.resetModules();
      const { loadConfig } = await import('../../../packages/config/src/index.ts');
      expect(() => loadConfig('web', process.env), `the harness environment is a valid web configuration in ${appEnv}`).not.toThrow();
      cur = await import('./web-api');
      cur.connect(db);
      return cur;
    },
    /** The pair's public line under `keyId` (the key file's content). */
    line(keyId = 'k1'): string { return `${keyId} ${b64(pair.publicKey)}\n`; },
    /** Republish the pair's key as k1 (puts the worker's set back after a test changed it). */
    async republish(): Promise<void> { await publishKey(db, 'k1', pair.publicKey); },
    /** A keyring file holding the private scalar of the recipient key, for opening a stored grant. */
    ring(): string {
      const p = join(tmp, `ring${n++}`);
      writeFileSync(p, `k1 ${b64(pair.scalar)}\n`, { mode: 0o600 });
      return p;
    },
    async close(): Promise<void> {
      await cur?.disconnect();
      for (const k of WEB_ENV) delete process.env[k];
    },
    /** A trust with an owner, two managers and a viewer seated, and an outsider; each on a session with a fresh step-up. */
    async world(w: WebApi): Promise<World> {
      const owner = w.signedIn(db); const manager = w.signedIn(db); const manager2 = w.signedIn(db); const viewer = w.signedIn(db); const outsider = w.signedIn(db);
      // POLY-209: bare keeps this fixture's chart as before 0060
      const made = await w.api('POST', '/api/v1/entities', { handle: owner.handle, body: { name: `Trust ${owner.id.slice(0, 6)}`, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
      expect(made.status, made.text).toBe(201);
      const e: string = made.body.id;
      must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${manager.id}', 'manager'), ('${e}', '${manager2.id}', 'manager'), ('${e}', '${viewer.id}', 'viewer')`, db);
      return { e, owner, manager, manager2, viewer, outsider };
    },
  };
}
export const base = (e: string) => `/api/v1/entities/${e}/connections`;
