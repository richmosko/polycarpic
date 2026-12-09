// POLY-205 qa: ruling.md §4 and §9; security-conditions.md KP7, KP19. The worker's start-up publish, unit level: the keyring read and the definer call are
// stubs for the file and database boundaries (tests/db/credential-keys.test.ts runs the definer for real). Logging goes through the real createLogger into a buffer.
// SEAM PINNED BY QA (the ruling names the file, not the signature): `export async function publishKeys(log: Logger): Promise<void>` in ./publish-keys.ts.
// It calls loadPublicKeys() from @poly/secrets/open, then publishCredentialKeys(keys) from @poly/db/credential-keys with that array ([] unless the state is ok).
// Red today: ./publish-keys.ts does not exist.
import { Writable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '@poly/config/log';

const H = vi.hoisted(() => ({
  load: vi.fn(),
  publish: vi.fn(),
}));
vi.mock('../../../packages/secrets/src/open.ts', async (orig) => ({ ...((await orig()) as object), loadPublicKeys: H.load }));
vi.mock('../../../packages/db/src/credential-keys.ts', () => ({ publishCredentialKeys: H.publish }));

import * as secrets from '../../../packages/secrets/src/open.ts';
import { publishKeys } from './publish-keys.ts';

const lines: string[] = [];
const sink = new Writable({ write(chunk, _e, cb) { lines.push(String(chunk)); cb(); } });
const log = createLogger({ service: 'worker', stream: sink });
const events = () => lines.join('').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, any>);
const one = (name: string) => { const e = events().filter((x) => x.event === name); expect(e, name).toHaveLength(1); return e[0]!; };
const COUNTS = { published: 1, retired: 0, replaced: [] as string[], flagged: 0, restored: 0 };
const KEY = { key_id: 'k1', publicKey: new Uint8Array(32).fill(7) };
const named = (n: 'KeyringMissing' | 'KeyringInvalid' | 'KeyringUnreadable') => {
  const C = (secrets as any)[n] ?? class extends Error { override name = n; };
  return n === 'KeyringInvalid' ? new C('line 1') : new C();
};
let exit: ReturnType<typeof vi.spyOn>;
beforeEach(() => { lines.length = 0; H.load.mockReset(); H.publish.mockReset(); H.publish.mockResolvedValue(COUNTS); exit = vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('process.exit called'); }) as never); });

describe('each keyring state logs its line and publishes the right set', () => {
  it('ok: info credential_keyring {state ok, key_ids}, the keys published, then info credential_keys.published with the five counts [red if: the module is missing]', async () => {
    H.load.mockResolvedValue([KEY]);
    await publishKeys(log);
    expect(H.publish).toHaveBeenCalledTimes(1);
    expect(H.publish.mock.calls[0]![0]).toEqual([KEY]);
    const k = one('credential_keyring');
    expect(k).toMatchObject({ level: 'info', state: 'ok', key_ids: ['k1'] });
    const p = one('credential_keys.published');
    expect(p).toMatchObject({ level: 'info', published: 1, retired: 0, replaced: [], flagged: 0, restored: 0 });
  });
  it.each([
    ['KeyringMissing', 'unset', 'info'],
    ['KeyringUnreadable', 'unreadable', 'error'],
    ['KeyringInvalid', 'invalid', 'error'],
  ] as const)('%s: state %s at %s, and the EMPTY set is published (never skipped) [red if: a bad keyring leaves the old rows live]', async (err, state, level) => {
    H.load.mockRejectedValue(named(err));
    await publishKeys(log);
    expect(H.publish).toHaveBeenCalledTimes(1);
    expect(H.publish.mock.calls[0]![0]).toEqual([]);
    expect(one('credential_keyring')).toMatchObject({ level, state });
    expect(events().some((e) => e.event === 'credential_keys.published')).toBe(true);
  });
  it('a throw that is none of the three named errors counts as invalid [red if: it escapes]', async () => {
    H.load.mockRejectedValue(new TypeError('surprise'));
    await expect(publishKeys(log)).resolves.toBeUndefined();
    expect(one('credential_keyring')).toMatchObject({ level: 'error', state: 'invalid' });
    expect(H.publish.mock.calls[0]![0]).toEqual([]);
  });
  it('the published line is warn when replaced is non-empty, and when flagged is above zero; info when both are clear', async () => {
    H.load.mockResolvedValue([KEY]);
    H.publish.mockResolvedValue({ ...COUNTS, replaced: ['k1'] });
    await publishKeys(log);
    expect(one('credential_keys.published')).toMatchObject({ level: 'warn', replaced: ['k1'] });
    lines.length = 0;
    H.publish.mockResolvedValue({ ...COUNTS, flagged: 2 });
    await publishKeys(log);
    expect(one('credential_keys.published')).toMatchObject({ level: 'warn', flagged: 2 });
    lines.length = 0;
    H.publish.mockResolvedValue({ ...COUNTS, retired: 1, restored: 1 });
    await publishKeys(log);
    expect(one('credential_keys.published').level).toBe('info');
  });
});

describe('a publish failure is logged and the worker carries on', () => {
  it('a throw (the definer refusing) gives one error credential_keys.publish_failed with err reduced to {type, code}, no published line, no exit [red if: it throws or exits]', async () => {
    H.load.mockResolvedValue([KEY]);
    H.publish.mockRejectedValue(Object.assign(new Error('credential key publish refused'), { code: '22023' }));
    await expect(publishKeys(log)).resolves.toBeUndefined();
    const f = one('credential_keys.publish_failed');
    expect(f.level).toBe('error');
    expect(f.err).toMatchObject({ code: '22023' });
    expect(f.err.message).toBeUndefined();
    expect(events().some((e) => e.event === 'credential_keys.published')).toBe(false);
    expect(exit).not.toHaveBeenCalled();
  });
  it('the keyring failing does not stop the publish, and neither exits [positive for the above: nothing throws on the happy path]', async () => {
    H.load.mockRejectedValue(named('KeyringUnreadable'));
    await expect(publishKeys(log)).resolves.toBeUndefined();
    expect(exit).not.toHaveBeenCalled();
  });
});

describe('KP7/KP19: no private or public key bytes in any log output', () => {
  const scalar = Buffer.alloc(32, 0x5a).toString('base64url');
  const scalarHex = Buffer.alloc(32, 0x5a).toString('hex');
  const pub = Buffer.from(KEY.publicKey).toString('base64url');
  const pubHex = Buffer.from(KEY.publicKey).toString('hex');
  const out = () => lines.join('');
  it('positive control: a scalar planted in a log line by hand is found by this capture', () => {
    sink.write(`${JSON.stringify({ event: 'planted', n: scalar })}\n`);
    expect(out()).toContain(scalar);
  });
  it('an error whose message and cause carry a planted scalar, from the keyring read or from the publish: the scalar is in no output, in base64url or hex', async () => {
    const leak = Object.assign(new Error(`bad key ${scalar} ${scalarHex}`), { code: 'EBAD', cause: new Error(scalar) });
    H.load.mockRejectedValue(leak);
    await publishKeys(log);
    H.load.mockResolvedValue([KEY]);
    H.publish.mockRejectedValue(leak);
    await publishKeys(log);
    expect(events().length).toBeGreaterThan(0);
    for (const s of [scalar, scalarHex]) expect(out()).not.toContain(s);
  });
  it('the public keys are not logged either, in base64url or hex, on the ok path and on a publish failure', async () => {
    H.load.mockResolvedValue([KEY]);
    await publishKeys(log);
    H.publish.mockRejectedValue(new Error(`refused ${pub}`));
    await publishKeys(log);
    for (const s of [pub, pubHex]) expect(out()).not.toContain(s);
    expect(one('credential_keyring').key_ids).toEqual(['k1']);
  });
});
