# POLY-168: password copy for the builder (ux-designer)

Design source: DESIGN 5.15 "Choosing a password" (`docs/DESIGN/index.html#password-rules`), `sign-up.html#common-password`, `settings.html#change-password` and `#change-password-common`, spec § Settings → Sign-in and second step. Use the strings below character for character; the apostrophes are typographic (’). seceng's conditions (`seceng-conditions.md`) govern if they differ.

## Strings

| Key | Text |
|---|---|
| placeholder | `At least 10 characters` |
| help line (under each new-password field) | `Very common passwords aren’t accepted.` |
| too short | `Use at least 10 characters.` |
| too long | `Use at most 128 characters.` |
| on the common list | `That password is too common, so it’s easy to guess. Choose a less common one; a few unrelated words together work well.` |

One message for every list refusal, whatever entry matched. Never echo the password; never show how close it came. Pick the message by the server's error code, never from the server's message text.

## Behaviour on a common-list refusal

- The message goes under the new-password field, `role="alert"`, linked by `aria-describedby`, with `aria-invalid="true"` on the field. While it shows, it takes the help line's place.
- Clear the new-password field(s) and move focus to the first one. Keep name, email and current password.
- Too short and too long use the same placement, but leave the field as typed.

## Where each one goes

1. **`apps/web/src/routes/sign-up/+page.svelte`**: `placeholder="At least 10 characters"`, `minlength={10}`. Add the help line under the PasswordInput (`id="sign-up-password-help"`), linked by `aria-describedby`. Map too short, too long and the list refusal by code ahead of `SIGN_UP_FAILED`. Today only 429 and `invitation_required` are mapped.
2. **`apps/web/src/routes/sign-in/reset/+page.svelte`**: `PASSWORD_TOO_SHORT` → `Use at least 10 characters.` Add the list code → the common message, and clear both `pw` and `again`. Add `minlength="10" maxlength="128"`, plus the help line under New password. "The two passwords do not match." stays.
3. **Change password, Settings → Sign-in and second step** (`apps/web/src/routes/settings/second-step/+page.svelte`). **This is not built yet:** the panel has no Password row and no dialog. To build it, follow the spec bullet:
   - Row: `Password`, help line `Changing it signs you out everywhere else.`, button `Change password`.
   - Dialog: title `Change password`, subtitle `Changing it signs you out everywhere else.`
   - Fields: `Current password` (current-password), `New password` (new-password, with the placeholder and help line above), `New password again`. Footer: Cancel and `Change password`.
   - Calls `/api/auth/change-password` with `revokeOtherSessions: true`. The route policy refuses the call without it.
   - Refusals:
     - wrong current password: `That password didn’t work. Check it and try again.`
     - mismatch: `The two passwords do not match.` (checked before sending)
     - 429: `Too many attempts. Wait a minute and try again.`
     - too short, too long, on the list: the strings above
   - Done: the dialog closes and the row's help line reads `Password changed. Every other device is signed out.`
4. **Test:** `apps/web/src/auth-pages-137.test.ts` row 17 asserts `Use at least 12 characters.` Move it to 10 and add the list message.
