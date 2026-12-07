# Flow: Multi-factor authentication and step-up

**Story (PRD §5, access):** As anyone who shares an entity, viewers included, I want my sign-in to need more than a password, so that a stolen password alone can never read the books, export, purge, link a bank or let someone in.

```mermaid
flowchart TD
  invite([Invitee accepts, no\nmulti-factor authentication yet]) --> waiting[Accepted; waits unseated,\nnamed on the waiting page] --> gate
  shared([Member of a shared entity,\nno multi-factor authentication]) --> page[Own Person works;\na count of locked entities]
  page --> gate
  signin([Sign in]) -- "Sign in with\na passkey" --> known
  signin -- "password, or\nGoogle / GitHub" --> ask[Code, or a passkey]
  ask --> known([Signed in; the device asks\nnothing more until the session ends])
  known -- "no passkey used\nthis sign-in" --> offer[Offer: a passkey\non this device]
  known -- "a day without use,\nor 30 days" --> ended([Signed out:\nSign in says why])
  ask -- "10 wrong codes" --> paused[Codes paused 15 min,\ndoubling up to 24 h;\na passkey still works]
  paused -- "pause ends" --> ask
  risky([Export, purge, grant access,\nchange a role, remove a member,\nlink a bank, answer a request]) --> fresh{Checked in the\nlast 5 minutes?}
  fresh -- yes --> go([Action runs])
  fresh -- no --> stepup[Confirm it's you:\npassword and code, or a passkey]
  stepup --> go
  first([No multi-factor authentication yet:\ncreate an entity, share\nthe own Person, or a step-up action]) --> gate[Set up multi-factor authentication first:\npassword]
  settings([Settings: Set up multi-factor\nauthentication, none yet]) --> gate
  gate --> mail[Check your email:\nthe code sent to the\naccount address]
  mail -- "wrong or expired:\nresend" --> mail
  mail -- "reset pending" --> readout[The code read out\non the operator's call]
  readout --> setup
  mail --> setup[A passkey, no codes;\nor the app, then\nten backup codes]
  gate -- cancel --> none([Nothing changes])
  mail -- cancel --> none
  setup -- cancel --> none
  setup -- "create, share, or a step-up\naction: the set-up is the check" --> go
  setup -- "an accepted\ninvitation or offer" --> active([Seated, or the\noffered role in force])
  setup -- "from Settings" --> on([Multi-factor authentication\non; an email confirms it])
  setup -- "entities were locked" --> unlocked([Locked entities open\nin place, no reload])
  lost([Every method lost]) --> reset[The operator resets\nthe multi-factor authentication on the box]
  reset --> held[Set-up page: every other\npage sends you here]
  held --> gate
```

**Notes**
- **Required for every shared account.** Anyone with any role on an entity that is not their own unshared Person, viewers included, needs multi-factor authentication; so does anyone whose multi-factor authentication an operator has reset. The owner role on a user's own Person is exempt while that Person has no other member and no live invitation. Signing up or in with Google or GitHub exempts no one, because the app cannot see the provider's own second factor.
- **Two methods, then backup codes.** The choice is two radio cards, Passkey first (Face ID, fingerprint or the device PIN; then the device's prompt) and Authenticator app (a QR code, the key typed out, and a 6-digit check). A security key is a passkey and needs a PIN of its own; the passkey step says so. Ten single-use backup codes follow the authenticator app, shown once, with Copy all, Download and a required "I have saved these" check; a passkey comes with none, and the dialog says to add an authenticator app to get them. Outside Sign up, set-up is one dialog (`second-step-dialog.html`), opened from Settings, from a message on Entities, or by the action that needs it, over a page that keeps working.
- **More access is always an offer.** An owner never raises a member directly: a higher role is offered, and the member accepts it with Confirm it's you (DESIGN 5.17). A member without multi-factor authentication who accepts keeps their current role until set-up is done. The database still refuses a direct raise for a member without it, as a backstop.
- **The first method is anchored on the email.** Setting up a user's first method takes the password and a code sent to the account's email, so a stolen password alone cannot choose the factor. Sign up asks for it too. A first-method email follows the set-up once the server can send email.
- **Set up multi-factor authentication first.** A user with no multi-factor authentication whose only role is owner of their own unshared Person signs in and views freely. Creating a Trust, Business, Household or Holding, the first invite to their own Person, and any step-up action (export, purge, granting access, linking a bank) open one interstitial instead: "Set up multi-factor authentication first", a subtitle naming the action, then three steps. **1. Your password.** **2. Check your email:** "We sent a code to <masked email>. This confirms it's really you before multi-factor authentication is first set up.", the 6-digit code, and "Didn't get it? Check spam, or send a new code."; a wrong or expired code is refused inline. **3.** The set-up dialog's method step (the two method cards; for the app, the QR code and 6-digit check), **Turn on and continue**, the backup codes, and the action continues. The set-up counts as the fresh check, so a step-up action runs without Confirm it's you. Cancel at any step changes nothing. Settings → **Set up multi-factor authentication** and a reset after the operator clears every method use the same three steps. Shown on `entities.html` (Create entity, reference).
- **An accepted invitation waits for multi-factor authentication.** A person of any role who accepts without multi-factor authentication is not seated: Accept opens set-up, and finishing it seats them. Leaving set-up leaves the invitation accepted and waiting, named on `/passkey-offer#invitation-waiting` and the dashboard banner (entity, inviter and role only), each with Decline (DESIGN 5.11, 5.17).
- **Locked entities.** A user with no multi-factor authentication who holds any role on a shared entity, with no operator reset pending, uses their own Person as usual, and no page redirects. Every shared entity, a shared own Person included, is locked until they set it up; web learns only how many, so the selector and Entities show one locked item with the count and the set-up prompt, a user with nothing usable sees the set-up prompt, and a locked id in a URL answers as an id the user never held. Done in the set-up dialog opens them in place. Words and states: `../index.html` flow 5.11, Locked entities; screen `entities-locked.html`.
- **The set-up page, while an operator reset is pending.** The user lands on `/settings/second-step?setup=1` after any sign-in, every other page sends them back there, and no entity opens, their own Person included; the selector shows their Person's name, disabled. Screen `second-step-required.html`.
- **The steps, in order.** The password typed again (an account with no password types nothing: a sign-in in the last 5 minutes is the check); the mailed code (a failed send has its own line); the code the operator reads out on the call, only while a reset is pending; then the method. Exact strings in DESIGN 5.11 and `design-system-spec.md`.
- **Asked at every new sign-in.** A passkey sign-in is the whole sign-in (flow 5.16). After the password (or an OAuth provider), every new sign-in goes to `/sign-in/second-step` for the code, with **Use a passkey instead** and **Use a backup code** below (`sign-in-second-step.html`). A signed-in browser asks nothing more until its session ends; there is no remember-this-device control.
- **Codes pause after 10 wrong tries.** Ten wrong codes across sign-ins pause codes and backup codes for 15 minutes, then 30, 60 and so on up to 24 hours; only a correct code resets the doubling. The page says one of three rough bands ("in under an hour", "in a few hours", "within a day"), never a clock time or the tries left, and always offers a passkey, which still works. While paused, the authenticator app cannot be removed in Settings. A held sign-in also ends after 10 minutes or 5 wrong codes, back to Sign in.
- **Step-up before risky actions.** Export, purge, granting access or changing a role, linking or unlinking a bank, answering a co-owner request, forcing a removal, transferring the founder role, deleting the account, and removing a second-step method each open **Confirm it's you** for a user with multi-factor authentication, unless the user was checked in the last 5 minutes: password and code, or a passkey. A user without a password (Google or GitHub only) is sent to that provider to sign in again, then asked for the code. The dialog names the action ("Exporting Mosko (Person) needs a fresh check") and says it won't ask again for 5 minutes.
- **Settings → Sign-in and multi-factor authentication** lists each method with the date it was added and **Remove**, **Add passkey**, the backup codes with **Make new codes** (each needs a fresh check), and **Change password**. While the user holds any role on an entity other than their own unshared Person, the last method has no Remove, and its line says why (`settings.html#last-method`).
- **Lockout.** "Lost every method? The person who runs this instance can reset your multi-factor authentication." There is no in-app recovery: the operator's audited reset on the box is the path.
