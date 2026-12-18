// POLY-64c, RC10b: apps/web/src/lib/server/recipient.ts parses the one line of CREDENTIAL_PUBLIC_KEY_FILE into a frozen Recipient or a reason.
// Pinned here by qa (RC10 names the file and the two reasons, not the function): `parseRecipient(line: string | undefined)` returns
//   { state: 'ok', recipient: { key_id, publicKey } } | { state: 'unset' } | { state: 'invalid' }   and never throws.
// The line is `<key_id> <public key>`; the key is 43 characters of unpadded base64url, canonical, decoding to 32 bytes, not all zero.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseRecipient } from './recipient.ts';

const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64url');
const KEY = randomBytes(32);
const GOOD = `k1 ${b64(KEY)}`;

describe('parseRecipient (RC10b)', () => {
  it('positive: a good line gives ok, the key_id and the 32 key bytes, frozen  [red if: the function is missing or the shape differs]', () => {
    const r = parseRecipient(GOOD) as any;
    expect(r.state).toBe('ok');
    expect(r.recipient.key_id).toBe('k1');
    expect(r.recipient.publicKey).toBeInstanceOf(Uint8Array);
    expect(Buffer.from(r.recipient.publicKey).equals(KEY)).toBe(true);
    expect(Object.isFrozen(r.recipient), 'the Recipient is frozen').toBe(true);
  });
  it('a 32-character key_id and a key_id with digits and hyphens are fine (aad.ts grammar boundary)', () => {
    expect((parseRecipient(`a${'b'.repeat(31)} ${b64(KEY)}`) as any).state).toBe('ok');
    expect((parseRecipient(`0a-1 ${b64(KEY)}`) as any).state).toBe('ok');
  });
  it('unset: undefined and the empty string  [red if: either is treated as invalid or ok]', () => {
    expect(parseRecipient(undefined)).toEqual({ state: 'unset' });
    expect(parseRecipient('')).toEqual({ state: 'unset' });
  });
  const INVALID: [string, string][] = [
    ['an upper-case key_id', `K1 ${b64(KEY)}`],
    ['a key_id of 33 characters', `a${'b'.repeat(32)} ${b64(KEY)}`],
    ['a key_id starting with a hyphen', `-k ${b64(KEY)}`],
    ['no key_id', b64(KEY)],
    ['a key of 42 characters', `k1 ${b64(KEY).slice(0, 42)}`],
    ['a key of 44 characters', `k1 ${b64(KEY)}A`],
    ['a padded key', `k1 ${b64(KEY)}=`],
    ['a standard-alphabet key (+ and /)', `k1 ${'+/'.repeat(21)}A`],
    ['two spaces', `k1  ${b64(KEY)}`],
    ['a tab', `k1\t${b64(KEY)}`],
    ['leading whitespace', ` ${GOOD}`],
    ['trailing whitespace', `${GOOD} `],
    ['a second field', `${GOOD} extra`],
    ['non-canonical trailing bits (43 characters whose last digit carries bits that decode away)', `k1 ${'A'.repeat(42)}B`],
    ['32 zero bytes', `k1 ${'A'.repeat(43)}`],
  ];
  it.each(INVALID)('invalid: %s  [red if: the check is missing]', (_name, line) => {
    expect(parseRecipient(line)).toEqual({ state: 'invalid' });
  });
  it('never throws, on any of the above or on a non-string  [red if: a parse error escapes]', () => {
    for (const [, line] of INVALID) expect(() => parseRecipient(line)).not.toThrow();
    expect(() => parseRecipient(42 as never)).not.toThrow();
    expect(() => parseRecipient(null as never)).not.toThrow();
  });
  // POLY-205 §2, KP8: `none` is the off placeholder provision writes (as `none\n`; the loader strips one newline). Red today: `none` is invalid.
  it('none is unset, and a good line beside it is still ok [red if: none is invalid]', () => {
    expect(parseRecipient('none')).toEqual({ state: 'unset' });
    expect(parseRecipient(GOOD)).toMatchObject({ state: 'ok' });
  });
  it.each(['None', 'NONE', 'none ', ' none', 'none\n', 'none none', 'nones', 'k1 none'])('%j is invalid, not unset [red if: the none match is loose]', (raw) => {
    expect(parseRecipient(raw)).toEqual({ state: 'invalid' });
  });
  it('the result never carries the raw line (it is not echoed into a reason)', () => {
    expect(JSON.stringify(parseRecipient(`k1 ${'A'.repeat(43)}`))).not.toContain('AAAA');
    expect(JSON.stringify(parseRecipient(`K1 ${b64(KEY)}`))).not.toContain(b64(KEY));
  });
});

// POLY-204 scope 6, ruling §3 "Other" (a7ce38417) and inventory §6: web's start-up key-state line was passed to the logger as its event name,
// so the logger wrote `log.invalid_event` with dropped 1. recipientLogLine becomes recipientLogFields(s) → { event: 'credential_public_key.state',
// fields: { state, key_id? } }, and main.ts logs it with log.info(event, fields). Red today: recipientLogFields does not exist.
import { readFileSync } from 'node:fs';
import { Writable } from 'node:stream';
import { createLogger } from '@poly/config/log';
import * as recipientModule from './recipient.ts';

const captured = (): { lines: Record<string, unknown>[]; stream: Writable } => {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({ write(chunk, _enc, cb) { for (const l of String(chunk).split('\n')) if (l.trim()) lines.push(JSON.parse(l)); cb(); } });
  return { lines, stream };
};
const fieldsOf = (s: unknown) => (recipientModule as any).recipientLogFields(s) as { event: string; fields: Record<string, unknown> };

describe('the start-up key-state line (POLY-204 scope 6)', () => {
  it('ok: event credential_public_key.state, fields exactly { state: ok, key_id: k1 }  [red if: the sentence is still the event, or a field is renamed]', () => {
    expect(fieldsOf(parseRecipient(GOOD))).toEqual({ event: 'credential_public_key.state', fields: { state: 'ok', key_id: 'k1' } });
  });
  it('unset and invalid carry the state and no key_id  [red if: a key_id is invented, or the state is lost]', () => {
    expect(fieldsOf(parseRecipient(undefined))).toEqual({ event: 'credential_public_key.state', fields: { state: 'unset' } });
    expect(fieldsOf(parseRecipient('k1 not-a-key'))).toEqual({ event: 'credential_public_key.state', fields: { state: 'invalid' } });
  });
  it('through the real logger the line is written with that event, state and key_id, no dropped key and no key bytes  [red if: the logger still drops it as log.invalid_event]', async () => {
    const { lines, stream } = captured();
    const log = createLogger({ service: 'web', stream } as any);
    const { event, fields } = fieldsOf(parseRecipient(GOOD));
    log.info(event, fields);
    await new Promise((r) => setImmediate(r));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ event: 'credential_public_key.state', state: 'ok', key_id: 'k1' });
    expect(lines[0]).not.toHaveProperty('dropped');
    const text = JSON.stringify(lines);
    expect(text).not.toContain(b64(KEY));
    expect(text).not.toContain('log.invalid_event');
  });
  it('main.ts logs recipientLogFields through log.info(event, fields), and recipientLogLine is gone  [red if: main.ts still passes the sentence]', () => {
    const main = readFileSync(new URL('../../main.ts', import.meta.url), 'utf8');
    expect(main).not.toContain('recipientLogLine');
    expect(main).toContain('recipientLogFields(recipientState())');
    expect('recipientLogLine' in recipientModule).toBe(false);
  });
});
