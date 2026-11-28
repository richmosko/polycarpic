# POLY-88 — seceng conditions: every claim needs its token

Source: the Principal's decision of 2026-11-28 (`process/DECISIONS.md`, last entry); SECURITY C-01 "What proves the email", C-05, R-23.
These are conditions on POLY-88's ruling. The ruling must carry each one or say why not.

## What is built (read from the tree)

- `app.claim_invitations` and `app.accept_invitations` (migration 0023) take the token hash as optional: `$1 IS NULL OR i.token_hash = $1`. With no token, every live invitation for the address is claimed, and `accept_invitations` refuses unless `user.email_verified` is true.
- `packages/auth/src/user-hooks.ts` routes `/callback/:id` and `/magic-link/verify` to the token-less mode (`TOKEN_LESS`).
- No route reaches that mode in the running service: `apps/auth/src/main.ts` passes no `google` or `github` to `authOptions`, and `magicLink({ disableSignUp: true })` is pinned by `options-137.test.ts` and the dist enumeration. The token-less branch is reachable only by a direct `poly_auth` call (a compromised sign-in service, R-2) or by configuring a provider before POLY-88 lands.

## Conditions

1. **The database enforces it.** Both definers refuse a null token (42501, the same `invitation_required`). Drop the `$1 IS NULL` branches and the `TOKEN_LESS` set; the token-less `email_verified` check then has nothing to guard. pgTAP: a null token is refused by each definer for a viewer, a manager, an owner, an operator and a bootstrap row, and leaves no claimed row. Each test is shown red with the branch restored.
2. **Token and verified email, both, on the callback.** The callback claims only when the token names a live invitation *and* the IdP asserts that same address as verified (C-05). A token with an unverified or different IdP email is refused, not downgraded to the password rule. Product question for the lead: an invitee whose Google or GitHub address differs from the invited one is refused and must use the password path; PRD should say so.
3. **One row per token.** As on `/sign-up/email`: the callback claims only the invitation the token names; another live invitation for the same address stays live. Test per provider.
4. **Carrying the token through the redirect.** The plaintext token never goes in any URL sent off-origin (`state`, `redirect_uri`, any query parameter), never in a log, and is never stored at rest. Either a short-lived `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax` cookie bound to the flow's `state`, or only the hash in BetterAuth's state record. It is cleared at the callback, success or refusal. `/sign-up` keeps `no-referrer` and `no-store` and strips the token from the address bar before any provider button can be clicked. A test asserts the authorize URL and the stored state record contain no token.
5. **No oracle.** A token-less callback for an invited address creates nothing and gives the same response and redirect target as one for an address with no invitation. Test that the two are byte-identical. No `user` or `account` row is written, and the IdP identity is not held server-side waiting for a code. Entering the code by hand starts the flow again with the token; it is not a new "pending account" state.
6. **The hand-entered code.** It goes through the same canonical base64url check (exactly 32 bytes) and the same single 403. Its route is rate-limited under C-04 (5 a minute per IP and path) and listed in the route allowlist (A-34).
7. **Bootstrap.** On an empty instance, a provider callback for the bootstrap address with no token is refused and leaves no user. This is T-01's full-instance prize; give it its own test, not only the generic one.
8. **Magic link.** `disableSignUp: true` stays pinned. If magic-link sign-up is ever enabled, it carries the token like the callback; the dist-enumeration row already fails if the option changes.
9. **Linking from Settings.** Linking a provider while signed in claims no invitation (the definers act only for a user created in the same transaction). Test: a signed-in user links a provider whose verified email has a live invitation, and the invitation stays live and unclaimed. `requireLocalEmailVerified` stays at its default.
10. **Existing users** are not POLY-88's: a signed-in user opening an invitation link (token plus consent) is POLY-129's condition. POLY-88 must not attach an invitation to an existing account on any path.

## What the rule does not cover (residue, for the record)

- Whoever reads the invited mailbox, or is forwarded the link, holds the token and claims at the invitation's role, owner included (R-22). This includes a domain administrator who can read or redirect mail for the address. The rule closes the GitHub-stale-address case and the minted-address-without-mail case, nothing more.
- The operator CLI prints the viewer link to the operator, who delivers it by a channel of their choosing. The token rule applies unchanged. The delivery channel is outside the control.
- A claimed manager or owner invitation still waits for enrolment (C-03, C-28); the second step does not stop a mailbox holder.

## Other doc notes found while checking

- ARCH §3.1c (data model row for `entity`/`membership`), "needs a verified email when no token is given": accurate for the built state; it must change when condition 1 lands.
- SECURITY R-22's re-evaluate-by is POLY-90, which is done; it needs a live trigger (the lead's call).
