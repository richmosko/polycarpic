# POLY-222: seceng build review @ `96c522b1`

Read against the preconditions @ `0b784a3d` and the conditions in `seceng-conditions.md` (SC1–SC15 and §9). I read the code at `359605f3`; the delta to `96c522b1` is qa's e2e pins, ARCH and the architect's review only (no code under `packages/` or `apps/web/src`). Also read: qa's tests and `planted-faults.md`. The full `tests/db` run was green at `652350e6` (qa). The source scans are §5.

**Verdict: pass.** Nothing blocks the merge. The SECURITY change is made on this branch (§6).

## 1. Database (0057)

| Id | Result | Evidence |
|---|---|---|
| §2.1 partial key, name kept | met | `0057:12-13`; postcondition reads `pg_get_indexdef` and that no constraint remains. `ungroup-catalog` covers the indexdef, two import successors, a second hand replacement 23505, and the NULL marker refused by `journal_entry_marked` |
| SC10 X5 narrowed | met | `repoint_import_drafts` steps 1–2 byte for byte 0056's (diffed), no UPDATE, `RETURN NULL`; `ungroup-catalog:59` pins the body; postcondition refuses an UPDATE in it |
| SC1 the mover, steps 1–5 | met | Body as ruled (set form). `ungroup-route-drafts` has one row per check with its exact text, M3's own row (an import entry that replaces nothing, the definer's text) and the step-4 bounds at 0, 201 and 200 |
| §9 equivalents M4, M7, M9 | accepted | Terms kept as second guards; rows exist that would redden if the premises change (`:97`, `:141`, `:187`) |
| SC2 X4 premise | met | `ungroup-route-drafts:224,231,244`: IMMEDIATE after V, between two route calls, and a route that leaves a draft behind, each with X4's text |
| SC3 / SC13 / SC14 / SC15 catalog | met | definers.json entry exact; gate-check gains one line in each list; `ledger-chain-grants:174-180` (MOVER in `NOT_TRIGGERS`, the poly_app-executable set exactly five); 0057's postconditions (ACL text, one draft-updating definer) |
| SC9 restore | met | No trigger added (`LEDGER_TRIGGERS` unchanged); the index is built post-data |

## 2. Ledger and posting

| Id | Result | Evidence |
|---|---|---|
| A1/A2 1→1 correction routes all | met | `import-correct.ts`: E's drafts read as the caller, all routed; body unchanged (strict, no draft ids) |
| P3/Q3/SC4/SC11 pairing | met | `pair.ts`: key (custodial, currency, exact units, memo); null memo or count mismatch per key → `null`; bijection checked by map size. `ungroup-import:66` (equal amounts, different payees) red on the memo-less key; `pair.test.ts` cases |
| One cleaner | met | `posting/ungroup.ts` passes `payeeOf`, the same export `list.ts` uses for `ungroupable` |
| M5 bank lines from E | met | `import-ungroup.ts` copies `bank[i]` (account, currency, native, base, fx_rate, memo); the body type has no line field and the zod schema is strict |
| P5/P7/SC6 partition and answers | met | Role then the original (404) before the partition; one `ungroup_groups` for foreign, unknown, duplicate or missing ids; zero-sum gives `{group}` only; `journal.ts` emits code plus `group` only |
| SC12 cut-group read | met | `list.ts`: the extra read uses `base` with bound `sql` parameters; `ungroup-cut:68` with a two-entity manager: the plant on the focus read reddens on "resolves", the two-read plant on "no B row" |
| SC7 viewer | met | `bankLines` keeps four keys; `replacedBy` has no actor; `ungroup-reads` viewer row |

## 3. Route and log

- `…/ungroup/+server.ts` follows the `/correct` form: capped body, `limit('entry')`, lower-cased params, 404 on bad ids, commit gate as 409 `import_check` (code only), and the rest through `answerJournalRefusal`.
- SC8: the log line carries `entity_id`, `draft_count` and `entry_count` only. `log.schema.json` has `entry_count` 2–200. `log-seceng` and `log.test.ts` assert presence and no `dropped`.
- The permission matrix row names Ungroup; no cell changed.

## 4. Not security (noted)

- The manager line's base equals its native, in USD. This holds because G5 admits only USD bank lines.
- `units()` in `import-ungroup.ts` truncates past four decimals where `pair.ts` refuses. Both read `numeric(20,4)` text, so this cannot be reached.

## 5. Source scans

Run by me at `96c522b1`, with only my doc commit on top:
- `pnpm --filter web test`: 105 files and 1051 tests passed, `keepalive-source` (I6) among them.
- `vitest run tests/layers`: 18 files and 1305 tests passed.
- `scripts/layers/check.mjs` exited 0.

These counts match qa's final run.

## 6. SECURITY 1.53.0

- C-92 "Correcting an imported entry": the drafts move through `app.route_import_drafts`, named by the server.
- C-92 gains "Ungrouping an imported entry": the partition, the pairing, the partial key, the mover's five refusals, X4, and the answers. Its "Lives at" and "Tested by" gain 0057, `import-route.ts`, `import-ungroup.ts`, `pair.ts`, the route and the `ungroup-*` tests.
- §4.2.1: the journal row gains Ungroup (manager and owner, no step-up). The "Save a draft" row names the one move.
- The answers list gains `group`. The Logged list gains `journal.import_ungrouped` with its two counts. The feeds sentence is narrowed to "feed definers".
- No new risk, no R- entry, no ✓/✗ cell changed.

## 7. Delta read @ `954e7bb0` (decision 7: every new entry starts in Suspense)

Read: `git diff 96c522b1 954e7bb0`. The only code files are `apps/web/src/lib/transactions/ungroup.ts`, `UngroupDialog.svelte` and `apps/web/tests/e2e/ungroup.spec.ts`. No server, database, migration, infra, `packages/` or `tests/db` file changed. The rest of the range is docs (ARCH, DESIGN, SECURITY 1.53.0, PDFs), the tracker (POLY-222, POLY-223) and reviews. None of it moves a control.

- **SC1 to SC15 and §9: unchanged.** Every condition sits on the database, the ledger or the route. The route already takes one category per group from the request and checks it against the postability rule (C-95), so the page's starting value is not a control.
- **What the page sends: nothing new.** `ungroupBody` is unchanged. A group's `accountId` is now 1900 Suspense, or the manager's choice, where it used to be the original's single category. The dialog's `known` list no longer holds the original's accounts. That only narrows what the page shows. If Suspense is not postable the value is `''`, which the server refuses at its body check (`import-ungroup.ts`: not a UUID). This path existed before for originals with two categories.
- **SECURITY:** C-92 "Ungrouping an imported entry" says "one category" per group and nothing about a pre-filled value, so it stays true. No edit, and the version stays 1.53.0.
- **Source scans, run by me at `954e7bb0`:** `pnpm --filter web test` passed 105 files and 1051 tests. `vitest run tests/layers` passed 18 files and 1305 tests. Both counts match qa's final run.

Verdict: **pass** at `954e7bb0`.
