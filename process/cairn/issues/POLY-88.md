---
id: POLY-88
title: Sign-in providers: Google, GitHub
status: in-progress
milestone: POLY-M1
parent: null
blocked_by: [POLY-87]
assignee: backend-lead
paths: [packages/**, apps/**, tests/**, process/cairn/issues/POLY-88.md, process/cairn/reviews/POLY-88/**, docs/ARCH/**, docs/SECURITY/**, docs/INFRA/**, docs/PRD/**, docs/DESIGN/**, layers.json, eslint.config.js, pnpm-lock.yaml, package.json, pnpm-workspace.yaml, scripts/layers/**, .github/workflows/**, infra/**, .gitignore]
labels: [auth]
priority: null
pr: null
created: 2026-11-08
updated: 2026-11-28
---

Login and Sign up offer Continue with Google and Continue with GitHub beside email and password. Sign in with Apple is deferred to the native iOS milestone (Principal, 2026-11-08) and has its own issue (POLY-122). Providers only authenticate an invited user; they never create an account without an invitation and never skip the second step. Each provider asserts a verified email as SECURITY C-05 pins it.

## Acceptance criteria

- [ ] Each of the two buttons completes sign-in for an already-invited email on staging.
- [ ] A provider sign-in for an email with no invitation creates nothing and shows the invite-only message.
- [ ] A provider sign-in by an owner or manager still triggers the second-step prompt.
- [ ] No OAuth access token, refresh token or ID token is persisted.
- [ ] Linking a provider to an existing account requires a signed-in session and the same verified email.
- [ ] C-05: Google uses email_verified; GitHub reads /user/emails (primary and verified) with read:user and user:email; a test per provider.

## Comments

### @team-lead — 2026-11-10

Placed here from the POLY-85 architect ruling (Open 2): the C-76 zone (SOA) test with its log-and-retry on timeout runs at web start, and POLY-85's `check-config` stays offline. POLY-88 is where web's public server first mounts (it also mounts `/api/v1/health` from `apps/web/src/ops/health.ts`, ruling R4), so the startup zone check lands with it. POLY-120 (private-CA mode) inherits it.

### @team-lead — 2026-11-11

From the POLY-86 loop: (1) POLY-85's Open 1 moves here (ruling R11, follow-up 4). (2) Google and GitHub are not wired in apps/web: config has the secret files and no client-id variable (verdict follow-up 10). (3) Once the image serves the app, add a served `/healthz` and a sign-in smoke against the built image; they replace the `createAuth`-only smoke in `image.sh check` (seceng @ db1a712).

### @team-lead — 2026-11-20

From POLY-150 (ruling "Open 1"). A held sign-in that arrives through Google or GitHub answers JSON to a browser navigation. Turn it into a 302 to `/sign-in/second-step?with=code`. The magic-link half of the same gap is on POLY-137.

### @team-lead — 2026-11-21

From POLY-137 (ruling follow-up; SECURITY R-24): BetterAuth sets no timeout on the token call to Google or GitHub. The sign-in service's 15-second idle-in-transaction timeout now bounds a slow provider, but the call itself should time out. Also from POLY-150: the held-sign-in 302 for the Google and GitHub paths belongs here; the magic-link half was done in POLY-137.

### @team-lead — 2026-11-23

From POLY-100 (2026-11-24, Principal's decision in process/DECISIONS.md): the production web server and image build (vite build, the first mount of the server and /api/v1/health, the startup zone check) are split out of this issue into POLY-161, ahead of POLY-104. Remove those criteria here when POLY-161 starts.

### @team-lead — 2026-11-24

Two criteria removed here and done in POLY-161 (its ruling R11, `process/cairn/reviews/POLY-161/ruling.md`): "No SvelteKit route is served by the image before POLY-86's signed-out guard is in" and "The image build stage runs `vite build` with dev dependencies and copies only `apps/web/build` forward". The startup zone check and the served health path moved there too. What stays here is the two providers.

### @team-lead — 2026-11-24

From the M1 regroup (2026-11-25, architect's review): the first criterion (each button completes sign-in on staging) can only be shown after POLY-104. The code is built and tested before that; the staging proof is the last step and sits on M1's critical path (POLY-160's staging gates, POLY-104, this issue's staging proof, POLY-106). The Principal registers the Google and GitHub OAuth apps; needed by about 2026-12-01 for the M1 target.

### @team-lead — 2026-11-28

Condition from the Principal's decision of 2026-11-28 (`process/DECISIONS.md`; SECURITY R-23): a provider sign-in attaches an invitation only with its token. The emailed link carries the token and the flow carries it through the provider redirect; a callback for an invited address with no token creates nothing and shows the invite-only message, with a way to enter the code by hand. The second acceptance criterion ("no invitation creates nothing") now also covers "an invitation exists but no token was presented"; a test per provider. The sign-up definers take the token as optional today (`$1 IS NULL OR i.token_hash = $1` in migration 0023); this issue makes it required on the provider paths and on the magic-link verify, with seceng at the ruling.

### @team-lead — 2026-11-28

seceng's ten conditions for the token rule are waiting in `process/cairn/reviews/POLY-88/seceng-conditions-token.md`; this loop's ruling carries each one or says why not. Decided by the lead with it (condition 2): on the callback the token and the IdP's verified email must both match the invitation; an invitee whose Google or GitHub address differs from the invited one is refused and signs up by password or is re-invited at that address. Doc work for this loop: the PRD says so in the invitation story (product-manager), and ARCH §3.1c ("needs a verified email when no token is given") changes when the definers refuse a null token (architect). Built state on 2026-11-28: the definers take the token as optional, and no route reaches that branch (no provider is configured; magic-link sign-up is off), so configuring a provider before this rule lands opens it.

### @team-lead — 2026-11-28

Feature started. Branch: `feature/poly-88-sign-in-providers`. The Principal's grant for this loop (2026-11-28): drive to issue completion; the lead takes the decisions on its own recommendations and reports them in the closing summary. The first criterion (each button completes sign-in on staging) needs the Principal's Google and GitHub OAuth apps and is the last step.

### @architect — 2026-11-28

Gate-1 ruling (POLY-88a): read process/cairn/reviews/POLY-88/ruling.md @ 54e49b13 (addendum A1 @ the next commit). It carries seceng's ten conditions (S1 to S10), the build split, the qa seam, the staging runbook (R13), the guards tripped (R15), the verdict checklist and four items for the lead (L1 to L4).

### @architect — 2026-11-28

Gate-1 ruling re-issued whole: read process/cairn/reviews/POLY-88/ruling.md @ f353842c. It replaces 54e49b13 and A1, and carries O1 to O17, DECISIONS @ 074c5a47 and DESIGN 5.15's routes (R11). Criterion 4 is re-worded in place per O10.

### @architect — 2026-11-28

Seam acceptance (frontend-lead-88's finding: apps/web has no /settings page). The ruling's /settings?link=… URLs stay, with no ruling edit. New route apps/web/src/routes/settings/+page.server.ts answers 303 to the fixed path /settings/second-step. It carries the link query only when the value is exactly ok, refused, provider or timeout; any other value, and every other query key, is dropped and nothing is echoed. The target is never built from the request. The route keeps the signed-in gate and cache-control no-store. Test (qa): one case per kept value (303, Location /settings/second-step?link=<v>), plus an unknown value (303, Location /settings/second-step with no query). seceng-88 to see it under O3.
