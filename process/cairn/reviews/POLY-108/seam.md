# POLY-108 seam (qa-engineer, 108f): contract pins, not design

Pins only. Texts, bounds and behaviour are `arch-ruling.md` (§ cited) and `security-conditions.md` (S6). Red tests import exactly these names; a builder who needs another name asks qa.

## packages/ledger (`src/custodial.ts`, re-exported from `src/index.ts`; ruling §3)
```ts
export const ACCOUNT_TYPES: readonly ['checking','savings','brokerage','crypto_wallet','credit_card','tax_authority'];
export const NATURE_CLASSES: readonly ['cash','fixed_income','marketable','alternative'];
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export type NatureClass = (typeof NATURE_CLASSES)[number];
export class LedgerRefused extends Error { code: 'not_found' }            // from a 42501
export type LedgerInputCode = ... | 'bad_custodial'                        // existing union gains this
export function createCustodialAccount(tx: Tx, i: { entityId: string; name: string; institution: string; accountType: AccountType; numberLast4?: string }): Promise<{ id: string }>;
export function subAccountFor(tx: Tx, custodialId: string, nature: NatureClass): Promise<string>;   // ledger_account id, get or create
export function createOtherAsset(tx: Tx, entityId: string, name: string): Promise<string>;
export interface CustodialItem { id: string; name: string; institution: string; accountType: AccountType; numberLast4: string | null; createdAt: string; book: Decimal; cash: Decimal | null; market: Decimal | null; unrealized: Decimal | null }
export function custodialSummary(tx: Tx, entityId: string, asOf: string /* YYYY-MM-DD */): Promise<CustodialItem[]>;   // no tax_authority
export function natureTotals(tx: Tx, entityId: string, asOf: string): Promise<{ nature: NatureClass; book: Decimal }[]>;
export interface Group { key: string; label: string; count: number; market: Decimal | null; book: Decimal; cash: Decimal | null; accounts: CustodialItem[] }
export interface Totals { count: number; market: Decimal | null; book: Decimal | null; cash: Decimal | null; unrealized: Decimal | null; owed: Decimal | null; net: Decimal | null; netOf: 'market' | 'book' }
export function rollUp(items: CustodialItem[]): { byInstitution: Group[]; byType: Group[]; totals: Totals };   // pure
```
`createdAt` on `CustodialItem` is the one field the ruling's list leaves implicit (§3 "earliest-created member's spelling" needs it); `rollUp` is pure, so it must come in on the item. Decimal strings are 4-decimal (`'17430.7500'`). `index.ts` export list is pinned exactly by F4 (test `src/index.test.ts`, builder's).

## Route (ruling §4), `apps/web/src/routes/api/v1/entities/[id]/custodial-accounts/+server.ts`
`POST` body `{ name, institution, accountType, numberLast4? }` strict: 201 `{id}` / 400 `{"code":"invalid"}` / 404 `{"code":"not_found"}` / 401 `{"code":"unauthenticated"}`. `GET`: 200 array of `{ id, name, institution, accountType, numberLast4, book, cash, market, unrealized }` (strict, exactly those keys), `[]` for a non-member. No PATCH, DELETE (405 is whatever the framework gives; tests do not pin it).

## Page load (ruling §5), `apps/web/src/routes/custodial-accounts/+page.server.ts`
Returns `{ entityId, canManage, groupBy: 'institution'|'type', pricesAvailable: false, totals, byInstitution, byType }`; group `accounts` items are the strict `custodialAccount` shape above. Cookie `custodial:group`.

## Database names (ruling §1, S6): used as written there. Test fixtures: `tests/db/helpers/custodial.ts` (qa's).
