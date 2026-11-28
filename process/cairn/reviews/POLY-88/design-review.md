# POLY-88 design review: built pages against DESIGN

Build reviewed: 6366f376 (`apps/web/src/routes/{sign-in,sign-up}/+page.svelte`, `apps/web/src/lib/auth/*`). Contract: DESIGN flow 5.15 at this commit. Evidence: the Svelte source, and the screenshots in frontend-lead-88's `temp/screens-88/` (29) and `scratchpad/shots/` (120, desktop, 960, narrow; light and dark).

Severity: **high**, wrong behaviour or a false statement to the user; **follow-up**, ruled out of this loop; **medium**, visibly off the design, or a wrong announcement; **low**, a gap a sighted mouse user does not meet.

| # | State | Result | Severity |
|---|---|---|---|
| 1 | Login: default, in-flight, password refused, no providers, `.local` | Matches: copy word for word, button order, `aria-busy` / `aria-disabled`, refused line under the password with `aria-describedby`. | — |
| 2 | Login: provider-error, timeout | Copy matches; the note takes focus. Ring: see 6. | — |
| 3 | Login: any provider button | **Not a build defect; follow-up.** A provider sign-in lands on "/" whatever page it started from: ruling R3 (f4874182) fixes `callbackURL` to "/", seceng-88 accepted it @ e91bd480, and carrying the return page through the provider round trip is follow-up 3 (POLY-M2; POLY-88.md @ a45d5f75). DESIGN 5.15 now says so, and the Sign in again note tells the user to come back to Settings (row 9). | follow-up |
| 4 | Sign up: default (held), manual, wrong-code, in-flight, provider-error, no providers, `.local` | Copy, held line ("Invitation from your link · Checked when you create your account."), Name field, 12 to 128, code field help and error: all match. | — |
| 5 | Sign up and Login, whenever the form is taller than the pane (Sign up default, every refusal, narrow) | **Defect.** The title sits right under the logo with about 8px between them. `.auth-form-inner { margin: auto 0 }` centres it but sets no minimum, so the gap goes to zero. DESIGN keeps at least 24px. Fix: `padding-top: 24px` on `.auth-form-inner`. | medium |
| 6 | Sign up invite-only (h1), address (note); Login provider-error and timeout; every Settings note | **Defect.** The element focused after a redirect draws a 2px `--ring` outline. It reads as a rendering fault, not as focus on a control. DESIGN: a heading or note focused this way shows no ring. Fix: remove `:focus-visible` outlines from `.auth-title`, `.auth-note` (auth.css 19, 73) and the Settings `note` class, for `tabindex="-1"` targets only. | medium |
| 7 | Sign up: invite-only, address | Copy matches; with no code the button is `aria-disabled` and the help line is its description. | — |
| 8 | Sign up, no providers, no code | **Defect.** Create account is `aria-disabled` with no description: `aria-describedby` is set only when `hasProviders`, and "Enter your invitation code first." is not rendered. Render the help line under the code field in that case and point the button at it. | low |
| 9 | Settings: Sign in again | **Defect.** It renders as `text-destructive`, `role="alert"`, with the text "Sign in again to confirm it's you." DESIGN: an info `.auth-note`, `role="status"`, reading "Linking or unlinking needs a recent sign-in. Sign in again, then come back to Settings to finish." then **Sign in again** as a text button in `--primary`. The second sentence is there because a provider sign-in lands on "/" (row 3). | medium |
| 10 | Settings: unlink dialog | **Defect (DESIGN's own text, fixed here).** "Your password, second step and data stay as they are." is false for a user with no password and no second step. New text: "Your data and your other ways to sign in stay as they are." | medium |
| 11 | Settings: Linked row for a user with no password | **Defect (DESIGN's own text, fixed here).** "You can sign in with Google instead of your password" is false when the Password row reads "None". Without a password: "Linked <date>. You can sign in with Google; the second step is still asked." | low |
| 12 | Settings: link ok, refused, provider, timeout, unlinked, last way in, load failure, Not linked row | Copy matches; status vs alert roles match. Ring on the notes: see 6. | — |
| 13 | Tokens and themes | Only tokens (`auth.css`, Tailwind token classes in ProviderSettings); the Google mark's four brand colours are the one exception, as DESIGN allows. Dark: caution and info notes, `btn-dark` inverted, primary all read as specified. | — |
| 14 | Focus order and names | DOM order follows DESIGN: note, code field, provider buttons in order, divider hidden, fields, submit, links. Marks `aria-hidden`; Unlink buttons named "Unlink Google/GitHub". | — |
| 15 | Narrow (< 760px) | Art pane hidden; padding 24px 16px. Logo gap: see 5. | — |

DESIGN changes made with this review: items 10 and 11 (flow 5.15 and `settings.html`), and item 9's note text with the landing on "/" (row 3). Items 5 and 6 were already in DESIGN @ 3cfa96b0.

## Re-check @ 77b6ccf6 (source)

Rows 5, 6, 8, 9, 10 and 11 are fixed in the source: `.auth-form-inner` has `padding-top: 24px`; `[tabindex="-1"]:focus` and the Settings note class draw no outline; the help line is Create account's description when there are no providers; the Sign in again note is an info note, `role="status"`, with the DESIGN sentence; the unlink dialog and the Linked line read as DESIGN 5.15. Row 3 stays a follow-up. The screenshot check of 77b6ccf6 is still to come.

## Re-check @ 5ffb505f (screenshots)

The 30 refreshed screenshots show rows 5, 6, 8, 9, 10 and 11 as DESIGN 5.15 has them: 24px from the logo to the title at desktop and narrow widths; no ring on the focused h1 or note; "Enter your invitation code first." under the code field when there are no providers; the Sign in again info note; the unlink dialog text; the Linked line with no password. No defect is open. Row 3 stays a follow-up (POLY-M2).
