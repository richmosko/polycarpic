// The public key web seals job grants to (POLY-64 RC10). The value comes from @poly/config (the CREDENTIAL_PUBLIC_KEY_FILE row, web only);
// this module reads no file. It is parsed once into a frozen Recipient or a reason, never throws, and never logs the key or the raw line.
import { loadConfig } from '@poly/config';
// The shape of @poly/secrets' Recipient, written here so web's start-up file reaches no package of the db battery's closure.
type Recipient = { key_id: string; publicKey: Uint8Array };

export type RecipientState = { state: 'ok'; recipient: Readonly<Recipient> } | { state: 'unset' } | { state: 'invalid' };

const FORM = /^([a-z0-9][a-z0-9-]{0,31}) ([A-Za-z0-9_-]{43})$/;

/** RC10b: one line, a 43-character canonical base64url key of exactly 32 bytes, not all zero. */
export function parseRecipient(raw: string | undefined): RecipientState {
  // `none` is the ops tool's off switch (ruling §2): the exact value, nothing near it.
  if (raw === undefined || raw === '' || raw === 'none') return { state: 'unset' };
  if (typeof raw !== 'string') return { state: 'invalid' };
  const m = FORM.exec(raw);
  if (!m) return { state: 'invalid' };
  const bytes = Buffer.from(m[2]!, 'base64url');
  if (bytes.length !== 32 || bytes.toString('base64url') !== m[2] || bytes.every((b) => b === 0)) return { state: 'invalid' };
  const recipient = Object.freeze({ key_id: m[1]!, publicKey: new Uint8Array(bytes) });
  return { state: 'ok', recipient };
}

/** The start-up line (POLY-204): a dotted event and the key's state, with its id when ok; never bytes. */
export const recipientLogFields = (s: RecipientState): { event: 'credential_public_key.state'; fields: { state: RecipientState['state']; key_id?: string } } =>
  s.state === 'ok'
    ? { event: 'credential_public_key.state', fields: { state: 'ok', key_id: s.recipient.key_id } }
    : { event: 'credential_public_key.state', fields: { state: s.state } };

let cached: RecipientState | undefined;

/** The one function the link route calls. Parsed once, on first use, from the running process's configuration. */
export function recipientState(): RecipientState {
  if (!cached) {
    try {
      cached = parseRecipient(loadConfig('web', process.env).secrets.CREDENTIAL_PUBLIC_KEY_FILE?.reveal());
    } catch {
      cached = { state: 'invalid' }; // any throw while reading the configuration is invalid, never ok
    }
  }
  return cached;
}
