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
