// POLY-206: how the General Ledger GETs answer a ledger refusal (seceng G2, Q-S2). LedgerRefused is the one 404 `not_found`; a bad query value,
// which the read checks after its entity gate, is 400 `invalid`. Anything else is rethrown (a logged 500 that carries no query value, G11).
import { LedgerInputError, LedgerRefused } from '@poly/ledger';
import { refuse } from '../api/respond.ts';

export function answerLedgerRead(e: unknown): Response {
  if (e instanceof LedgerRefused) return refuse(404, 'not_found');
  if (e instanceof LedgerInputError && e.code === 'invalid') return refuse(400, 'invalid');
  throw e;
}

/** A query string value as the read takes it: absent is null. */
export const q = (url: URL, key: string): string | null => url.searchParams.get(key);
