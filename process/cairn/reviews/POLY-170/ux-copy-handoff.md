# POLY-170 — busy answer: copy and placement for the build

Source of truth: `docs/DESIGN/index.html` § 5.15, `#server-busy` (screens `login.html#busy`, `sign-up.html#busy`, `settings.html#step-up-busy`).

## The string (one, everywhere)

Add to `apps/web/src/lib/auth/messages.ts` and import it everywhere below; no page carries its own copy:

```ts
export const SERVER_BUSY = 'The server is busy right now. Wait a few seconds and try again.';
```

Never the service's message; never the `Retry-After` value. Distinct from `TOO_MANY` (that one is this person's attempts, a minute; this one is everyone, seconds).

## How a page knows

The busy answer is HTTP 503 with the busy code the ruling names (call it `<BUSY>`). A page checks it **before** any other branch.

- Sign in, Sign up, Choose a new password: any 503 → busy (none of these has another 503).
- `SecondStepSetup.svelte` `send-code`: 503 today means mail not configured (`step = 'no-mail'`). Check `status === 503 && code === <BUSY>` first, so a busy answer never shows "no mail".
- `ConfirmItsYou.svelte`, `PanelAction.svelte`, the other `SecondStepSetup` calls: `status === 503 && code === <BUSY>`.

## Per file

| File | Where the line goes | What was typed | Button |
|---|---|---|---|
| `apps/web/src/routes/sign-in/+page.svelte` | a new `<div class="auth-note" id="sign-in-busy" role="status">` with `<Icon name="clock" class="size-3.5" />` directly **under** the Sign in button, not in `#sign-in-error`; the password field's `aria-describedby` stays unset | email and password kept | `aria-disabled` 3 s, `aria-describedby="sign-in-busy"` |
| `apps/web/src/routes/sign-up/+page.svelte` | the same note under Create account (`id="sign-up-busy"`); not in `passwordError` | name, email, password, code kept (do not clear `code` on a busy answer) | same, 3 s |
| `apps/web/src/routes/sign-in/reset/+page.svelte` | the page's existing message line (`<p role="status" class="text-sm">` in place of the `role="alert"` one) | both fields kept | `disabled` 3 s (the page's existing idiom) |
| `apps/web/src/lib/second-step/ConfirmItsYou.svelte` | its message slot above the fields, as the info note (`role="status"`, clock icon, no warning tint) | password and code cleared as today (S5), focus to password; the challenge is kept, no `renew()` | `aria-disabled` 3 s |
| `apps/web/src/lib/second-step/SecondStepSetup.svelte` (send-code, enable, generate-backup-codes) | its `error` slot, `role="status"` | password already cleared after each request; keep that | 3 s |
| `apps/web/src/lib/second-step/PanelAction.svelte` (two-factor/disable) | its error slot, `role="status"` | password cleared as today | 3 s |

"3 s" = keep the existing `busy` flag set for 3000 ms after the busy answer, then release; the line stays until the next submit. No countdown, no spinner. While a request waits in the queue the button's usual pending state is all that shows.

CSS: `apps/web/src/lib/auth/auth.css` needs the note's spacing under the submit, as in `docs/DESIGN/screen.css`: `.auth-submit + .auth-note { margin: 12px 0 4px; }`.

## Tests should pin

- the exact string above on each surface for a 503 busy answer;
- `send-code` 503 with `<BUSY>` shows the busy line, not the no-mail step;
- sign-in: the password field has no `aria-invalid` and is not described by the busy line;
- sign-in/sign-up/reset: typed values unchanged after the busy answer.

## Open for the ruling

- The busy code's name (`<BUSY>`).
- Choose a new password: the busy answer must leave the reset token usable; if the token is spent before the hash is refused, the page would wrongly invite a retry. Needs the backend to confirm the order. The same holds for Sign up's invitation: a busy answer must not spend it.
