---
id: POLY-218
title: POLY-211 follow-ups
status: done
milestone: POLY-M2a
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/243
created: 2026-12-12
updated: 2026-12-15
---

Batch of small items left by POLY-211 (PR #222).

Tier: Light (spacing, a stale drawing, one test shown red, doc cross-references). Confirmed by the Principal, 2026-12-15.

## Acceptance criteria
- [x] Design may-ship points from the check @ 31d029af: 7 (opening Balance field alignment and comma), 8 (info note spacing and size), 9 ("Post opening balance" wraps to three lines at 390), 12 (popover height on phone), and the dotted underline on Dr/Cr in the account picker. (proved: the underline by `journal-entry.spec.ts` "the picker options read Dr…", `no underline on the picker tag`; 7 by the `ml-money` field and a pre-fill without the comma (`OpeningDialog.svelte`); 8 met, the drawing's `.ob-gloss` matches the build; 9 and 12 by the 390 shots `390-13-opening-balance-footer` and `390-02-popover-twice-corrected`; no test pins 7, 9 or 12)
- [x] `docs/DESIGN/styled-screens/transactions.html` no longer draws the General Ledger link or "Dismiss possible duplicate" in its popover. (proved: both footers removed; the review dialog's "Memo" label and the possible-duplicate badge corrected as well)
- [x] The Corrected badge border assert in `journal-entry.spec.ts` is shown red on a planted fault (it was never reached on the pre-fix build). (proved: `reviews/POLY-218/planted-faults.md`: `border-color: transparent` turned `the Corrected badge has a border` red, 1 failed / 29 passed)
- [x] ARCH §3.2 cross-references that drifted are corrected. (proved: the 19 `§3.2.5`–`§3.2.9` references in ARCH renumbered to `§3.2.9`–`§3.2.13`, the current item order, and SECURITY A-23's one reference to `§3.2.13`)

## Comments

### @team-lead — 2026-12-13

From POLY-216 (design check): the For review row's Post answer for a `changed` row reads "Close and open it again", which differs from the DESIGN spec's text for that state. It predates POLY-216 and was left as found. Align the text or the spec.

### @team-lead — 2026-12-13

Follow-ups from POLY-219 (Correct imported entries), 2026-12-14. Sources: `process/cairn/reviews/POLY-219/design-check.md` (final at a9f73868), the ruling and `build-review.md`.
- D3: the review dialog's "Memo" label becomes "Description" (Principal's decision on POLY-219).
- F2: the Posted card's subtitle sentence is missing.
- F3: a blank description leaves an empty slot between separators ("· ·").
- F4: a grouped entry's popover names one payee for the whole entry.
- F5: account codes show only on rows with the pencil (grouped and viewer rows lack them).
- F6: the corrected toast sits over the last row at 1440 until it goes.
- A row corrected twice heads the middle entry "Original entry" in its trail, though that entry was itself a correction.
- The For review 409 toast says "Close", but a toast has no Close button (it has Dismiss).
- Folded account path: the full path shows only in the browser's native `title` tooltip, which the Principal found too small on his walk. The designer's proposal: make the folded "…" a button ("Show full path") that unfolds the path in place at the row's text size; it must work on touch. Shared `AcctPath`, so it changes every folded path.
- Architect advisory A2: the Posted read makes two more queries per page load over at most 100 entries; unmeasured.
- A future "close a bank account" issue designs its own states; POLY-219 removed the closed-account refusal because nothing creates that state.

### @team-lead — 2026-12-14

Follow-ups from POLY-222 (Ungroup), 2026-12-14:
- A viewer's trail shows an original's category without its tax treatment ("7100" where a manager sees "7100 · Not deductible"): the trail's line data carries no tax tag and a viewer has no account list (design check F4). Whether a viewer should see tax treatment is the Principal's decision; the fix is in the trail read.
- New journal entry: the (i) "Debit and credit, in plain words" expands in place and redraws the dialog; it should open its own popover like the other (i) icons (the Principal, on the POLY-222 walk).
- Two separate amount parsers exist (architect's build-review advisory 2); fold into one.
- The 390 px wrap pin's check that a signed amount in the dialog subtitle stays on one line has never been shown red (it holds without its rule).
- The original's "Imported from" line on a grouped original shows the count and signed total (V1 form (b)); showing the original's description is cleared by seceng (seceng-conditions.md §10 @ 4c53f25f) if wanted.
- The drawn inactive pre-filled category state had no test before it was removed.

### @team-lead — 2026-12-14

**Decided by the Principal, 2026-12-14 ("viewer question: show it"):** a viewer sees the tax treatment in an entry's trail, as a manager does (design check F4 on POLY-222). Viewers already see it under each row's category on the Posted page, so the trail was the odd one out. Scope here: the trail read returns the treatment to viewers; seceng confirms at this issue's ruling that no other field rides along, and the permission matrix note is updated if it names the field.

### @team-lead — 2026-12-15

From ux-designer's POLY-223 design check (2026-12-15), pre-existing: on the Posted list a grouped entry's tag lacks its account number and repeats the category. Take it with this issue's Posted fixes.

### @team-lead — 2026-12-15

Feature started. Branch: `feature/poly-218-poly-211-follow-ups`. Tier: Light. First step is the builder's inventory of every item here against the tree (met / build now / needs a decision / stays filed) in `process/cairn/reviews/POLY-218/inventory.md`; the lead sizes the loop from it. The viewer's tax treatment in a trail is the Principal's decision and is not built until answered.

### @team-lead — 2026-12-15

Lead's decisions on the inventory @ 7bf943b9 (2026-12-15):
- C7 (toast over the last row at 1440): closed, no change; the designer marked it acceptable while transient.
- C17 (grouped original's "Imported from"): keep today's form (count and signed total).
- C19 repeat: keep the category on each row; the account number is built with C6.
- B8: the one SECURITY reference (§3.2.9) is fixed here too; seceng reads that line's diff, the architect reads ARCH's.
- Stays filed, to move at the close: C13 with C6v (viewer's tax treatment in the trail; the Principal answered "show it" on 2026-12-14) goes to POLY-206, which has seceng as reviewer; C11 and C15 go to POLY-189; C12 is a note only.

### @team-lead — 2026-12-15

Owner reads on the doc changes, each read-only against the branch: architect pass (counted the 17 items of ARCH §3.2; every changed and untouched §3.2.n reference is right, G2 and G6 included; only section numbers changed); seceng pass (A-23 → §3.2.13 is the hash chain and is SECURITY's only such reference); ux-designer pass on the two ruled drawing fixes, with two notes the builder then fixed (Correct entry footer on the corrected and manual entries' popovers; a stale placeholder) and one more stale General Ledger footer the builder found and removed (d87dc686).

Lead: read the 28 screenshots; the phone picker shot was retaken on 7c974890 after the label fix. `cairn gate --head 7c974890` reports the five POLY-227 files that came in with the merge of main; nothing else outside docs and tracker changed since the builder's whole e2e run, so the PR's CI is the gate for the merged tree. One e2e failure in that run, custodial-create.spec.ts:270, is on a page this loop does not touch; watched in CI.

PR opened: https://github.com/richmosko/polycarpic/pull/243. Awaiting CI.

### @team-lead — 2026-12-15

CI green on e7077903 (run on the tree merged with main). Merging via PR #243. Closing.
