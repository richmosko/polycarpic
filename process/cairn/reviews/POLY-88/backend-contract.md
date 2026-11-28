# POLY-88: the HTTP contract the web pages call (backend-lead-88)

Ruling R3, R4, R5, R11. All paths are under `/api/auth`. Every answer is `cache-control: no-store`. POSTs are same-origin JSON.

## `config.providers` (web)
`loadConfig('web').providers` is `readonly ('google' | 'github')[]` from `@poly/config` (type `ProviderId`): the providers that are on, in that
order; empty when both are off. Web reads no client secret. In private-CA mode it is empty (a configured provider there refuses start).

## `POST /sign-in/social`
Body: exactly `{ "provider": "google" | "github", "invitationToken"?: "<43 characters>" }`. Omit `invitationToken` on Sign in; never send `""`
or `null` (both are 403). Send no other key (no `callbackURL`): the service sets the redirect targets.

| Status | Body | Meaning |
|---|---|---|
| 200 | `{ "url": "<authorize URL>", "redirect": true }` | `location.assign(url)`. The answer also sets the state cookie. |
| 400 | `{ "code": "body_refused", "message": "body_refused" }` | a key outside the closed body |
| 403 | `{ "code": "invitation_required", "message": "invitation_required" }` | the code is not canonical (DESIGN `#wrong-code`) |
| 404 | `{ "message": "Not found" }` | the provider is off |
| 429 | library body | 5 a minute per IP |

## `POST /link-social` (signed in, step-up)
Body: exactly `{ "provider": "google" | "github" }`. 200 as above. 400 `body_refused`, 401 no session, the usual step-up refusal
(as `/unlink-account` answers it today), 404 provider off, 429.

Step-up for `/link-social` and `/unlink-account`: a recent Confirm it's you, or, for a user with no second step, a sign-in under 5 minutes
old. The refusal is the same 403 `{ "code": "step_up_required" }`. `/unlink-account` is also limited to 5 a minute per IP (429).

## `mySecondStep(handle)` (`@poly/auth/web`)
`secondStep.email` is new: the caller's own address, for Settings' provider rows. Only `/settings/second-step`'s page data carries it.

## `GET /callback/<provider>`: where the browser lands
| Outcome | Location |
|---|---|
| signed in, existing user | `/` |
| new user | `/settings/second-step?setup=1` |
| held, authenticator app | `/sign-in/second-step?with=code` |
| held, passkey only | `/sign-in/second-step?with=passkey` (the magic-link path too) |
| link succeeded | `/settings?link=ok` |
| link failures | `/settings?link=refused`, `?link=provider`, `?link=timeout` |
| live code, wrong or unverified address | `/sign-up?error=address&provider=<p>` |
| every other address or invitation refusal | `/sign-up?error=invite_only&provider=<p>` (also from Sign in) |
| provider error | `/sign-in?error=provider&provider=<p>`, or `/sign-up?…` when started with a code |
| 10 s deadline | `/sign-in?error=timeout&provider=<p>`, or `/sign-up?…` |

An unknown `error`, `provider` or `link` value renders the plain page; never echo the query. A 429 on the callback stays a 429.

## Settings rows
- `GET /list-accounts` -> 200 `[{ "id", "providerId", "accountId", "userId", "createdAt", "updatedAt", "scopes": [] }]`;
  `providerId` is `credential`, `google` or `github`. No token field.
- `POST /unlink-account` (step-up), body `{ "accountId": "<the row's id>" }` (1.7.18 takes the row `id`, not `accountId` of the row) -> 200
  `{ "status": true }`. The last account: 400 `{ "code": "FAILED_TO_UNLINK_LAST_ACCOUNT", "message": "You can't unlink your last account" }`
  (from the library's source; qa pins it).

## Password
`/sign-up/email`, `/reset-password`, `/change-password`: 12 to 128. 400 `{ "code": "PASSWORD_TOO_SHORT" }` / `{ "code": "PASSWORD_TOO_LONG" }`.
`/sign-up/email` keeps `invitationToken` and its one 403 `invitation_required`.
