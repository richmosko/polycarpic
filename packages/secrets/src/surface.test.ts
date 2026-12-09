import { describe, expect, it } from 'vitest';
import * as index from './index.ts';
import * as open from './open.ts';

// S10.1 and R7.18: exact equality on the sorted keys of both entries (a stray export, e.g. `open` on the index, fails).
describe('export surface (R2)', () => {
  it('the index exports exactly BindingInvalid, PlaintextInvalid, PublicKeyInvalid, seal', () =>
    expect(Object.keys(index).sort()).toEqual(['BindingInvalid', 'PlaintextInvalid', 'PublicKeyInvalid', 'seal']));
  it('./open exports exactly KEYRING_PATH, KeyringInvalid, KeyringMissing, KeyringUnreadable, OpenFailed, SealedInvalid, UnknownKeyId, createOpener, loadPublicKeys, open (POLY-205 §3)', () =>
    expect(Object.keys(open).sort()).toEqual(['KEYRING_PATH', 'KeyringInvalid', 'KeyringMissing', 'KeyringUnreadable', 'OpenFailed', 'SealedInvalid', 'UnknownKeyId', 'createOpener', 'loadPublicKeys', 'open']));
  it('loadPublicKeys is a function and the index does not export it or KeyringUnreadable', () => {
    expect(typeof (open as Record<string, unknown>).loadPublicKeys).toBe('function');
    for (const k of ['loadPublicKeys', 'KeyringUnreadable']) expect(k in index, k).toBe(false);
  });
  it('the index does not export open, createOpener, Opener, KEYRING_PATH or the stub name', () => {
    for (const k of ['open', 'createOpener', 'Opener', 'name', 'KEYRING_PATH']) expect(k in index, k).toBe(false);
  });
  it('./open does not re-export BindingInvalid (the worker takes it from the index)', () => expect('BindingInvalid' in open).toBe(false));
  it('KEYRING_PATH is the Compose mount target', () => expect(open.KEYRING_PATH).toBe('/run/secrets/credential_keyring'));
  it('seal, createOpener and open are functions', () => {
    expect(typeof index.seal).toBe('function');
    expect(typeof open.createOpener).toBe('function');
    expect(typeof open.open).toBe('function');
  });
});
