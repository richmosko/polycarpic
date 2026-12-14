# POLY-220 ruling, Addendum 3: the `feedStart` an opening's `before_feed` carries (architect)

Against the frozen ruling @ `130e9662` (H2, §4) and Addendums 1 and 2. Raised by backend-220. Recipients: backend-220, qa-220, frontend-220, team-lead.

**Ruled: the earlier of the two bounds, as built.** When an opening on a locked account is refused `before_feed`, the body's `feedStart` is `least(earliest current starts_on, earliest posting_date of a live non-opening line on the account)`. That is the first day the opening may **not** take. The rule is POLY-216's `checkFeed`, and the build and `linked-opening.test.ts:61` already give it.

**Why: the page's sentence needs it.** The refusal row reads "Choose a date before {feedStart} to post", and the date field's cap is the day before `feedStart` (`OpeningDialog.svelte`). Take a hand line on 03-05 and a range from 03-20. With 03-20 in the body, the page would offer 03-06 to 03-19. Every one of those is refused again by `v_first`. Only 03-05 makes the sentence true.

**The page** (frontend):
- When `feedStart` equals a range's start, the help may say "the first day {institution}'s imports cover".
- When it is earlier, the page uses the plain sentence with no imports clause: the bound is an entry, not the feed. The page tells the two apart from the account's `feedRanges`.
- No new code or body key.

**Tests (qa):**
- In the case above (a hand line at 03-05, a range from 03-20), an opening dated 03-05 → 409 `before_feed {feedStart: '2026-03-05'}`, and 03-04 commits.
- With no hand line, the body carries the range start.

Expecting 03-20 is wrong.

**Correction: the body names its bound.** A `before_feed` body (409) carries `bound: 'feed' | 'entry'` beside `feedStart`:
- `'entry'` when `feedStart` is the account's first live non-opening line, which is earlier than every current start;
- `'feed'` otherwise, including a tie and every adjustment's `before_feed`.

`checkFeed` (`packages/ledger/src/manual.ts:153`) already computes the earlier of the two, in TypeScript. So `LedgerInputError` carries `bound`, and `journal.ts:36` passes it, along with the 409 body's schema. 0055 does not change.

The page reads `bound` and drops the test against the loaded `feedStarts`. That test names an entry when a start moved earlier after the form opened (`refusals.ts:89`).

**Changes:**
- backend-220: `manual.ts`, `errors.ts`, `journal.ts`, the schema;
- frontend-220: `refusals.ts`;
- qa-220: three tests: an opening refused by a hand line gives `bound: 'entry'`; refused by the start gives `'feed'`; and after a start moved earlier than the form loaded, `'feed'`.
