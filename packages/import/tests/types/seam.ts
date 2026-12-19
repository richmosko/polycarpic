// POLY-64 seam (qa, POLY-64c): the contract pins of the import core. Compiled (never run) by seam.test.ts with zero diagnostics expected.
// Red until the build lands: every import below names something that does not exist yet. An expect-error that suppresses nothing is a diagnostic.
// Names and shapes come from process/cairn/reviews/POLY-64/arch-ruling.md §2-§5 and security-review.md RC1; where the ruling leaves a
// name open qa fixed it here, and the builder takes it from this file.
import { withSystem } from '@poly/db';
import type { JobTarget, Tx } from '@poly/db';
import { seal } from '@poly/secrets';
import type { Binding, Opener, Recipient, Sealed } from '@poly/secrets';
import { dedupHash } from '../../src/hash.ts';
import { fakeAdapter } from '../../src/fake.ts';
import { ingest } from '../../src/ingest.ts';
import type { IngestResult, Range } from '../../src/ingest.ts';
import type { FetchedInput } from '../../src/adapter.ts';
import type { ParserTransport } from '../../src/parser-client.ts';
import * as linkModule from '../../src/link.ts';
import { linkFake } from '../../src/link.ts';
import type { LinkResult, MappedAccount } from '../../src/link.ts';
import type { ImportAdapter, RawTxn, ReportedBalance } from '../../src/adapter.ts';

declare const tx: Tx;
declare const opener: Opener;
declare const recipient: Recipient;
declare const target: JobTarget;
declare const range: Range;
declare const sealed: Sealed;

// secrets: Binding.purpose is required (K5)
export const credentialBinding: Binding = { connection_id: 'c', entity_id: 'e', provider: 'fake', purpose: 'credential' };
export const grantBinding: Binding = { connection_id: 'c', entity_id: 'e', provider: 'fake', purpose: 'job_grant' };
export const sealedGrant: Promise<Sealed> = seal(new Uint8Array(32), grantBinding, recipient);
// @ts-expect-error purpose is required
export const noPurpose: Binding = { connection_id: 'c', entity_id: 'e', provider: 'fake' };
// @ts-expect-error purpose is one of 'credential' | 'job_grant'
export const badPurpose: Binding = { connection_id: 'c', entity_id: 'e', provider: 'fake', purpose: 'other' };

// db: withSystem(job, target, grant, fn) (K9). The grant is bytes, never a string.
export const sys: Promise<number> = withSystem('import_poll', target, new Uint8Array(32), async (t: Tx) => (t === tx ? 1 : 2));
// @ts-expect-error the three-argument form is gone: a grant is required
export const noGrant = withSystem('import_poll', target, async () => 1);
// @ts-expect-error the grant is a Uint8Array, not a string (R-43)
export const stringGrant = withSystem('import_poll', target, 'a-grant', async () => 1);

// db/schedule (K3) is confined to the poll job (poly/confined-module), so its row shape is pinned where that job is tested: apps/worker/src/jobs/import-poll.test.ts.

// import/adapter (ARCH §2.3)
declare const adapter: ImportAdapter;
export const adapterId: string = adapter.id;
export const fake: ImportAdapter = fakeAdapter(opener);
// POLY-196: an adapter fetches bytes; the parser sandbox parses them
export const txns: Promise<FetchedInput> = adapter.fetchTransactionInput(sealed, 'ref', range);
export const bals: Promise<ReportedBalance[]> = adapter.fetchBalances(sealed, 'ref');
declare const raw: RawTxn;
export const rawAmount: string = raw.amount;
export const rawTxnId: string | null = raw.providerTxnId;
export const rawDate: string = raw.postedDate;
export const rawPayee: string = raw.payee;
export const rawAccountRef: string = raw.providerAccountRef;
export const rawCurrency: string = raw.currency;
export const rawMemo: string = raw.memo;
export const rawPayload: unknown = raw.payload;
export const accountsList: Promise<{ ref: string; name: string; numberMask: string | null }[]> = adapter.listAccounts(sealed);
export const rangeFrom: string = range.from;
export const rangeTo: string = range.to;
// @ts-expect-error the adapter never computes the hash (ARCH §2.3): import does
export const rawHash = raw.dedupHash;

// import/hash (K25): a pure function over raw_transaction columns, 32 bytes out
export const h: Uint8Array = dedupHash({ providerAccountId: 'a', providerTxnId: null, postedDate: '2026-01-02', amount: '-12.50', payee: 'Cafe', ordinal: 0 });
export const hById: Uint8Array = dedupHash({ providerAccountId: 'a', providerTxnId: 't1' });
// @ts-expect-error without a txn id the structural fields are all required
export const hMissing = dedupHash({ providerAccountId: 'a', providerTxnId: null });

// import/ingest: one transaction on the job's tx, a credential opener, the parser transport (POLY-196), the target, a range (ruling §3)
declare const transport: ParserTransport;
export const done: Promise<IngestResult> = ingest(tx, opener, transport, target, range);
declare const result: IngestResult;
export const inserted: number = result.inserted;
export const duplicate: number = result.duplicate;
export const batchId: string = result.batchId;
// @ts-expect-error ingest takes no grant: it never sees one
export const withGrant = ingest(tx, opener, transport, target, range, new Uint8Array(32));

// import/link (K7, K21, RC1): no actorUserId; the user is the marker's, taken by the database
export const linked: Promise<LinkResult> = linkFake(tx, { entityId: 'e' }, recipient, 'fake');
// @ts-expect-error POLY-194: the provider is required
export const linkedNoProvider = linkFake(tx, { entityId: 'e' }, recipient);
declare const lr: LinkResult;
export const connectionId: string = lr.connection.id;
export const linkHealth: string = lr.connection.linkHealth;
export const accounts: MappedAccount[] = lr.accounts;
// @ts-expect-error RC1: a link cannot name its user
export const named = linkFake(tx, { entityId: 'e', actorUserId: 'u' }, recipient, 'fake');
// @ts-expect-error POLY-220 (Addendum 2): the map is @poly/ledger's mapProviderAccount; mapAccount left @poly/import
export const mapGone = linkModule.mapAccount;
declare const ma: MappedAccount;
export const maCustodial: string | null = ma.custodialAccountId;
// @ts-expect-error the sealed columns never come back to the caller
export const maCipher = lr.connection.ciphertext;
