import { BindingInvalid } from './errors.ts';
import type { Binding } from './types.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PROVIDER = /^[a-z][a-z0-9-]{0,31}$/;
const KEY_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

export function isKeyId(value: unknown): value is string {
  return typeof value === 'string' && KEY_ID.test(value);
}

export function validateBinding(binding: Binding): void {
  if (binding?.purpose !== 'credential' && binding?.purpose !== 'job_grant') throw new BindingInvalid('purpose');
  if (typeof binding?.connection_id !== 'string' || !UUID.test(binding.connection_id)) {
    throw new BindingInvalid('connection_id');
  }
  if (typeof binding.entity_id !== 'string' || !UUID.test(binding.entity_id)) {
    throw new BindingInvalid('entity_id');
  }
  if (typeof binding.provider !== 'string' || !PROVIDER.test(binding.provider)) {
    throw new BindingInvalid('provider');
  }
}

// S3, K5: 0x02, then for each of purpose, connection_id, entity_id, provider, key_id,
// alg_version: u16 big-endian byte length || UTF-8 bytes. The one encoder for
// seal and every open path.
export function encodeAad(binding: Binding, keyId: string, algVersion: number): Uint8Array {
  validateBinding(binding);
  if (!isKeyId(keyId)) throw new BindingInvalid('key_id');
  if (algVersion !== 1) throw new BindingInvalid('alg_version');
  const enc = new TextEncoder();
  const fields = [
    binding.purpose,
    binding.connection_id,
    binding.entity_id,
    binding.provider,
    keyId,
    String(algVersion),
  ].map((f) => enc.encode(f));
  const out = new Uint8Array(1 + fields.reduce((n, f) => n + 2 + f.length, 0));
  out[0] = 0x02;
  let at = 1;
  for (const f of fields) {
    out[at] = f.length >>> 8;
    out[at + 1] = f.length & 0xff;
    out.set(f, at + 2);
    at += 2 + f.length;
  }
  return out;
}
