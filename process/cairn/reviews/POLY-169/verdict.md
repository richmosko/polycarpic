# POLY-169: verdict (POLY-169d)

**Head: `d7c0b56697ebf0e58129676b62ab6a2897f2e7df`** (last product change `93f57e4e`; the commit that carries this verdict adds only
`process/` files). Local result: **green, no open defect.** **The pull request's own CI run is the one on the final head**, and the
verdict stands once it is green.

- **CI on `bf3fd58d`** (run 46393261364, from the team-lead): succeeded, 10 of 10 jobs (cairn, changes, guard, unit, provision, db,
  deploy-real, lint, image, app). The Web e2e step passed in 8.3 min under its 10-minute limit, and the db job ran the full battery on
  that head, which covers the suite not repeated locally. That run predates the seated-viewer case (`9a22f820`), the after-set-up fix
  (`93f57e4e`), the later test commits and ux's DESIGN lines.
- **ux-169 on the phone layouts:** pass at `bf3fd58d`; nothing before merge from design (relayed by the team-lead). Its one later
  pre-merge ruling, no offer after a set-up, is built in `93f57e4e`.
- **Reviews:** architect, no blocking finding (`arch-review.md` @ `593076e8`; F2 and F3 done in this loop). seceng, approved with
  nothing open (`security-review.md` @ `4a3436aa`), and the last web delta changes nothing it reviewed (@ `d6e54c5a`).

## Axes

| Axis | Result | Evidence |
|---|---|---|
| Acceptance criteria | 11 of 11 ticked in the issue (9 listed, and the two the issue's comments add); criterion 8 and one clause of criterion 1 carry a limit, below | `process/cairn/issues/POLY-169.md` |
| Browser suite | 157 passed (8.3 min); then `viewer-gate.spec` 8 of 8 on the head | note 1 |
| Unit, layers and CI-script tests | 2589 passed, 91 files | the head's product and unit tests (note 1) |
| Type check, lint | pass | `d7c0b566` |
| `tests/infra/ops/test_cli.py` | 26 of 26 | `bf3fd58d`; unchanged since. The full ops suite is CI's (the local hook refuses the directory run) |
| db suite | 1899 passed, 1 skipped, 0 failed; CI's full db job green on `bf3fd58d` | `46e3b5a5` locally (note 2) |
| `tests/db/gate-check` | 302 passed | `91cce5c2`'s gate with this loop's six new cases; neither file has changed since |
| Red first | slices 1 and 2 seen red before their build. The browser cases written after the screens: the security-bearing ones, the gate pins, the 390 px check, the wording scan and "AC 1" each shown red (plant, or the earlier commit; "AC 1"'s seat assertions excepted, below) | `red-run.md` |
| Existing tests changed | each listed with the condition that changes it; seceng read the tables: none loosened. Changes after seceng's reviewed sha only add cases or assertions | `red-run.md`, `security-review.md` |
| `deploy-real` | not run locally | CI |

1. The 157-test run and the unit run were on `d7c0b566`'s tree but for one step of one browser case: "AC 1" still made the operator's
   reset by calling the database function directly. That step now runs the operator's own command; after the change `viewer-gate.spec`
   (the only file touched) ran 8 of 8, with type check and lint on the same tree.
2. Between `46e3b5a5` and `bf3fd58d`, outside `docs/` and `process/`, ten files changed: `.github/workflows/ci.yml`; web:
   `lib/auth/auth.css`, `lib/second-step/SecondStepSetup.svelte`, `lib/shell/icons.ts`, `routes/settings/second-step/+page.svelte`;
   tests: `vocabulary-source.test.ts`, `settings-narrow.spec.ts`, `setup-dialog-states.spec.ts`; `infra/postgres/gate-check.sql` and
   `tests/db/gate-check.test.ts`. The db suite was not repeated: the gate and its test were rerun alone, and the web changes are markup,
   styling, an icon and a button label (the db tests that build web ran against the earlier markup).
3. After `bf3fd58d`, outside `docs/` and `process/`: web `lib/auth/passkey-offer.ts` and its test,
   `lib/second-step/SecondStepSetup.svelte` and the `passkey-offer`, `sign-in` and `sign-up` pages (`93f57e4e`), and the two cases in
   `viewer-gate.spec.ts`. The browser and unit suites above ran after all of them; the db suite did not (no server, service or schema
   file is among them).

## Defects found in Validate

- Settings at 390 px, last required method: the page scrolled sideways to 448 px and a button left its card. Fixed (`d5bb2d5a`);
  `settings-narrow.spec` is red 3 of 3 on `cdb68941` and green on the head.
- A passkey sign-in refusal kept the library's 400 where the ruling has its own answer (slice 2). Fixed (`d701f5f8`).
- The unit job timed out on CI on a first-case cold load (a test defect). Fixed (`188c4349`).
- The browser suite left its Postgres container running after every run (a harness defect). Fixed; none left by any run on the branch since.
- After a first set-up reached from a sign-in, "Done" landed on the passkey offer, which asked a person who had just made a passkey to
  add one. ux-169 ruled it a pre-merge fix. Fixed (`93f57e4e`); both Done cases were red on `9a22f820`.
- Two defects in qa's own new tests, both fixed in `d7c0b566`: "AC 1" as pushed in `9a22f820` named a reserved database function, which
  lint refuses (only the type check had been run on it; no CI run had seen it); and the first set-up case did not wait for the dialog
  the gate opens, so it failed once in a full run (153 passed, 1 failed, 3 not run).

## Limits on two ticks

- **Criterion 1, "gets through after enrolling":** proven by `viewer-gate.spec` "AC 1" (added on the lead's call, note 3): a seated
  viewer, the operator's reset, every route held, both codes, a passkey, then `next`, every route open, and the shared entity read
  through the browser's own session handle as `poly_app`. The limit that remains: no web page shows an entity yet, so that last read is
  made in the database; and its two seat assertions have not been seen red (the database refuses the lost-seat plant). Its two gate
  plants were run before its reset step moved to the operator's command.
- **Criterion 8:** what is built and tested is the sentence on Sign up, which an invitee reads before creating the account. No
  invitation email, inviter's dialog or acceptance by an existing user exists yet; DESIGN draws their wording and POLY-129 builds them.

## What no run shows

- **The real box:** no run touched staging, and **the deploy of `0027` itself is not shown**. Its data was checked read-only on
  2026-11-30 (seceng's M1; the team-lead's comment in the issue, `2a6994e6`): 0 passkeys, so no duplicate `credential_id` and no key
  for K7 to affect; one provider-only user with no multi-factor authentication, sole owner of their own Person; no pending invitation;
  0 sessions; 27 migrations applied.
- **A real mail:** every code and notice went to the delivery stand-in. Inbox rendering and the provider's real errors are unseen.
- **A real hardware key, Face ID or fingerprint, and any browser but Chromium:** passkeys ran on Chromium's virtual authenticator and a
  software authenticator in the db tests. Safari and Firefox were not run.
- **Real Google and GitHub:** both are stand-ins.
- **Dark mode:** no screen was run or looked at in it.
- **Real elapsed time:** the one-day and 30-day limits are shown by moving rows and by the browser's clock.
- **Screenshots:** many states were shot with the service's answer planted at the browser.

## Suite time (same day, same Mac, 2026-11-30)

| Suite | Base `a6f03311` | Branch | Change |
|---|---|---|---|
| db | 335 s, 1742 tests | 332 s, 1900 tests (`46e3b5a5`) | no measurable change (+158 tests) |
| Browser | 5.6 min, 115 tests | 7.7 min, 152 tests (`fe4ba03f`); 7.7 min, 155 (`d5bb2d5a`); 8.3 min, 157 (head) | **+2.7 min** (+42 tests) |
| Unit set above | not timed on base | 94 s, 2589 tests | not measured |

One run each, so a few seconds either way is noise. In the 152-test run the two workers waited 722 s between them for the sign-in
service's real five-a-minute limit (`.auth/slot-waits.jsonl`; 455 s of it on `/sign-in/email`), which is the likely driver of the
growth (not isolated). The CI step's limit is now 10 min (`bc8263bc`); CI took 8.3 min on `bf3fd58d` (155 tests) and the head took
8.3 min locally with two more, which leaves little room for the browser cases the next loops add.

## Follow-ups

- The "set up in this tab" flag is cleared when Sign in or Sign up opens. A sign-in that opens neither, in a tab that still holds it,
  shows no offer (frontend-169's note; the offer is a convenience and no control).
- `support.ts` `openSetup` looks once for the dialog; a caller on `?setup=1` must wait for it first. Both such callers now do.
- The shell's entity selector reads "No entity" on every ungated page: POLY-133.
