# POLY-169: verdict (POLY-169d)

**Head: `bf3fd58dbcb9f57cbae4cabf1735b3c8bfe0a134`.** Local result: **green, no open defect.** The verdict stands once the CI line
below is green.

- **CI on `bf3fd58d`** (run 46393261364): _to be filled in from the team-lead's result_.
- **ux-169 on the phone layouts:** pass at `bf3fd58d`; nothing before merge from design (relayed by the team-lead).
- **Reviews:** architect, no blocking finding (`arch-review.md` @ `593076e8`; F2 and F3 done in this loop). seceng, approved with
  nothing open (`security-review.md` @ `4a3436aa`).

## Axes

| Axis | Result | Evidence |
|---|---|---|
| Acceptance criteria | 11 of 11 ticked in the issue (9 listed, and the two the issue's comments add); criterion 8 and one clause of criterion 1 carry a limit, below | `process/cairn/issues/POLY-169.md` |
| Browser suite | 155 passed (7.7 min) | on `bf3fd58d`'s tree (note 1) |
| Unit, layers and CI-script tests | 2587 passed, 91 files | `bf3fd58d` |
| Type check, lint | pass | `bf3fd58d` |
| `tests/infra/ops/test_cli.py` | 26 of 26 | `bf3fd58d`. The full ops suite is CI's (the local hook refuses the directory run) |
| db suite | 1899 passed, 1 skipped, 0 failed | `46e3b5a5` (note 2) |
| `tests/db/gate-check` | 302 passed | `91cce5c2`'s gate with this loop's six new cases; neither file has changed since |
| Red first | slices 1 and 2 seen red before their build. The browser cases written after the screens: the security-bearing ones, the gate pins, the 390 px check, the wording scan and "AC 1" each shown red (plant, or the earlier commit; "AC 1"'s seat assertions excepted, below) | `red-run.md` |
| Existing tests changed | each listed with the condition that changes it; seceng read the tables: none loosened. Changes after seceng's reviewed sha only add cases or assertions | `red-run.md`, `security-review.md` |
| `deploy-real` | not run locally | CI |

1. The 155-test run was on `d5bb2d5a` with `settings-narrow.spec.ts` in the tree as committed in `bf3fd58d`. Between the two only that
   spec, `DECISIONS.md` and the filed issue `POLY-172.md` differ.
2. Between `46e3b5a5` and `bf3fd58d`, outside `docs/` and `process/`, ten files changed: `.github/workflows/ci.yml`; web:
   `lib/auth/auth.css`, `lib/second-step/SecondStepSetup.svelte`, `lib/shell/icons.ts`, `routes/settings/second-step/+page.svelte`;
   tests: `vocabulary-source.test.ts`, `settings-narrow.spec.ts`, `setup-dialog-states.spec.ts`; `infra/postgres/gate-check.sql` and
   `tests/db/gate-check.test.ts`. The db suite was not repeated: the gate and its test were rerun alone, and the web changes are markup,
   styling, an icon and a button label (the db tests that build web ran against the earlier markup).
3. After `bf3fd58d` the only test change is the "AC 1" case in `viewer-gate.spec.ts`; no product file changes with it.
   `viewer-gate.spec` ran with it, 7 of 7, and the web type check is clean. The whole browser suite (then 156 tests) was not rerun
   locally: the PR's own CI run covers the new head. The head this verdict's table names stays `bf3fd58d`.

## Defects found in Validate

- Settings at 390 px, last required method: the page scrolled sideways to 448 px and a button left its card. Fixed (`d5bb2d5a`);
  `settings-narrow.spec` is red 3 of 3 on `cdb68941` and green on the head.
- A passkey sign-in refusal kept the library's 400 where the ruling has its own answer (slice 2). Fixed (`d701f5f8`).
- The unit job timed out on CI on a first-case cold load (a test defect). Fixed (`188c4349`).
- The browser suite left its Postgres container running after every run (a harness defect). Fixed; none left by any run on the branch since.

## Limits on two ticks

- **Criterion 1, "gets through after enrolling":** proven by `viewer-gate.spec` "AC 1" (added on the lead's call, note 3): a seated
  viewer, the operator's reset, every route held, both codes, a passkey, then `next`, every route open, and the shared entity read
  through the browser's own session handle as `poly_app`. The limit that remains: no web page shows an entity yet, so that last read is
  made in the database; and its two seat assertions have not been seen red (the database refuses the lost-seat plant).
- **Criterion 8:** what is built and tested is the sentence on Sign up, which an invitee reads before creating the account. No
  invitation email, inviter's dialog or acceptance by an existing user exists yet; DESIGN draws their wording and POLY-129 builds them.

## What no run shows

- **The real box:** nothing was run on staging. `0027` has not been applied to staging's data (the unique constraint on
  `passkey.credential_id` fails the migration if duplicates exist), and seceng's M1 (which staging passkeys will not work with the
  button, K7) has not been run.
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
| Browser | 5.6 min, 115 tests | 7.7 min, 152 tests (`fe4ba03f`); 7.7 min, 155 (head) | **+2.1 min** (+37 tests in the first timed run, +40 on the head) |
| Unit set above | not timed on base | 94 s, 2587 tests | not measured |

One run each, so a few seconds either way is noise. In the 152-test run the two workers waited 722 s between them for the sign-in
service's real five-a-minute limit (`.auth/slot-waits.jsonl`; 455 s of it on `/sign-in/email`), which is the likely driver of the
growth (not isolated). The CI step's limit is now 10 min (`bc8263bc`); 7.7 min locally leaves little room for the browser cases the
next loops add.

## Follow-ups

- After the reset flow's enrolment, "Done" follows `next` to the passkey offer, which then asks "Use a passkey on this device?" of
  someone who created one a moment earlier (seen in "AC 1", which passes it with Not now). It is what the offer's rule says for a
  password sign-in; for design to judge.
- DESIGN `index.html` lines 734 and 766 quote the Sign up sentence without "multi-factor authentication:"; the build and
  `sign-up.html` have it. (The other lag found in Validate, the no-provider Sign in note, was fixed in `108c7e88`.)
- The shell's entity selector reads "No entity" on every ungated page: POLY-133.
