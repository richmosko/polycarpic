# Flow: Home entry — Sign in, Get started, Sign up

**Story (PRD §4.1):** As a visitor arriving at a Polycarpic instance's Home page, I want the two buttons in its top bar to take me somewhere that fits my situation — signing in to an account I have, joining an instance I was invited to, or setting up an instance of my own — so that I never hit a public sign-up form that a self-hosted product cannot honour.

```mermaid
flowchart TD
  home([Visitor on Home]) -- Sign in --> login[Login]
  home -- Get started --> gs{Get started:\ninvited to\nthis instance?}
  invite([Invitation email link]) --> ipage[Invitation page:\nnames nothing\nuntil sign-in]
  ipage -- "I'm new" --> signup
  ipage -- "I have an account" --> login
  login -- "Have an invite?\nCreate your account" --> signup[Sign up:\ninvite code, then account\nGoogle, GitHub\nor email + password]
  login -- "No invite?\nSet up your own instance" --> gs
  login -- "Sign in with\na passkey" --> landed([Dashboard])
  login -- enter login credentials --> known{Has multi-factor\nauthentication?}
  known -- no --> landed
  known -- "yes: code\nor passkey" --> landed
  gs -- "yes: I have an invite" --> signup
  gs -- "no: my own instance" --> walk[Walkthrough, same page:\nrequirements, deploy,\noperator sign-in, invite]
  signup -- "valid invite" --> accept[Invitation page, signed in:\nentity, inviter, role;\nAccept or Decline]
  accept -- "Accept: set up multi-factor\nauthentication, then in" --> invited([Seated: dashboard of\nthe invited entity])
  accept -- Decline --> own([Own Person only])
```

**Notes**
- **No public sign-up.** Every instance is self-hosted and accounts on it come by invitation from an entity owner. The bar's action is therefore "Get started", never "Sign up".
- **Get started is one page, not a modal.** The fork sits on top as two cards ("I have an invite" → Sign up; "I'm setting up my own instance" → the walkthrough directly below), so a self-hosting visitor never leaves the page and the walkthrough has room to grow. *Alternative:* a modal from Home's Get started button holding just the two cards; lighter on Home, but the walkthrough then needs its own page anyway.
- **Login shows the same branch.** Its account line reads "Have an invite? **Create your account**" (to Sign up) and "No invite? **Set up your own instance**" (to Get started).
- **Every sign-in lands on a dashboard.** Account creation also creates the user's own Person entity, so there is no signed-in state without an entity (design-system-spec.md § Entities & membership). Login lands on the last-viewed entity, else that Person entity; the operator's first sign-in after setup lands on the operator's own Person entity. A sign-in that used no passkey goes to `/passkey-offer` first, unless this device chose Not now, and then on to that dashboard. A new account lands on `/passkey-offer` first, in its waiting state when an invitation waits.
- **Sign up is invite-gated.** The code arrives held from an invite link ("Your invitation is ready."), or is pasted; nothing says it is valid before the server checks it, and nothing names the inviter or the entity. The invitation is common to every way of creating the account (Google, GitHub, or name, email and password). Creating the account lands on `/passkey-offer`; the invitee is seated, and sees the invited entity's dashboard, once multi-factor authentication is set up.
- An invalid or used code keeps the visitor on Sign up with an inline error under the field; it never sends them to a dead end.
- **The invitation waits for multi-factor authentication.** Creating the account opens the invitee's own account, with only their own Person; the invitation waits, unseated, until they set up a passkey or an authenticator app, and setting it up seats them. Nothing names the entity, its owners or the inviter before then. Sign up says so before Create account. Choosing Google or GitHub exempts no one. A passkey signs in by itself; a password or provider sign-in asks for the code or a passkey. Flows 5.11 and 5.16.
- **Home box on a `.local` name.** Login and Sign up render no Google or GitHub button and no "or" divider; one line in their place reads "Google and GitHub sign-in are not available on this home box, because it runs on a local network name (polycarpic.local). Sign in with your email, password and multi-factor authentication." (`login.html#local`). On a home box with a real domain, the buttons show as usual.
