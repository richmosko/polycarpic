# POLY-206 — seceng build review (seceng, 2026-12-16)

Build: `feature/poly-206-general-ledger-screens` @ 03ef1d139, against seceng-206-read.md G1–G13. I read the code and qa-plants.md; I ran nothing.

## Must fix

**M1 — G12 has no test (owner: qa).** The code holds. MapTab, the register page and EntryDetail use Svelte text and attributes only. The `#je-` parser is `^#?je-(\d{1,19})$`. Tile `style` is built from numbers and `href` from server account ids. But neither of the two G12 tests exists, and qa-plants.md says so. Owed before the verdict:
- An e2e with a canary account name `<img src=x onerror=alert(1)>` and a description carrying a bidi character, inserted as superuser. The tree row, register header and row, map tile and "too small" list, and entry popover must show the literal text and hold no `img`.
- A source scan of `apps/web/src/lib/gl/**`, `routes/general-ledger/**` and `lib/journal/**` for `innerHTML`, `insertAdjacentHTML`, `outerHTML` and `DOMParser`.
- Plant: a map label via `innerHTML`. Both tests must go red.

**M1 closed @ e3cb20e74.** gl.spec.ts covers the canary name on the chart, the register header and the legs, the map, and the popover. It also covers a mixed-direction description on the register and the journal rows. gl-text.qa.test.ts scans for HTML sinks. Both went red on their plants (qa-plants.md). The bidi canary became mixed-direction text because the database refuses bidi controls in `description` and `memo` (0039 `*_text_check`). That is stronger than the condition asked for, so I accept the change.

**O1 closed:** the register reads 98/99 ms at d0e2530ba, under the 150 ms guard.

## Open, not a security finding

**O1 — G9: the register has not been re-measured since the one-pass rewrite (owner: qa).** The 100k-line bench recorded 168 ms before ac2a16d2b. The chart's miss stays as the ruling at 10e886cba left it. G9 holds once the bench passes on 03ef1d139 or later.

## Checked, holds

- **The rewritten register statement (ac2a16d2b).** The account lookup filters `entity_id` in both CTE arms and in the select. `ent` filters `l.entity_id` and joins `journal_entry` on `(entity_id, id)`. The `journal_entry_original` probe and the `link` lateral each filter the path's entity. `pair` and `kept` read only `ent`. A dropped predicate inside the rows statement could not admit another entity's rows anyway: `journal_line_account_fk` and `journal_line_entry_fk` are `(entity_id, …)` pairs (0033:82-83), and the account is already fixed to the path's entity. qa's G2 plant still bites on the account lookup.
- **`focus`.** It is used only when it matches `UUID`. It is looked up through the list's own `base`, which filters `entity_id` and the date range, so an unknown id, junk and another entity's entry all leave the page unchanged. gl-routes and gl-reads-gate both test this with a member of both entities.
- **Who sees the URL.** No route logs it. `handleError` logs `web.error` with the route id, never the URL. A `LedgerInputError` is answered 400 before any log, and every value is checked before it reaches SQL, so no database error text carries a query value.
- **G1–G8, G10, G11, G13.** Each holds, and each has its test with a plant shown red (qa-plants.md):
  - The gate comes before every query.
  - `postedByOf` reads names for a manager only.
  - The trail goes through `by(t.actorId)`.
  - Response schemas are strict.
  - Bad sorts, sizes and pages are refused.
  - `ledger_read` is 120 a minute on all four GETs, `/chart` included.
  - The page load answers one 404 and never switches the entity.
- **Q-S1.** Legs carry the fields ruled, and no more. `custodial` is a boolean. The register's `account.custodial` is the same object `/chart` already gives a viewer.

## SECURITY

My commit: §4.2.1 extends the chart row and adds a row for the register, the journal list and one entry. C-95 gains "General Ledger reads", plus the files and tests where it lives. Version 1.58.0; the lead sets the final number against POLY-212's. Once M1 lands, its e2e and source scan join C-95's Tested by.

## Delta ec840329c..c857837e2 — verdict: pass

I had not read ec840329c before; my earlier delta stopped at its child. Read now, with 0de530057, 576e0ec33 and c857837e2. No change touches `packages/`, the API routes, `lib/api` or `lib/server`. The only route files changed are `+error.svelte` and the register `+page.svelte`, both client markup.
- The register's Journal ID link is `entryLink` (`URLSearchParams` for `entity` and `focus`, `#je-` from the journal number), so the G3 and G8 rules apply as reviewed.
- The error page's `<title>` is `pageTitle(path, status)`, which is the fixed "Page not found" or "Something went wrong" for any status of 400 or more. So every refused case gets one title, and no address or query reaches it (Q-S2).
- 0de530057 shows `taxTag` on the legs of a hand entry as Svelte text, from the field ruled under Q-S1. No new field.
- Layout, wording, icons, CSS: no security surface.

## Delta 197953638..6e2ace07f — verdict: pass

Three client changes, none with a security surface: `role="status"` removed from the empty-chart note; "Less:" hidden from screen readers (the row's name is still Svelte text, so G12 holds); a CSS selector on the corrected chip. No change to `packages/`, the routes, `lib/api` or `lib/server`.
