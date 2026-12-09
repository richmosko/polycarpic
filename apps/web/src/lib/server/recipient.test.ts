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
