---
kind: hand-off
for: frontend-lead, backend-lead, qa-engineer (POLY-169)
---
# "Second step" → "multi-factor authentication": string inventory

Rule (DECISIONS 2026-11-30; DESIGN 5.11 "The name"): spell out "multi-factor authentication". "MFA" appears only in the Settings label "Multi-factor authentication (MFA)". The gloss "a quick check that it's really you, usually Face ID or your fingerprint" goes where a person first meets the term. No wording may imply a passkey user has a second thing to do. Routes, anchors, file names, component names, codes and test ids are unchanged.

DESIGN source of truth after this pass: the styled screens below and DESIGN 5.11/5.16 and the spec. Where a string here differs from DESIGN, DESIGN wins.

## A. Screen strings (DESIGN styled screens) — frontend

| Screen | Old | New |
|---|---|---|
| Set-up dialog, title | Set up a second step | Set up multi-factor authentication |
| Set-up dialog, title when an action opened it | Set up a second step first | Set up multi-factor authentication first |
| Set-up dialog, subtitle | A second step is a quick check that it's really you, each time you sign in. It keeps someone who learns your password away from your books. Everyone who shares an entity with others needs one. (earlier code: "A second step keeps a stolen password from reaching your books. Owners and managers of shared entities need one.") | Multi-factor authentication is a quick check that it's really you each time you sign in, usually Face ID or your fingerprint. It keeps someone who learns your password away from your books. Everyone who shares an entity with others needs it. |
| Set-up dialog, emailed-code step | … This confirms it's really you before your first second step is set up. | … This confirms it's really you before multi-factor authentication is first set up. |
| Set-up dialog, method step heading | Step 3 of 3 · Choose your second step | Step 3 of 3 · Choose your method |
| Set-up dialog, radiogroup aria-label | Second step method | Multi-factor authentication method |
| Set-up dialog, app submit | Turn on second step | Turn on multi-factor authentication |
| Set-up dialog, no mail | Codes can't be sent from this server yet, so a second step can't be set up. Ask the person who runs Polycarpic. | Codes can't be sent from this server yet, so multi-factor authentication can't be set up. Ask the person who runs Polycarpic. |
| Set-up dialog, done (app) | Your second step is on. From now on every new sign-in asks for it after your password. | Multi-factor authentication is on. From now on, every new sign-in asks for a code from your app. |
| Set-up dialog, reset (two codes) | Your second step was reset by the person who runs Polycarpic, so this needs two codes: … | Your multi-factor authentication was reset by the person who runs Polycarpic, so this needs two codes: … |
| Set-up dialog, read-out help | … Only the person who reset your second step reads it to you … | … Only the person who reset your multi-factor authentication reads it to you … |
| Set-up dialog, read-out error + help | … ask them to reset your second step again. | … ask them to reset your multi-factor authentication again. |
| Code: `SecondStepSetup.svelte` line 159 | For your safety, sign in again before setting up a second step. | For your safety, sign in again before setting up multi-factor authentication. |
| Set-up page (`/settings/second-step`), card title | Sign-in and second step | Sign-in and multi-factor authentication |
| Set-up page, row label | Second step | Multi-factor authentication (MFA) |
| Set-up page, button | Set up second step | Set up multi-factor authentication |
| Set-up page, banner | (code: "You own or manage an entity shared with others, so your account needs a second step …") | **One more step before anything opens.** Your account shares an entity with others, so it needs multi-factor authentication: a quick check that it's really you each time you sign in, usually Face ID or your fingerprint. It keeps someone who learns your password away from the books shared with you. It takes about two minutes. |
| Set-up page, reset banner | **Your second step was reset.** To set up a new one you need … | **Your multi-factor authentication was reset.** To set up a new one you need … |
| Set-up page, dialog subtitle | Your account needs a second step before you can go on. | Your account needs multi-factor authentication before you can go on. |
| Invitation waiting page (`/passkey-offer`) | Set up a second step to open it. It's a quick check … | Set up multi-factor authentication to open it. It's a quick check that it's really you each time you sign in, usually Face ID or your fingerprint. |
| Invitation waiting page, button | Set up a passkey | Set up multi-factor authentication |
| Passkey offer (`#offer`), body | It also becomes your second step, the check that keeps … | It also turns on multi-factor authentication, the check that keeps … |
| Dashboard banner (invitation waiting) | … Set up a second step to open it: a quick check … / button Set up a passkey | … Set up multi-factor authentication to open it: a quick check that it's really you, usually Face ID or your fingerprint. / button Set up multi-factor authentication |
| Sign up, line under the choices | Whichever you choose, you then set up a quick check that it's really you, … | Whichever you choose, you then set up multi-factor authentication: a quick check that it's really you, usually Face ID or your fingerprint. What's been shared with you appears once it's done. ("Then you set up multi-factor authentication: …" on one-way and provider-refusal states) |
| Sign in, `.local` and no-provider notes; code `NoProviders.svelte` | … Sign in with a passkey, or with your email, password and second step. | … Sign in with a passkey, or with your email, password and multi-factor authentication. |
| Sign in, second step (`/sign-in/second-step`), title | Second step | Multi-factor authentication |
| Sign in, second step, lockout line (×3 in code) | Lost every method? The person who runs this instance can reset your second step. | Lost every method? The person who runs this instance can reset your multi-factor authentication. |
| Sign in, second step, backup code subtitle | Enter one of the ten codes you saved when you set up your second step. Each works once. | Enter one of the ten codes you saved when you set up multi-factor authentication. Each works once. |
| Settings, card title (and every "Settings, Sign-in and second step" reference, incl. `cancel-method` page) | Sign-in and second step | Sign-in and multi-factor authentication |
| Settings, row label | Second step | Multi-factor authentication (MFA) |
| Settings, button (and Entities message button) | Set up second step | Set up multi-factor authentication |
| Settings, off help | Off. You need one before you share an entity or join one shared with you. (code: "Off. Set one up to own or manage a shared entity.") | Off. You need it before you share an entity or join one shared with you. |
| Settings, last method help | … Your only second step, so it can't be removed while you share an entity with others. Add another method first. | … Your only multi-factor authentication method, so it can't be removed while you share an entity with others. Add another method first. |
| Settings, export help | Every account, entry, lot and attachment, in one file. Asks for your second step. | … Asks for multi-factor authentication. |
| Settings, provider linked line; code `ProviderSettings.svelte` 149 | … the second step is still asked. | … multi-factor authentication is still asked for. |
| Settings, delete-account transfer help | Only a member with a second step can take it over. | Only a member with multi-factor authentication set up can take it over. |
| Settings, transfer option | Lee Mosko · Viewer · needs a second step | Lee Mosko · Viewer · needs multi-factor authentication |
| Settings, delete-account check | It asks for your second step, or, without one, your password … | It asks for multi-factor authentication, or, without it, your password … |
| Settings, delete without MFA subtitle | Deleting your account needs a fresh check. You have no second step, so we use your password and your email. | … You haven't set up multi-factor authentication, so we use your password and your email. |
| Settings, delete without MFA line | No second step is set up. | Multi-factor authentication isn't set up. |
| Entities, message; code `entities/+page.svelte` 11 | Shared entities need a second step. Set one up to create … | Shared entities need multi-factor authentication. Set it up to create … |
| Entities, interstitial subtitle | … Owners confirm sign-ins with a second step, so a stolen password alone can't reach the books. | … Owners confirm sign-ins with multi-factor authentication, so … |
| Entities, raise notice | You are now a manager of The Moskos. Set up a second sign-in step to start; until then you keep viewer access. | … Set up multi-factor authentication to start; until then you keep viewer access. |
| Entities, members badge | Waiting for second step | Waiting for multi-factor authentication |
| Entities, members sub-line | Viewer access until they set up a second step · … | Viewer access until they set up multi-factor authentication · … |
| Entities, confirmations (force removal, transfer, cancel raise) | You confirm with your second step. | You confirm with multi-factor authentication. |
| Entities, cancel raise | The raise has waited for Lee Mosko's second step since Nov 7. | The raise has waited since Nov 7 for Lee Mosko to set up multi-factor authentication. |
| Entities, invite dialog | Everyone you invite, viewers included, joins once they have set up a second step; … | Everyone you invite, viewers included, joins once they have set up multi-factor authentication; … |

## B. Emails and CLI — backend (`packages/mail/src/templates.ts`, `apps/worker/src/cli/user-reset-mfa.ts`)

Proposed wording; the same rule applies. Subjects are unchanged unless listed.

| Where | Old | New |
|---|---|---|
| confirmation code, text | … to set up a second step for signing in to your polycarpic account. | … to set up multi-factor authentication on your polycarpic account. |
| method added (held), text | {method} was added as a second step for signing in to your polycarpic account on … | {method} was added for multi-factor authentication on your polycarpic account on … |
| method added (held), tail | … remove it under Settings, Sign-in and second step, … | … remove it under Settings, Sign-in and multi-factor authentication, … |
| first method added, text | … as a second step for signing in … It is your first second step, so it works now. … ask your operator to reset your second step. | … for multi-factor authentication on your polycarpic account on … It is your first method, so it works now. … ask your operator to reset your multi-factor authentication. |
| method removed, text | {method} was removed from the second step for signing in … | {method} was removed from multi-factor authentication on your polycarpic account … |
| reset, subject | Your second step was reset | Your multi-factor authentication was reset |
| reset, text | The person who runs this polycarpic reset the second step on this account … sign in and set up a new second step. | The person who runs this polycarpic reset multi-factor authentication on this account … sign in and set up multi-factor authentication again. |
| provider linked, text | … remove it under Settings, Sign-in and second step, … | … remove it under Settings, Sign-in and multi-factor authentication, … |
| CLI stdout (operator only) | second step reset; a notice is queued … | multi-factor authentication reset; a notice is queued … (operator-facing; change optional, but R8's test pins this line) |
| Invitation email (not built) | as DESIGN 5.16 | DESIGN 5.16: "After you create your account, Polycarpic asks you to set up multi-factor authentication: a quick check …" |

## C. qa

- Every pinned-string test that asserts one of the old strings above changes with it (e2e and unit). Search the tests for "second step" (case-insensitive) and "Sign-in and second step".
- Not changing: routes (`/sign-in/second-step`, `/settings/second-step`), API codes (`second_step_required`, …), file and component names, `data-testid`s.
- R8's CLI-output test, if the CLI line changes.
