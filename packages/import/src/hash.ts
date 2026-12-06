// The de-dup hash (K25; ARCH §2.3): SHA-256 over a length-prefixed encoding, never a delimiter join. Every input is a raw_transaction
// column a viewer may read; nothing comes from the payload. Computed here, never by an adapter.
import { createHash } from 'node:crypto';

export type DedupInput =
  | { providerAccountId: string; providerTxnId: string }
  | { providerAccountId: string; providerTxnId: null; postedDate: string; amount: string; payee: string; ordinal: number };

const AMOUNT = /^([+-]?)(\d+)(?:\.(\d*))?$/;

/** No `+`, no leading zeros, no trailing fractional zeros, no trailing `.`, and -0 is 0. */
export function canonicalAmount(amount: string): string {
  const m = AMOUNT.exec(amount.trim());
  if (!m) throw new TypeError('dedupHash: amount is not a decimal string');
  const int = m[2]!.replace(/^0+(?=\d)/, '');
  const frac = (m[3] ?? '').replace(/0+$/, '');
  const body = frac === '' ? int : `${int}.${frac}`;
  return m[1] === '-' && body !== '0' ? `-${body}` : body;
}

/** NFC, lower case, runs of whitespace collapsed to one space, trimmed. */
export function normalizePayee(payee: string): string {
  return payee.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

export function dedupHash(input: DedupInput): Uint8Array {
  const fields: string[] = ['v1', input.providerAccountId];
  if (input.providerTxnId !== null) fields.push(input.providerTxnId);
  else fields.push(input.postedDate, canonicalAmount(input.amount), normalizePayee(input.payee), String(input.ordinal));
  const enc = new TextEncoder();
  const h = createHash('sha256');
  for (const f of fields) {
    const b = enc.encode(f);
    if (b.length > 0xffff) throw new TypeError('dedupHash: field too long');
    h.update(Uint8Array.of(b.length >>> 8, b.length & 0xff));
    h.update(b);
  }
  return new Uint8Array(h.digest());
}
