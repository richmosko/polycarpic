# POLY-181 — security review of the design at 92141b0e

Reviewer: seceng-181. Scope: the held sign-in page (`/sign-in/second-step`) and the Settings landing, as drawn in `docs/DESIGN` at `92141b0e` (diff from `698a2110`) and the designer's hand-off sections 3 and 4. Colour tokens are out of scope. Checked against the code on the branch: `packages/auth/src/second-step.ts`, `packages/auth/src/handler.ts` (`heldRedirect`), `apps/web/src/routes/sign-in/+page.svelte`, `apps/web/src/routes/sign-in/second-step/+page.svelte`, `apps/web/src/hooks.server.ts`, `apps/web/src/lib/auth/settings-target.ts`, `apps/web/src/lib/shell/AvatarMenu.svelte`.

## Verdicts

| # | Question | Verdict |
|---|---|---|
| 1 | New first view and its strings | **Accept, with build conditions B1–B4** |
| 2 | One passkey-failure text | **Accept, with build conditions B5–B6** |
| 3 | `?with=` hint and the other method signals | **Acceptable for this loop; goes to POLY-155 as one change. Not a URL-only fix.** |
| 4 | Settings landing and section row | **Accept, with build conditions B7–B10** |

## 1. The first view

Nothing in the drawn layout, wording, focus order or `aria` wiring depends on the account. Both methods are shown to every caller with equal weight; no field takes focus; the tab order is fixed; no string says "your" method; the wrong-code text, lock band and expired view are unchanged. "Face ID, your fingerprint or a PIN" describes passkeys in general, not the account. The old "Use a passkey instead" (which ranked the code first) is gone. This is a strict improvement on R7.

Build conditions:

- **B1.** The page chooses its first view, focus, order and text from nothing but its own state. It reads no URL parameter but `next` (and `next` only for where to go after success). In particular it never reads `with`. Test: load the page with `?with=passkey`, `?with=code` and no parameter; the rendered DOM of the first view is byte-identical across the three (strip nothing but the `next` value).
- **B2.** The passkey prompt never starts on its own: no `navigator.credentials.get` on mount, no conditional mediation (`mediation: 'conditional'`), no `autocomplete="webauthn"` on the code field. Only a click on Use a passkey starts it. Test: mount the page, assert no options request is made.
- **B3.** No `autofocus` on any element of the first view.
- **B4.** The page keeps having no server code (`+page.server.ts` / `+page.ts` absent) — SECURITY C-03 "The held sign-in".

## 2. One passkey-failure text

Confirmed. On this page a passkey is a whole sign-in: `/passkey/generate-authenticate-options` is open and the assertion is not bound to the held account, so no passkey outcome depends on which methods the held account has. One text for every outcome is still right, because the outcomes differ by device and credential state (no credential on this device, refused, timed out, a held key's 403, a 429), and separate texts would tell an onlooker about the device, which is not this page's business.

- **B5.** Every non-success of the passkey path — the browser's refusal or close, a timeout, no credential, any non-2xx from options or verify including 403 and 429 — shows exactly `That passkey didn’t work. Try again, or enter a code.` The one exception kept from today: options answering 401 goes to the expired view, as now. Test: one case per outcome, all equal text.
- **B6.** Passkey and code errors are two separate states. A passkey failure never sets `aria-invalid` on the code field and never fills the code field's message; a code failure never fills the passkey message. Switching method clears both. On the locked view the passkey failure shows the same text under its own button.

## 3. The method signals around the held page

**What differs today, by the account's methods** (all predate POLY-181):

| Signal | Account with an authenticator app (TOTP, with or without passkeys) | Passkey-only account |
|---|---|---|
| GET provider / magic-link redirect | `/sign-in/second-step?with=code` (`handler.ts` `heldRedirect`) | `?with=passkey` (`second-step.ts:47`) |
| POST `/sign-in/email` body | `{ twoFactorRedirect: true }` | `{ secondStepRequired: 'passkey' }` |
| URL web's sign-in page builds | `?next=…` | `?with=passkey&next=…` (`sign-in/+page.svelte:112`) |
| Hold cookie | the signed two-factor cookie is set | none |
| A code typed on the held page | "That code didn't work…" (and counts toward the lock) | 401 `INVALID_TWO_FACTOR_COOKIE` → the **expired** view, "Sign in again" |

So the mirror-image fact leaks too: `with=code` / `twoFactorRedirect` / the cookie say the account **has an authenticator app**. An account with TOTP and passkeys is indistinguishable from TOTP-only; the one bit revealed is "has TOTP" vs "passkey only".

**Who sees it and what they already hold.** Only the caller who has just passed the first factor for that account: its password, its email inbox (magic link), or its Google/GitHub account. Nobody else reaches any of these answers. That caller already holds the account's email and its first factor.

**Reach.** The bit tells them whether phishing a TOTP code (a real-time relay page) can work, or whether only a phishing-resistant passkey stands in the way, so they can stop early or pick a target. They gain no factor and no session. They could learn the same bit without these signals by typing one code (the last row), so removing only the URL hint changes nothing. Value is small; R7's intent (the page tells nothing) holds for the page itself and fails only in the transport around it.

**Ruling.** Not in this loop. It goes to POLY-155 as one change, because a URL-only fix (dropping `with` from two redirects and web's sign-in page) removes the visible hint while the body, the cookie and the code-on-passkey-only behaviour still answer the question; it would make SECURITY's text look truer than the system is. The real change, sized for POLY-155:

- the passkey-only hold issues the same signed hold cookie and answers the same `{ twoFactorRedirect: true }` / the same `/sign-in/second-step` redirect with no `with`;
- `/two-factor/verify-totp` and `/verify-backup-code` under a passkey-only hold answer exactly as a wrong code does (and count toward the same lock), never `INVALID_TWO_FACTOR_COOKIE`;
- web's sign-in page builds one URL for both answers.

Cost: `packages/auth` (`second-step.ts`, `handler.ts`, likely a before-hook on the two verify paths), `apps/web/src/routes/sign-in/+page.svelte`; a redeploy of the sign-in service and web. Tests: auth integration for each signal row above (byte-identical bodies, status, `Set-Cookie` names and redirect location for a TOTP account and a passkey-only account), and `apps/web/tests/e2e/second-step-held.spec.ts` spec 5, which today asserts `with=passkey` and must flip to asserting its absence. Shown red on today's code first.

Until then: B1 keeps the page from ever turning the hint into a visible difference.

## 4. Settings landing

Checked against the gate: `hooks.server.ts` exempts exactly `/settings/second-step` and its `__data.json`. A user who must enrol who opens `/settings` (or `/settings/sessions` from the section row) is redirected to `/settings/second-step?setup=1&next=…`; after Finish, `next=/settings` redirects again through `settingsTarget` to the same page. No path is widened, and nothing in the design needs it widened. `settingsTarget` is untouched by the design.

- **B7.** `SETUP_PATHS` stays exactly the two paths. Neither `/settings` nor `/settings/sessions` joins it; no prefix match.
- **B8.** `settingsTarget` is not changed: one fixed target, `link` only when present once with a listed value, every other key dropped. Note: the menu today builds its link with `withEntity(…)`; through `/settings` the entity key is dropped. If the build wants the entity kept, it links the menu straight to `withEntity('/settings/second-step', …)` (the same landing) rather than teaching `settingsTarget` to pass any key through.
- **B9.** `/settings` keeps no `load` beyond the redirect and no actions (405 on POST stays).
- **B10.** The section row is plain links to fixed in-app paths (`href` literals, or `withEntity` of a literal); it carries no `next`, no `link` and nothing taken from the current URL. Removing the in-content `<h1>` changes no `aria` landmark the gate tests read; existing tests that locate the page by its heading are updated, not deleted.

## SECURITY text

No change is required for questions 1, 2 and 4. For question 3, two edits are proposed, **not made** until the lead confirms:

- **§7 Controls, C-03, "The held sign-in."** After "`/sign-in/second-step` has no server code and is the same page for every caller." add: "The answers that lead to it are not yet the same: they show whether the account has an authenticator app (R-NN)."
- **§11 Open Risks**, new row R-NN: Risk — the held sign-in's redirect, sign-in body, hold cookie and the answer to a typed code differ between an account with an authenticator app and a passkey-only one. Why acceptable — seen only by a caller who has passed the first factor, reveals one bit, grants nothing. Compensating control — the page reads no parameter (B1). Re-evaluate by — POLY-155. Approved by — the Principal (a risk acceptance is theirs).

## Build check at 51c36c87

Read: `apps/web/src/routes/sign-in/second-step/+page.svelte` and `held-page-files.test.ts`, `lib/shell/SettingsNav.svelte`, `lib/shell/AvatarMenu.svelte`, `tests/e2e/second-step-held-page.spec.ts` (as rewritten at e559eca5), `tests/e2e/settings-landing.spec.ts`, `src/hooks.server.gate.test.ts` (the exemption case), and the built screenshots `04-held-*`. No suite run. `hooks.server.ts`, `settings-target.ts` and `routes/settings/+page.server.ts` have no diff from 698a2110.

| B | Result | Held by a test |
|---|---|---|
| B1 page reads only `next` | **Met.** `next()` is the only read of `location.search`. | Yes: Tess and Kay, each as sent and with `?with=passkey`, `?with=code` and no hint, compared on body text, first form's HTML, aria tree and title; Kay is compared with Tess. **Gap G1:** the rendering does not record focus or prompt starts, so a page that focused a control or started the prompt only under `?with=passkey` and then fell back to the same view would not be caught. |
| B2 no prompt on its own | **Met.** `usePasskey` runs only from the two buttons' `onclick`; `getCredential` sets no `mediation`. | Yes, on Tess's URL as sent (no `with`): no `/passkey/` request, `credentials.get` count 0, no `autocomplete*=webauthn`. The same check under `?with=` is G1. |
| B3 no autofocus | **Met.** | Yes, as sent: no `[autofocus]`, `activeElement` is BODY. Under `?with=` see G1. |
| B4 no server code | **Met.** | Yes: the directory holds exactly `+page.svelte`. **Note G2:** a `+layout.server.ts` or `+layout.ts` added in `routes/sign-in/` (one level up) would also run for this page and is not caught. Low: that load sees no hold and no handle for the held account. |
| B5 one passkey text; 401 on options is expired | **Met.** Every non-success, a thrown error included, sets `PASSKEY_FAILED`. | Yes: browser refusal; options 400, 403, 429, 500; verify 403, 429; options 401 → "Sign in again". Each fault (another text, or the text on the code field) turns a case red. |
| B6 two error states | **Met.** `pkError` and `error` are separate; a passkey failure never sets `aria-invalid` or the field's `aria-describedby`; every switch clears both; the locked view shows the same text under its own button. | Yes: both orders, the method switch, the locked view (position checked). |
| B7 exemption exactly two paths | **Met** (unchanged). | Yes: `hooks.server.gate.test.ts` R1.3 walks `/settings`, `/settings/sessions`, its `__data.json` and the near-miss spellings. |
| B8 `settingsTarget` unchanged | **Met.** The menu goes straight to `withEntity('/settings/second-step', current)`, the form allowed. | Yes: `/settings?entity=x&next=/evil` → 303 to the bare target; the menu keeps `?entity=`; `settings-target.test.ts` pins `link`. |
| B9 `/settings` bare redirect, no action | **Met.** | Yes: 303 and POST 405. |
| B10 row links fixed, nothing from the URL | **Met.** Literal paths through `withEntity`; `page.data.current` is `resolveEntity` over the user's own entities, so it is a member entity id or null, and `URLSearchParams` encodes it. | Yes: with `link` and `next` in the URL, the hrefs are exactly the literal path plus `?entity=`, or the literal path alone. |

**The lead's ruling on the form** (`withEntity(fixed path, page.data.current)` for the row and the menu): accepted. The path is a literal, so `withEntity`'s origin guard is never relied on, and the one added key is server-resolved, not copied from the request.

**Tests that would pass on the fault they guard:** only G1. Fix, one line in the spec: `render()` also returns `document.activeElement` (tag and id) and, where the init script is present, `window.__gets`. Then the B1 comparisons hold B2 and B3 under every hint too. I recommend it before the merge; it changes no product code. G2 is optional: widen `held-page-files.test.ts` to refuse `+layout*` in `routes/sign-in/`.

**Screens.** The first view, wrong code, passkey failure, backup and locked views match the drawing and the strings. Equal weight here means the same for every caller, which holds. The green Continue is more prominent than the dark passkey button, but that is a design matter, not an R7 one.

**Verdict:** criterion 1 is signed off for security once G1 lands. B1–B10 are met in the code.
