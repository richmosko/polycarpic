// Test support for packages/secrets. No key material is stored: every key is generated here, at test time.
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Binding } from '../src/index.ts';

export const CONN_A = '00000000-0000-4000-8000-00000000000a';
export const CONN_B = '00000000-0000-4000-8000-00000000000b';
export const ENT_A = '00000000-0000-4000-8000-0000000000e1';
export const ENT_B = '00000000-0000-4000-8000-0000000000e2';
export const bindingA: Binding = { connection_id: CONN_A, entity_id: ENT_A, provider: 'simplefin', purpose: 'credential' };
export const bindingB: Binding = { connection_id: CONN_B, entity_id: ENT_B, provider: 'simplefin', purpose: 'credential' };

export type Pair = { scalar: Uint8Array; publicKey: Uint8Array; line: (keyId: string) => string };

export const b64url = (u: Uint8Array): string => Buffer.from(u).toString('base64url');

// A fresh X25519 pair: 32-byte private scalar (the keyring's `key`) and 32-byte public key.
export async function genPair(): Promise<Pair> {
  const kp = (await crypto.subtle.generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
  const scalar = pkcs8.slice(pkcs8.length - 32);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  return { scalar, publicKey, line: (keyId) => `${keyId} ${b64url(scalar)}` };
}

export function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), 'poly-secrets-'));
}
export function rmDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

// Writes a keyring file and sets its mode explicitly (umask-proof). R7.19: good fixtures are 0600 or 0440, never the default 0644.
export function writeKeyring(dir: string, content: string | Buffer, mode = 0o600, name = 'keyring'): string {
  const path = join(dir, name);
  writeFileSync(path, content, { mode: 0o600 });
  chmodSync(path, mode);
  return path;
}
export function makeDir(dir: string, name: string, mode = 0o700): string {
  const path = join(dir, name);
  mkdirSync(path, { mode });
  return path;
}

export const allZero = (u: Uint8Array): boolean => u.every((b) => b === 0);
