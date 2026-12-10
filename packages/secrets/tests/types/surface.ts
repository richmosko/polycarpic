// Compiled (never run) by tests/types/surface.test.ts with zero diagnostics expected. An expect-error directive that suppresses nothing is itself a diagnostic.
// It imports only the index, by relative path: the file the package's "." export maps to.
import { seal } from '../../src/index.ts';
import type { Binding, Opener, Recipient, Sealed } from '../../src/index.ts';

declare const binding: Binding;
export const withPurpose: Binding = { connection_id: 'c', entity_id: 'e', provider: 'p', purpose: 'job_grant' };
// @ts-expect-error K5: purpose is required
export const noPurpose: Binding = { connection_id: 'c', entity_id: 'e', provider: 'p' };
// @ts-expect-error K5: purpose is 'credential' | 'job_grant'
export const badPurpose: Binding = { connection_id: 'c', entity_id: 'e', provider: 'p', purpose: 'grant' };
declare const recipient: Recipient;
declare const sealed: Sealed;
declare const o: Opener;

// positive: the signatures of R2
export const sealResult: Promise<Sealed> = seal('plain', binding, recipient);
export const sealBytes: Promise<Sealed> = seal(new Uint8Array(1), binding, recipient);
export const alg: 1 = sealed.alg_version;
export const viaUse: Promise<number> = o.use(sealed, (plain: Uint8Array) => plain.length);
export const viaUseAsync: Promise<string> = o.use(sealed, async () => 'x');

// negative: Opener is a type on the index
// @ts-expect-error Opener is imported as a type only, so it cannot be used as a value
export const asValue = Opener;
// @ts-expect-error the index exports no `open`
import { open as indexOpen } from '../../src/index.ts';
// @ts-expect-error the index exports no `createOpener`
import { createOpener as indexCreateOpener } from '../../src/index.ts';
export const keep = [indexOpen, indexCreateOpener];

// negative: use takes exactly two arguments (S13.3), and the opener has no other member
// @ts-expect-error use takes (sealed, fn) and no binding argument
export const three = o.use(sealed, () => 1, binding);
// @ts-expect-error use needs a callback: no plaintext is returned as a value
export const noFn = o.use(sealed);
// @ts-expect-error the opener has no keyring member
export const k = o.keyring;
// @ts-expect-error the opener has no binding member
export const b = o.binding;
// @ts-expect-error alg_version is the literal 1
export const badAlg: Sealed = { ...sealed, alg_version: 2 };

// POLY-205 §3: ./open gains KeyringUnreadable and loadPublicKeys; the index gains neither.
import { KeyringUnreadable, loadPublicKeys } from '../../src/open.ts';
// @ts-expect-error the index exports no `loadPublicKeys`
import { loadPublicKeys as indexLoadPublicKeys } from '../../src/index.ts';
// @ts-expect-error the index exports no `KeyringUnreadable`
import { KeyringUnreadable as indexKeyringUnreadable } from '../../src/index.ts';
export const keepOpen = [indexLoadPublicKeys, indexKeyringUnreadable];
export const unreadable: Error = new KeyringUnreadable();
// the result is public keys only: {key_id, publicKey}, nothing else
export const publicOnly: Promise<ReadonlyArray<{ readonly key_id: string; readonly publicKey: Uint8Array }>> = loadPublicKeys();
export const publicWithPath: Promise<ReadonlyArray<{ readonly key_id: string; readonly publicKey: Uint8Array }>> = loadPublicKeys('/x');
declare const first: Awaited<typeof publicOnly>[number];
// @ts-expect-error a returned public key carries no private member
export const noScalar = first.scalar;
