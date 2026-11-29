# POLY-170 — design review of the built busy state

Build: origin @ ed46a067. Against DESIGN 5.15 `#server-busy`, `login.html#busy`, `sign-up.html#busy`, `settings.html#step-up-busy`, and the hand-off @ d0d57028. Evidence: the lead's 12 screenshots (6 surfaces × desktop/phone) and the six built files.

## Verdict

Passes. The wording is right on all six surfaces and comes from the one `SERVER_BUSY` constant. Every page checks `503 && AUTH_BUSY` first. The note is the neutral info style with a clock icon, never the error red or the caution tint. Placement is right: under the submit on Sign in and Sign up, the message line on reset, above the fields in all three dialogs. Typed values are kept on the pages and the password is cleared in the dialogs. The submit is held for 3 s (`BUSY_HOLD_MS`) with the note as its description. Nothing points at the password: the field has no `aria-invalid`, and on Sign in and Sign up the note is outside the field's description. Desktop and phone both lay out cleanly; the note wraps to two lines without crowding the button.

## Findings

| # | Surface | Finding | Severity | Kind |
|---|---|---|---|---|
| 1 | `SecondStepSetup.svelte`, `PanelAction.svelte` | After a busy answer the password is cleared, but focus does not return to the field. DESIGN 5.15 says it does, and `ConfirmItsYou.svelte` does it (`pwEl?.focus()`). A keyboard user is left on the held button with an empty field above. Fix: focus the password input after the busy answer, as Confirm it's you does. | Low | Build defect |
| 2 | DESIGN 5.15 `#server-busy` | The text said the line is "shown as the info `.auth-note`" everywhere, then that on Choose a new password it "takes the page's message line". The build follows the hand-off: a plain `text-sm` line, which is right for a bare page (5.14 Messages). The sentence now says so (fixed in this commit, DESIGN 0.23.2). | Low | DESIGN text defect (fixed) |
| 3 | `ConfirmItsYou.svelte`, `PanelAction.svelte`, `SecondStepSetup.svelte` | The dialog note is the same Tailwind class string copied three times rather than one component. It renders the same as `.auth-note` in both screenshots. A shared `BusyNote` would keep the three from drifting. | Info | Build suggestion, optional |
| 4 | Sign up, `.local` home box (`NoProviders.svelte`) | On Create account, the local-name note ends "Sign in with your email, password and second step.", which is Sign in's line. It predates this loop; DESIGN 5.1 gives the `.local` box its own line. | Low | Pre-existing, out of scope; no issue found, for the lead to place under an auth-copy umbrella |

No finding blocks the verdict.
