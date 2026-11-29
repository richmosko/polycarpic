# POLY-168 design review of the built pages (ux-designer)

Built pages at 86bb2707: `sign-up/+page.svelte`, `sign-in/reset/+page.svelte`, `lib/auth/messages.ts`. The 14 qa-168 screenshots (1280 and 390) were checked against DESIGN 5.15 Choosing a password, `sign-up.html#common-password` and `ux-copy-handoff.md`.

**Verdict:** no build defect blocks this loop. Every string matches the hand-off exactly, typographic apostrophes included. Each refusal line is picked by the server's error code. The too-common refusal clears the field(s) and focuses the first one; too short leaves the field as typed. The error line takes the help line's place, with `aria-invalid` and `aria-describedby` wired on both pages.

| # | Page | Finding | Severity | Kind |
|---|---|---|---|---|
| 1 | Reset | The refusal line is plain dark text, and the field gets no red border with `aria-invalid`. On sign-up the line is red with a red border. Screen readers still announce it (`role="alert"`, `aria-describedby`), so nobody is blocked; only the visual cue is weaker. The rest of the page is unstyled too (wordmark as text, the "do not match", "too many tries" and "could not change" lines in the same plain style). | Low | Out of scope here, already tracked: the bare auth pages `/sign-in/forgot`, `/sign-in/reset` and `/sign-in/cancel-method` shipped undesigned and are restyled under **POLY-139**. Restyle this line with the rest of the page there; adding styles to one line now would leave the page inconsistent. |
| 2 | Reset | The new-password field has no placeholder. | None | Matches DESIGN: 5.14 and 5.15 give the reset page the help line, not a placeholder. qa was right to drop the stricter assertion. POLY-139 may add one when it restyles the page. |
| 3 | Reset | The too-many-tries line reads "Too many tries. Wait a minute and try again.", while sign-up and sign-in use "Too many attempts. Wait a minute and try again." (`TOO_MANY`). | Low | Out of scope: the wording dates from POLY-137 and this loop did not touch it. Fold it into **POLY-139** (use `TOO_MANY`). |
| 4 | Sign-up | On the too-common state, the focused field shows the focus ring over the red invalid border, as in `sign-up.html#common-password`. | None | Matches the design. |
| 5 | Both, phone 390 | The two-line refusal wraps cleanly and pushes nothing off screen. On sign-up the help line comes back after the next submit clears the refusal. | None | Matches the design. |

There is no DESIGN text defect and no change to DESIGN.
