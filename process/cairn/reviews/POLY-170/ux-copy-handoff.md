# POLY-170 — busy answer: copy and placement for the build

Source of truth: `docs/DESIGN/index.html` § 5.15, `#server-busy` (screens `login.html#busy`, `sign-up.html#busy`, `settings.html#step-up-busy`).

## The string (one, everywhere)

Add to `apps/web/src/lib/auth/messages.ts` and import it everywhere below; no page carries its own copy:

```ts
export const SERVER_BUSY = 'The server is busy right now. Wait a few seconds and try again.';
```

Never the service's message; never the `Retry-After` value. Distinct from `TOO_MANY` (that one is this person's attempts, a minute; this one is everyone, seconds).

## How a page knows

The busy answer is 503 with body code `AUTH_BUSY` (ruling R3). On every surface the first branch is `status === 503 && code === 'AUTH_BUSY'` → `SERVER_BUSY`; never the status alone. A 503 with no code (the client-IP refusal) and send-code's `mailer_unavailable` (no-mail step) keep their own handling.

## Per file

| File | Where the line goes | What was typed | Button |
|---|---|---|---|
| `apps/web/src/routes/sign-in/+page.svelte` | a new `<div class="auth-note" id="sign-in-busy" role="status">` with `<Icon name="clock" class="size-3.5" />` directly **under** the Sign in button, not in `#sign-in-error`; the password field's `aria-describedby` stays unset | email and password kept | `aria-disabled` 3 s, `aria-describedby="sign-in-busy"` |
| `apps/web/src/routes/sign-up/+page.svelte` | the same note under Create account (`id="sign-up-busy"`); not in `passwordError` | name, email, password, code kept (do not clear `code` on a busy answer) | same, 3 s |
| `apps/web/src/routes/sign-in/reset/+page.svelte` | the page's existing message line (`<p role="status" class="text-sm">` in place of the `role="alert"` one) | both fields kept | `disabled` 3 s (the page's existing idiom) |
| `apps/web/src/lib/second-step/ConfirmItsYou.svelte` (reauth, send-code) | its message slot above the fields, as the info note (`role="status"`, clock icon, no warning tint) | password and code cleared as today (S5), focus to password; the challenge is kept, no `renew()` | `aria-disabled` 3 s |
| `apps/web/src/lib/second-step/SecondStepSetup.svelte` (send-code, enable, generate-backup-codes) | above the fields, as the info note (`role="status"`, clock icon, no warning tint), as in Confirm it's you | password already cleared after each request; keep that | 3 s |
| `apps/web/src/lib/second-step/PanelAction.svelte` (two-factor/disable) | above the fields, as the info note (`role="status"`, clock icon, no warning tint) | password cleared as today | 3 s |
| Change password dialog (Settings; not built yet) | above the fields, as the info note | all three password fields cleared, as the dialogs' rule | 3 s |

In every dialog the note takes the message slot above the fields (DESIGN 5.15 `#server-busy`), never a line below them.

"3 s" = keep the existing `busy` flag set for 3000 ms after the busy answer, then release; the line stays until the next submit. No countdown, no spinner. While a request waits in the queue the button's usual pending state is all that shows.

CSS: `apps/web/src/lib/auth/auth.css` needs the note's spacing under the submit, as in `docs/DESIGN/screen.css`: `.auth-submit + .auth-note { margin: 12px 0 4px; }`.

## Tests should pin

- the exact string above on each surface for a 503 busy answer;
- `send-code` 503 `AUTH_BUSY` shows the busy line, not the no-mail step; `mailer_unavailable` still shows no-mail; a 503 with no code shows no busy line;
- sign-in: the password field has no `aria-invalid` and is not described by the busy line;
- sign-in/sign-up/reset: typed values unchanged after the busy answer.

## Retry is safe

seceng H10 / ruling: a busy answer rolls back, so the reset token and the sign-up invitation stay live and a reauth counts no wrong attempt. That is what makes "try again" true.
