// Compiled (never run) by tests/types.test.ts with zero diagnostics expected. An expect-error directive that suppresses nothing is itself a diagnostic.
import { seal } from '../../src/index.ts';
import type { Binding, Opener, Recipient, Sealed } from '../../src/index.ts';
import { createOpener, open } from '../../src/open.ts';

declare const binding: Binding;
declare const recipient: Recipient;
declare const sealed: Sealed;

// positive: the signatures of R2
export const sealResult: Promise<Sealed> = seal('plain', binding, recipient);
export const sealBytes: Promise<Sealed> = seal(new Uint8Array(1), binding, recipient);
export const alg: 1 = sealed.alg_version;
export const opener: Promise<Opener> = createOpener(binding, '/path');
export const opener2: Promise<Opener> = createOpener(binding);
declare const o: Opener;
export const viaUse: Promise<number> = o.use(sealed, (plain: Uint8Array) => plain.length);
export const viaUseAsync: Promise<string> = o.use(sealed, async () => 'x');
export const viaOpen: Promise<boolean> = open(sealed, binding, () => true, '/path');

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
