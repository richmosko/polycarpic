# Auth, sessions, MFA

**Paths:** `apps/auth/`, `packages/auth/`, `packages/mail/`, `apps/web/src/hooks.server.ts`, `apps/web/src/lib/{public-routes,safe-next,csp}.ts`, `apps/web/src/lib/second-step/`, `apps/web/src/routes/{sign-in,sign-up,second-step,invitation,passkey-offer}/`, `packages/db/src/{auth,context,new-user}.ts`.

**Questions**
1. Is every new route in the route policy or the public-routes list, and is a route that is not public refused before any session is read?
2. Does a sensitive action ask again for a password, passkey or MFA code within five minutes? An emailed link is never enough.
3. Does a confirm button that changes in place survive a double click or a held Enter?
4. Is every rate limit held in memory, never in the database? Is a new limit nullable, with null meaning no cap?
5. Do refusal codes come from `apps/web/src/lib/api/respond.ts`, not coined in the route?
6. Does anything redirect to a caller-supplied address without `safe-next`?

**What should prove it:** the `db` job's auth area (`tests/db/auth-*.test.ts`, `second-step-*.test.ts`, `step-up-reauth.test.ts`, `identity-marker.test.ts`), `apps/web/src/hooks.server*.test.ts`, `packages/auth/src/*.test.ts`, the `e2e` job.

**SECURITY controls:** C-02 cookie flags and password rules; C-03 MFA and step-up; C-04 in-memory rate limits; C-88 the growing second-step lock.
