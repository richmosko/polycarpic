# POLY-212 test seam

backend-lead-212. The names, shapes, paths and codes qa and frontend build against. Bodies throw `POLY-212: … is not built yet` until the build; the routes are complete and answer a 500 until then. The frozen ruling (58b9e544, Addenda 1 and 2) governs; where this file and the ruling differ, say so to architect-212.

## Ledger (`@poly/ledger`)

| Name | Where | Signature |
|---|---|---|
| `moveAccountPreview` | `chart.ts` | `(tx, entityId, accountId, parentId) => Promise<MovePreview>` |
| `moveAccount` | `chart.ts` | `(tx, entityId, accountId, parentId, expect: string[]) => Promise<MoveDone>` |
| `moveTargets` | `chart-types.ts` (re-exported by `chart.ts` and `index.ts`) | `(tree: ChartTree, accountId: string) => MoveTargets` — `{ offered: string[]; left: { id, reason: MoveReason }[] }`, tree order |
| `MOVE_MAX_ACCOUNTS` | `chart-types.ts` | `500` |
| `MOVE_REFUSALS` | `chart-types.ts` | the 15 codes below |
| `MOVE_REASONS` | `chart-types.ts` | `same_parent, cycle, custodial, kept, legacy, inactive, wrong_class, bad_tag, contra_parent, duplicate` (§6 order) |
| `ChartRow.canMove` | `chart-types.ts` | `manager && system_key IS NULL && no custodial` |
| `ChartRow.systemKey` | `chart-types.ts`, last field | the stored key, every reader (ruling 5cead6cb) |

`moveTargets` sits in `chart-types.ts`, not `chart.ts`, because the dialog runs it in the browser and `chart.ts` never loads there (`@poly/ledger/chart` imports nothing).

Types (`chart-types.ts`): `NatureClass = 'cash'|'fixed_income'|'marketable'|'alternative'`; `MoveRow { id, name, depth, from, to }`; `MoveEnd { id, number, name }`; `MovePreview { account, from, to: MoveEnd; rows: MoveRow[]; nature: { from, to: NatureClass|null } | null; expect: string[] }`; `MoveDone { rows: MoveRow[] }`.

Refusals are `LedgerInputError` with `code` among `not_editable, same_parent, cycle, bad_parent, wrong_class, bad_tag, contra_parent, range_full, too_deep, move_too_large, preview_stale, duplicate, busy`; `LedgerRefused` is `not_found`; a malformed id is `bad_id` (→ 404).

## SQL (migration 0061)

- `app.move_ledger_account(p_entity uuid, p_account uuid, p_parent uuid, p_expect text[]) RETURNS TABLE (id uuid, depth integer, from_number text, to_number text)` — definer, owner `poly_journal`.
- `app.ledger_account_move_plan(p_entity uuid, p_account uuid, p_parent uuid) RETURNS TABLE (id uuid, depth integer, from_number text, to_number text, from_nature text, to_nature text)` — invoker, owner `poly_owner`.
- Policy `ledger_account_journal_update`, as Addendum 1 MF1.

## Routes

| Route | Body / query | 200 schema (`schemas.ts`) |
|---|---|---|
| `GET /api/v1/entities/{id}/accounts/{accountId}/move-preview` | `?parentId=` (`movePreviewQuery`) | `movePreview` |
| `POST /api/v1/entities/{id}/accounts/{accountId}/move` | `moveAccountBody` `{ parentId: string, expect: string[] 1–500, each 1–20 }` | `accountMoved` `{ rows }` |

Both draw on the `account` rate bucket. Mapping: `apps/web/src/lib/server/account-move.ts` (`answerMoveRefusal`), one table for both routes.

| HTTP | Codes |
|---|---|
| 400 | `invalid`: body not that shape (parentId not a string; expect not an array of 1–500 strings of 1–20 characters); preview with no `parentId` |
| 404 | `not_found`: viewer, non-member, locked seat, malformed entity/account/parent id, unseen or foreign account or target |
| 409 | `preview_stale`, `duplicate`, `busy` |
| 422 | `not_editable`, `same_parent`, `cycle`, `bad_parent`, `wrong_class`, `bad_tag`, `contra_parent`, `range_full`, `too_deep`, `move_too_large` |
| 429 | `too_many` (the rate limit only, as on every account route) |

Database messages per code: ruling §6's table and Addendum 1 §5.

## Number-level fix (F1)

An add under a parent whose number is longer than 16 characters throws `LedgerInputError('too_deep')`; the add route answers 422 `too_deep`. ChartTree's `add` is null on such a row.

## Pins touched by the seam

- `packages/ledger/src/index.test.ts`: the six new exports.
- `apps/web/src/lib/api/manual-contract.test.ts`: `ERROR_CODES` 64 → 72, the seven move codes and `reserved_name` by name.
- `apps/web/src/lib/api/openapi-contract.test.ts`: the two routes; `openapi.json` regenerated.
- `apps/web/src/lib/accounts/view.test.ts`: fixtures gain `canMove: false` (type-only).

## Reserved names (the Principal's, from POLY-206)

An equity account may not be added as, renamed to, or edited to "Retained earnings" or "Net income": compared after `cleanAccountName`, on `reservedNameKey` (chart-types.ts: NFKC, lower case, default-ignorables dropped, white-space runs one space, trimmed); `isReservedEquityName(name)` is the test, shared by the server and the page. `LedgerInputError('reserved_name')`; the add route and PATCH answer 422 `reserved_name`, and the name is not echoed. An account that already has the name keeps it: an Edit that leaves the name unchanged passes, as do a move and a chart copy. No migration. `ERROR_CODES` 71 → 72; `ACCOUNT_REFUSALS` gains `reserved_name`.

Open: mixed-script look-alikes (a Cyrillic е) are not folded; that needs a confusables table (seceng-212).
