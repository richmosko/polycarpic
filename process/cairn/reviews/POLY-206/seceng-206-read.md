# POLY-206 — seceng conditions on the General Ledger reads (seceng, 2026-12-15)

Base: `feature/poly-206-general-ledger-screens` @ d8a744e25. Read against the tree, not the inventory alone. No code, no runs.
Reads: `/chart` (gains balances), register, journal list, one entry — the four of inventory §3.1–3.4.

## 1. Headline check

**Holds. Tier stays Standard.** Checked in the tree:

- Grants: `poly_app` holds `SELECT` on `ledger_account` and `journal_line` (whole table) and on the `journal_entry` columns `id, entity_id, journal_number, posting_date, description, actor_kind, actor_id, reverses_entry_id, replaces_entry_id, source_ref, created_at` (0034:15-17). No later migration revokes any of them (every GRANT/REVOKE in 0035–0060 read; 0050:138 revokes only `UPDATE (parent_id)`). `SELECT` on `journal_entry_original` (0058:27) and `tax_tag` (0050:126). Every column the four reads need is in that set; `created_at` is the `postedAt`.
- Policies: `ledger_account_select`, `journal_entry_select`, `journal_line_select` (0034:24-33) and `journal_entry_original_select` (0058:30) are `entity_id = any(visible_entities())`.
- Latest bodies (0043:71, :86 — no later `CREATE OR REPLACE` of either): `has_role` returns `NOT seat_locked(...)` for a member, `false` for a non-member; `visible_entities` drops locked seats. So a locked seat, a non-member and an unknown entity fail the `has_role(…,'viewer')` gate and see zero rows under RLS.
- `ledger_account.tax_tag` cannot change after insert: `poly_app` holds `UPDATE` on `name`, `inactive_at`, `contra` only (0034:19 less 0050:138, 0052:9, 0059:15). So a leg's current tag is its tag at posting; the trail shows no tag the entry never had.

Two cautions the headline does not cover, both carried as conditions:
- RLS alone gives an **empty 200**, not a 404. A read that skips the `has_role` gate (or the account/entry existence check) answers a refused caller with an empty page. The 404 depends on app code, so it is tested per route (G2).
- `TrailEntry.actorId` (manual-reads.ts:127) is a raw user id. The entry read must map it through `byOf` (list.ts:213) as Transactions does; serialising `TrailEntry` directly would ship actor ids to a viewer (G4).

If the build needs a grant, definer, policy or non-index migration, it stops and the tier is re-asked. An index-only migration (§3.6) does not raise the tier.

## 2. Q-S1 — tax treatment on trail legs, and every leg, to a viewer

**Ruled: allowed.** Nothing in the proposed read goes past the Principal's "show it" (2026-12-14), on these grounds:
- `taxTag` on a leg is `ledger_account.tax_tag`, which a viewer reads today for every account via `/chart` (§4.2.1, "Read the chart of accounts, the tax tags…").
- Custodial legs: a viewer already receives every bank line of a posted imported entry (`PostedRow.bankLines`: path, side, amount, cleaned memo). Showing them as legs adds no field.
- Crossed-out legs: a viewer already receives the trail (`ManualTrailEntry.lines`), only without the tag.

Limits that keep it inside the answer: the leg carries `custodial: boolean` and nothing of `custodial_account` beyond what `/chart` gives (no mask, no provider ids); `replacedBy.rawTransactionId` stays as Transactions sends it to a viewer today; who-posted stays D54 (G4). Anything more on a leg is a new question.

## 3. Q-S2 — one 404

**Ruled: one identical 404 `not_found`** — same status, same body bytes (`{"code":"not_found"}`), same `content-type` and `cache-control: no-store` — on all four routes for: malformed entity id; unknown entity; non-member; locked seat; malformed account or entry id; unknown account or entry id; an account or entry id of **another entity the caller can read**; and of an entity the caller cannot read. A viewer, manager and owner of the entity get 200 on all four (reads are viewer+; no 403 on a read). The page route `/general-ledger/accounts/[accountId]` answers the same 404 page for every one of these, and never switches the shell's entity to the account's entity. `from > to`, a bad date, a bad `sort`, `size` or `page` is 400 `invalid`; it is checked **after** the entity gate, so a 400 never confirms an entity exists.

## 4. Conditions

Each: the rule, the test that proves it, the planted fault that must turn it red. Test files are proposals; qa may place them, but each assertion carries its `[red if: …]`.

**G1 — Role gate first.** Each of the four reads calls `app.has_role(entity,'viewer')` before any other query and throws `LedgerRefused` otherwise.
Test: `tests/db/ledger-reads.test.ts` — locked seat, non-member, unknown entity → `LedgerRefused` on all four functions. Plant: delete the gate from the **journal list** read → it returns an empty list instead of throwing → red. (On the register and entry reads the existence check also refuses, so the plant there proves nothing; the list is the read that shows the gate.)

**G2 — The 404 matrix (Q-S2).** As §3.
Test: route-level matrix, 4 routes × 9 cases, asserting status + exact body + headers are byte-identical across cases. Plant: in the register route, answer an account of another entity with 200 and an empty `rows` (account lookup without `entity_id`) → red. Plant: a route returning 403 for a viewer → red.

**G3 — Entity filter besides RLS, proved with a dual member.** Every query of the four filters `entity_id = <path entity>` itself; account, entry and focus ids are looked up only inside that entity.
Test: caller is a member of **both** A and B (the plant only reddens then). Under A's path: B's account id on the register → 404; B's entry id on the entry read → 404; B's entry id as `focus` → response deep-equal to the no-focus response; A's journal list over a range where B has entries → none of B's ids. Plant: drop the `entity_id` predicate from the list query → B's rows appear → red; from the entry lookup → 200 → red.

**G4 — Who posted (D54).** Journal list rows, the entry and every trail entry carry `postedBy` from `byOf`: a viewer gets `{kind:'manager'}`; a manager a current member's name or `former`. No response of the four carries an `actorId`/`actor_id` key or a member's name to a viewer. Register rows carry no who-posted field. "Rule" and "System" are never sent (Q-UX3).
Test: as viewer, a canary display name on the posting manager is absent from all four bodies; a deep key scan finds no `actorId`/`actor_id`. As a manager, a removed member reads `former`. Plant: serialise `TrailEntry` without `trailOf` → key scan red. Plant: `byOf` ignoring `manager` → canary red.

**G5 — Same body per role.** For one entity, a viewer's and a manager's response of each read are deep-equal once `postedBy` and `canCorrect` are masked. `canCorrect` is `false` for a viewer; it is a hint only, and `POST …/correct` still refuses a viewer 403.
Test: viewer/manager diff on all four. Plant: a manager-only field (e.g. `openings`) added to the viewer's chart body → red.

**G6 — Strict response schemas.** Each route parses its body with a strict zod schema in `schemas.ts` before `reply`, as `/chart` does; the chart schema gains exactly the new fields.
Test: schema unit test rejects an unknown key. Plant: add `actorId` to a trail entry in the function → route test gets 500 → red.

**G7 — Reads write nothing.** The four routes and the two page loads issue no write and no audit row.
Test: extend the D34 write-count test to them. Plant: a "last viewed" insert in the register load → red.

**G8 — Inputs bounded and never SQL text.** `size` ∈ {25, 50, 100}; `page` integer 1…100000; `from`/`to` ISO dates, `from ≤ to`; `sort` one of the six names, mapped to fixed SQL fragments by a lookup, never `sql.raw` of input; `focus` a UUID of this entity, anything else ignored. The `#je-` fragment is parsed client-side as `^je-\d{1,19}$` and nothing else; it is never put into a selector or HTML.
Test: route cases for each bad value → 400 `invalid`; `sort=posting_date;--` → 400; a source scan finds no `sql.raw(` with a non-literal argument in the new modules; a hash-parser unit test refuses `#je-1"],x`. Plant: `sql.raw(sort)` → scan red. Plant: drop the `size` enum → `size=100000` accepted → red.

**G9 — Query cost.** Chart balances are one aggregate query per chart read, not one per account; the journal list returns no legs (the entry read loads them on demand); the entry read's trail walk keeps its depth bound (< 100). Each read stays under the guard architect sets on qa's 100k-line seed (inventory §3.6; `(unmeasured)` until qa measures).
Test: a query-count assertion on the chart read (constant in the number of accounts); qa's EXPLAIN measurement. Plant: per-account balance query → count grows with accounts → red.

**G10 — Rate limit.** A new bucket `ledger_read`, 120 per account / 360 per client address a minute, on the four API GETs (`/chart` included, since its cost now grows with the journal). Page loads are not limited, as the Dashboard's are not.
Test: the 121st call in a window → 429 on each route. Plant: remove the `limit('ledger_read', …)` call from one route → red.

**G11 — Logging.** A successful read logs nothing. A failure logs `web.error` with `{type, code}` only. No query value (`from`, `to`, `sort`, `focus`, `page`), account or entry id, name, description, memo or amount reaches any log line.
Test: log capture on all four with canary values in the query and a canary description; assert each canary absent **and** no `dropped` field on any captured line (the allowlist hides undeclared keys). Plant: log `url.search` in the list route → red.

**G12 — Text from the bank and from users.** Entry descriptions and leg memos are served as stored (cleaned at write: write.ts:160, :170; hand text D31-checked) and rendered as text only: no `{@html}` (RC4 already scans all of `apps/web`), and the balance sheet map draws labels as Svelte text nodes — no `innerHTML`, `insertAdjacentHTML` or `DOMParser` in the new components.
Test: e2e with a canary account name `<img src=x onerror=alert(1)>` and a bidi-carrying description inserted as superuser: tree row, register, map tile and popover show the literal text and contain no `img`; a source scan for the three APIs over the new components. Plant: map label via `innerHTML` → red.

**G13 — Computed equity lines carry no account identity.** Retained earnings and Net income are aggregates of lines a viewer reads; they have no account id, no register link and no route of their own, so a register request can never name them.
Test: the chart body's `equity` holds two decimals only; the register route with any non-account id → G2's 404.

## 5. Notes for other owners (not conditions)

- Q-P3 (reserved names): a manager-made equity account named "Net income" would sit beside the computed line and mislead a viewer. I support the inventory's recommendation to refuse the two names; the Principal decides.
- No risk needs accepting from this loop as proposed.

## 6. SECURITY doc changes, and when

In my build-review commit, after the build is green and before the verdict:
- §4.2.1: the "Read the chart…" row gains balances and the two computed equity lines; a new row "Read an account's register, the journal entries list and one entry (General Ledger)": viewer+, contents per role (G4, G5), Q-S1's leg fields, the one 404 (Q-S2), `ledger_read` limit, nothing logged.
- C-95: the read side (G1–G3, G6, G8, G9, G12) and its tests, in present tense.
- T-10 and T-109: add the new routes to the controls' scope.
- Version: minor bump at that commit; the lead sets the number at finish against POLY-212's.
