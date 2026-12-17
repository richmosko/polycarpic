// POLY-190 C6 (ruling §2): a write that waited past its role's lock_timeout on an entity's journal counter or write sequence (55P03), or lost a
// deadlock on them (40P01), answers 409 `busy`, the code Move account already sends. Each write route on the ruled list tests this first in its catch.
// Package code under those routes rethrows the database error untouched, so the code is read here from the error or its cause chain.

const BUSY = new Set(['55P03', '40P01']);

/** True when the error, or an error in its `cause` chain (at most five deep), carries SQLSTATE 55P03 or 40P01. */
export function isBusy(e: unknown): boolean {
  for (let x: unknown = e, i = 0; x !== null && typeof x === 'object' && i < 5; x = (x as { cause?: unknown }).cause, i++) {
    const code = (x as { code?: unknown }).code;
    if (typeof code === 'string' && BUSY.has(code)) return true;
  }
  return false;
}
