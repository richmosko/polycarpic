// The provider-agnostic import adapter (ARCH §2.3). An adapter fetches bytes; it never parses them (POLY-196), never computes the de-dup hash (import does, K25) and never
// writes a row. A credential reaches it sealed: the adapter is built with an Opener and opens it only inside `use`.
import type { ParserFormat } from '@poly/parse';
import type { Sealed } from '@poly/secrets';

/** An inclusive date range, ISO yyyy-mm-dd. */
export interface Range {
  from: string;
  to: string;
}

/** The custodial account types a provider may report: the custodial list less `tax_authority`, which no provider account ever is. */
export type ProviderAccountType = 'checking' | 'savings' | 'brokerage' | 'crypto_wallet' | 'credit_card';

export interface ProviderAccountInfo {
  ref: string;
  name: string;
  /** The last four characters only, never a number (SECURITY A-9). */
  numberMask: string | null;
  /** The account's type as the provider reports it. Untrusted: link.ts keeps it only when it is one of the five, never by likeness. */
  accountType?: ProviderAccountType;
  /** The institution that holds the account, as the provider names it. Untrusted text: link.ts cleans and bounds it. */
  institutionName?: string;
}

export interface RawTxn {
  providerAccountRef: string;
  postedDate: string;
  /** A decimal string, as the provider reported it. */
  amount: string;
  currency: string;
  payee: string;
  /** Empty when the provider gave none; ingest stores an empty memo as NULL. */
  memo: string;
  providerTxnId: string | null;
  /** The bank's own category text, when the adapter reports one (POLY-65). Never part of the de-dup hash; ingest cleans and bounds it. */
  providerCategory?: string;
  /** The provider's record with account numbers, PANs and credential fields already redacted by the adapter. */
  payload: unknown;
}

export interface ReportedBalance {
  providerAccountRef: string;
  asOf: string;
  amount: string;
  currency: string;
}

/** POLY-196: what an adapter fetched, as bytes, and the format the sandbox parses them with. The worker never parses them itself. */
export interface FetchedInput {
  format: ParserFormat;
  bytes: Uint8Array;
}

export type Capability = 'transactions' | 'balances' | 'holdings' | 'trades';

export interface ImportAdapter {
  readonly id: string;
  readonly capabilities: readonly Capability[];
  /** Exchange the connect input for a sealed credential; null for a source that stores none. */
  connect(input: unknown): Promise<Sealed | null>;
  listAccounts(cred: Sealed | null): Promise<ProviderAccountInfo[]>;
  /** POLY-196: the bytes for one account over `range`; the parser sandbox turns them into rows and the writer checks every one. */
  fetchTransactionInput(cred: Sealed | null, accountRef: string, range: Range): Promise<FetchedInput>;
  fetchBalances(cred: Sealed | null, accountRef: string): Promise<ReportedBalance[]>;
  /** Provider-side revocation (PRD §5). Idempotent: revoking an already revoked or unknown credential succeeds (the worker retries a revoke). */
  revoke(cred: Sealed | null): Promise<void>;
}
