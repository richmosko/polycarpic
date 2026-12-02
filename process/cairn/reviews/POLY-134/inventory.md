# POLY-134: inventory and conditions (seceng, POLY-134a)

Every item on POLY-134 read against the feature branch at 496fcd64. Sorts: **met**, **build now** (small, mechanical, no new
decision), **decide** (needs its own review or a Principal decision), **filed** (stays filed; where named).
Bidirectional control characters are written here as `U+XXXX` only, never as an escape sequence or the character itself.

## Items

| # | Source | Asks | State today (file, test) | Sort |
|---|---|---|---|---|
| C1 | criterion 1 | CSP test compares every directive exactly | **met**: `tests/db/web-server.test.ts` "S3, B36: the CSP, by value, exactly one header" compares every directive by value on the 200 pages and the static 500 page; script-src is `'self'` plus one nonce or hash, no `unsafe-*` (POLY-161c, 94469cd5). `tests/infra/deploy-real/1-web-served.test.ts` does the same on the box | met; tick at merge |
| C2 | criterion 2 | lint refuses `innerHTML` and `bind:innerHTML` in `.svelte`, fail fixtures beside `{@html}` | **open**: `scripts/layers/generate.mjs` block `poly/svelte` has `svelte/no-at-html-tags` only; `tests/layers/fixtures/24-svelte-html/` has `{@html}` fixtures only. No source uses any of the forms below today (`git grep`, 0 hits in apps and packages) | build now (B1) |
| C3 | criterion 3 | `hooks.server.test.ts` covers `sidebar:state` like `poly-theme` | **open**: `apps/web/src/hooks.server.test.ts` covers the theme only; no test reads `%poly.sidebar%` or `data-sidebar` (`hooks.server.ts:87` is untested) | build now (B2) |
| C4 | criterion 4 | the forged-form test lands with the first route that changes data | **part-met**: the first such route is the `revoke` action of `/settings/sessions` (`+page.server.ts`, POLY-86). The origin check is shown on the built server for `/sign-in`, `/sign-up`, `/dashboard`, `/api/v1/health` (`tests/db/web-server.test.ts` "S4", foreign, missing, `null` and http-scheme Origin, other form types, forged Host). Not shown: that a forged post to `?/revoke` with a live cookie revokes nothing. The `/api/v1` changing routes have their own 403 `cross_origin` check (C-06), tested separately | build now (B3) |
| C5 | criterion 5 | PRD says eight sidebar items, with Tax | **open**: `docs/PRD/index.html:207` "seven nav items"; DESIGN line 182 says eight | build now (B4) |
| 91 | POLY-91 AD7 | role changes the migration scan cannot see, such as dynamic `EXECUTE` | **open**: `packages/db/src/migrations-check.ts` reads `SET ROLE`, `set_config` (non-literal setting names refused, line 62), function `SET role` clauses (this also catches `ALTER ROLE/DATABASE … SET role`). An `EXECUTE` of a built string (`'SET ' \|\| 'ROLE x'`, `format(…)`) passes. One applied migration uses a dynamic `EXECUTE` (`0019_step_up.sql:81`, a `format(… %I …)` dropping a check constraint); the rule pins it by exact text (`ruling.md` §1). The privilege backstop (a file ending on another role fails its tracking insert) still holds | build now (B5): refuse `EXECUTE` unless its argument is one plain literal (then scanned as now). Same principle as lines 62 and 69, "a target that cannot be read is banned"; as ruled in `ruling.md` §1 (`dynamic-execute`, `PINNED_EXECUTE`) |
| 129 | POLY-129 | CI guard: no literal U+202A–U+202E, U+2066–U+2069 in tracked text | **open**, and **already violated**: three tracked files hold the literal characters: `process/cairn/reviews/POLY-129/arch-review.md:40`, `process/cairn/reviews/POLY-129/security-review.md:81,82,101` (review notes where an escape was meant), and POLY-134's own comment (fixed in this commit). The guard as specified ("no allowlist") fails on day one unless those are rewritten in the same change | build now (B6) |
| 174.1 | POLY-174 F3 | mark `email_verified` at the first passed set-up code | **open**: a new writer of the flag; it unlocks `/link-social` for password accounts (`requireLocalEmailVerified`) | decide: its own issue and seceng review (the lead's call at POLY-174). Proposed new issue: "email_verified from the first set-up code" (backend-lead, seceng review before build), milestone the lead's choice |
| 174.2 | POLY-174 F2 | link-shaped name filter misses a bare dotted IPv4 and digits-only dotted names | **open**: `packages/mail/src/templates.ts` `LINK_SHAPED` requires two letters after the dot. Whether clients link `1.2.3.4` is unmeasured; leaving a name out costs only "Someone" / "an entity" in one mail | build now (B7): add the dotted quad (four groups of 1–3 digits, any of the four dot forms the pattern already reads). Digits-only names with fewer than four groups stay allowed ("Fund 2.0"): no client links a host with no letter label and no fourth group (unmeasured; the dotted quad is the fail-closed cover) |
| 174.3 | POLY-174 F1 | `accept_offer` checks the row before the step-up stamp | **open**, no leak: the rows it tells apart are the caller's own offers, which `my_offers` lists. Fixing it rewrites a definer that carries D1's lock-order fix, in a new migration | filed: as a note on POLY-112 (co-owner approvals, the next issue to rewrite the accept path): "stamp first, then the row". Not worth a migration alone |
| 174.4 | POLY-174 F6 | not shown red by a planted fault: held press, client-address corpus, C5.3 returned press, B2's token-prefix variant | **open**: `POLY-174/red-run.md` "Not shown red by a planted fault" lists the first three; each has a server-side guard that was shown red (step-up 8.2, leftmost XFF) | build now (B8): plant and record, test-only |
| 174.5 | POLY-174 R-38 | if a delayed invitation is reported, queue capped mail for the next day | **met as a recorded risk**: SECURITY R-38 carries the trigger and the change, approved by the Principal | filed: on R-38's trigger; no issue until it fires |
| 174.6 | POLY-174 | does a sign-in with the code or a passkey count as Confirm it's you | **decided, open to reversal**: DECISIONS 2026-12-01 "An ordinary sign-in does not count…", team-lead under delegation, listed for the Principal to reverse | decide: Principal. seceng recommends keeping it (a sign-in proves the session holder; a step-up must prove it again at the action). Changing it changes every step-up action and needs its own review |
| 174.7 | POLY-174 F5 | rate limits in memory reset on a restart | **open**: C-04 puts the limits in memory by design (a rolled-back counter would erase itself) and names one `auth` process; the restart reset is not an Open Risk row | decide: Principal approves an R-row (seceng drafts it, B9). Trigger to revisit: POLY-121 (Vercel + Neon), where every instance has its own memory |
| 133 | POLY-133 | `Secure` on `sidebar:state` and `poly-theme` on https | **open**: `apps/web/src/lib/shell/sidebar-state.ts:10`, `theme.ts:21` write no `Secure`; model `entity-hint.ts` and `entity-hint.test.ts`. `static/theme.js` writes no cookie | build now (B10) |

Counts: met 1 (C1, plus 174.5 met as a recorded risk and filed); build now 9 (C2, C3, C4, C5, 91, 129, 174.2, 174.4, 133);
decide 3 (174.1, 174.6, 174.7); filed 2 (174.3, 174.5).

## Conditions for the build-now set

Every test names its fault in `[red if: …]` and is shown red on that fault before it is shown green; the red run is recorded in
`process/cairn/reviews/POLY-134/red-run.md` (qa-engineer).

- **B1 (C2) lint, backend-lead.** `scripts/layers/generate.mjs` (block `poly/svelte`), `tests/layers/fixtures/24-svelte-html/`.
  Refuse in `.svelte`: `bind:innerHTML`; an assignment to `.innerHTML` or `.outerHTML`; a call of `insertAdjacentHTML`,
  `document.write`, `document.writeln`, `createContextualFragment`, `setHTMLUnsafe`. Under the same `noInlineConfig`.
  Red first: one fail fixture per form, each reported before the rule exists (the harness fails on the missing `@expect`);
  one fixture with a disable comment still fails; `pass-clean-component.svelte` and a `bind:textContent` fixture pass.
- **B2 (C3) hook test, frontend-lead.** `apps/web/src/hooks.server.test.ts`. `false` gives `collapsed`; `true`, none, `False`,
  `''`, `false" onload="x`, `false collapsed` give `expanded`; the value is never echoed; neither placeholder is left.
  Red first: plant an echo of the cookie into `%poly.sidebar%` (hostile case red), then drop the `%poly.sidebar%` replace
  (placeholder case red).
- **B3 (C4) forged post to the revoke action, qa-engineer.** `tests/db/web-server.test.ts` (or the sessions test beside it).
  Signed in with two sessions, POST `/settings/sessions?/revoke` with the other session's id: a foreign Origin and a missing
  Origin are 403 and both sessions still exist (asserted in the database); our Origin revokes it (positive case). Red first:
  plant `csrf: { trustedOrigins: ['*'] }` (or `checkOrigin: false`) in `apps/web/vite.config.ts`'s Kit options; the forged
  post must then revoke and the test go red. Restore.
- **B4 (C5) PRD line, product-manager.** `docs/PRD/index.html:207`: "eight nav items" matching DESIGN §5.10 and ARCH §2.4. No test.
- **B5 (91) migration scan, backend-lead.** `packages/db/src/migrations-check.ts`, `packages/db/src/migrations-check.test.ts`.
  A new check id for the `Problem` union. Refused: `EXECUTE` followed by anything but one plain literal and `;` (built strings,
  `format(`, a variable, `USING`-less concatenation), in plain SQL and in dollar-quoted bodies, any case. Passes: `EXECUTE 'SELECT 1';`
  inside a `DO` body, and a literal holding `SET ROLE poly_owner` is still read by the role checks. Red first: each refused
  form passes the scan before the change.
- **B6 (129) bidi guard, devops-engineer.** `infra/ci/check-bidi.mjs`, `tests/ci/check-bidi.test.ts`, the `guard` job in
  `.github/workflows/ci.yml`, and in the same commit the two POLY-129 review files rewritten to `U+XXXX` text.
  Every tracked text file (`git ls-files`, binary files skipped), U+202A–U+202E and U+2066–U+2069, fail with path:line, no
  allowlist. U+200E, U+200F, U+061C pass. The test builds each character at run time (`String.fromCodePoint`), never as a
  literal, or the guard fails on its own test. Red first: a planted file with U+202E fails; the six ASCII characters of its
  escape pass; the job is red on the current tree before the two review files are rewritten.
- **B7 (174.2) mail filter, backend-lead.** `packages/mail/src/templates.ts`, `packages/mail/src/mail.test.ts`. `1.2.3.4`,
  `10.0.0.1`, and a dotted quad written with U+3002 are left out; `Fund 2.0`, `v1.2.3`, `Trust 2024.1` are kept. Red first:
  the three quads are kept today.
- **B8 (174.4) planted faults, qa-engineer.** No product change. Plant and record red: the held press (`apps/web/src/lib/notifications/offer.test.ts`:
  accept the held offer on arrival), the O6 corpus (`packages/auth/src/client-ip-corpus.test.ts`: read the rightmost entry),
  C5.3 (`apps/web/tests/e2e/offers.spec.ts:312`: apply the change on return), and SC 7.14's token-prefix case (`tests/db/offers-api.test.ts`:
  a dead-link body that differs). A plant that stays green means the test is changed until it goes red.
- **B9 (174.7, C2, C4, 129, 133) SECURITY lines, seceng.** `docs/SECURITY/index.html`: C-41 names the new forms and fixtures; C-06
  "Tested by" names the revoke action; C-07's cookie paragraph gives `Secure` on https for `poly-theme` and `sidebar:state`;
  the bidi guard under the CI controls; an R-row for the in-memory limits once the Principal approves it. After the builds.
- **B10 (133) Secure cookies, frontend-lead.** `apps/web/src/lib/shell/sidebar-state.ts`, `theme.ts`, new
  `sidebar-state.test.ts` and `theme.test.ts` in the `entity-hint.test.ts` form: the exact cookie string on http and on https,
  no `Domain`, no `HttpOnly`, at most 400 days. Red first: the https case expects `; Secure` and fails today.

## Proposed sub-issues

| Sub-issue | Rows | Owner | Paths |
|---|---|---|---|
| POLY-134b | B2, B10 | frontend-lead | `apps/web/src/hooks.server.test.ts`, `apps/web/src/lib/shell/sidebar-state.ts`, `apps/web/src/lib/shell/theme.ts`, `apps/web/src/lib/shell/sidebar-state.test.ts`, `apps/web/src/lib/shell/theme.test.ts` |
| POLY-134c | B1, B5, B7 | backend-lead | `scripts/layers/generate.mjs`, `tests/layers/fixtures/24-svelte-html/**`, `packages/db/src/migrations-check*.ts`, `packages/mail/src/templates.ts`, `packages/mail/src/mail.test.ts` |
| POLY-134d | B6 | devops-engineer | `infra/ci/check-bidi.mjs`, `tests/ci/check-bidi.test.ts`, `.github/workflows/ci.yml`, `process/cairn/reviews/POLY-129/arch-review.md`, `process/cairn/reviews/POLY-129/security-review.md` |
| POLY-134e | B3, B8, red-run | qa-engineer | `tests/db/web-server.test.ts`, `tests/db/offers-api.test.ts`, `apps/web/src/lib/notifications/offer.test.ts`, `packages/auth/src/client-ip-corpus.test.ts`, `apps/web/tests/e2e/offers.spec.ts`, `process/cairn/reviews/POLY-134/red-run.md` |
| POLY-134f | B4 | product-manager | `docs/PRD/index.html` |
| (POLY-134a) | B9 | seceng | `docs/SECURITY/index.html` |

New issues outside the loop: "email_verified from the first set-up code" (174.1); a note on POLY-112 (174.3).
A new `tests/ci` file may need nothing more; a new `tests/db` file would need a `DB_AREAS` entry; B3 and B8 add none.

## Review effort

Ten rows, all test-shaped or one-pattern changes; no definer, migration or policy edit. One review round of the built sha plus
one re-check: about 2 gate cycles, seceng review about $10–15.

## Same file, two rows

- None between sub-issues. Within one owner: B2 and B10 both concern `sidebar:state` (different files, one owner).
- `.github/workflows/ci.yml` is touched by B6 only; any other change there in the loop goes through devops-engineer.
- `docs/SECURITY/index.html` is touched by B9 only, after the builds.
- B6's guard reads every file the others write: a builder writing an escape sequence in a test or note must check that it
  landed as ASCII. The three existing violations were written this way.

## Addendum 1: B5's exemption for 0019 (seceng ruling)

**What the statement does.** `0019_step_up.sql:81`, in a `DO $do$` body:
`EXECUTE pg_catalog.format('ALTER TABLE app.sign_in_record DROP CONSTRAINT %I', c.conname)`. The template is a fixed literal; the
only input is `c.conname`, read from `pg_catalog.pg_constraint` for check constraints of `app.sign_in_record` whose definition
matches the loop's pattern. `%I` quotes the name as an identifier (doubling any `"`), so the input cannot end the statement or
add a clause. Every string it can build is `ALTER TABLE app.sign_in_record DROP CONSTRAINT "<name>"`. That cannot switch the role,
set a setting, call `set_config`, or reach session authorization: nothing the scan exists to see. Its worst effect is dropping a
check constraint of one table, and naming a constraint there already takes the table's owner.

**Ruling: the exemption stands, in the architect's form, with two conditions.** An exact-text pin bound to the file name exempts one
statement; any other dynamic `EXECUTE`, in 0019 or anywhere, is still refused, and the role checks still read the rest of 0019.
- **E1** The pinned statement is exempt **once** in `0019_step_up.sql`: a second copy in that file is refused `dynamic-execute`.
- **E2** The comparison is made after comments are removed, with whitespace runs collapsed and nothing else normalised: case,
  quoting and the `pg_catalog.` qualifier must match exactly.

**Why not a hash of the file.** A file hash would also fail closed on any edit, but it exempts the whole file as one unit, so it
says nothing about which statement is trusted, and the runner already refuses an edit to an applied file on every existing
database. The text pin is narrower: it trusts one statement whose effect is read above. Adding an entry to `PINNED_EXECUTE` is
an ARCH and SECURITY change.

**Tests B5 must carry beyond the ruling's §3:** E1 (0019's text with the statement doubled is refused) and E2 (the pinned text
lower-cased, and without `pg_catalog.`, inside a file named `0019_step_up.sql`, are each refused). Each shown red on a pin that
ignores the condition.
