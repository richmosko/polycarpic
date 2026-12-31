# The 16 unrecorded lessons, tested against the tree

The Principal ruled on 2026-12-31: each lesson with no record is tested today; one that holds goes into a skill citing what was run, one that cannot be reproduced is dropped with the reason.

Tested on `feature/poly-284-memory-into-skills` at da4db3a99, on the Mac (Node 26.14, vitest 5.1.2, drizzle-orm 0.45.4, PostgreSQL 17.10 in a throwaway container, Chromium through Playwright).

Counts: placed 9, dropped 5, already covered 1, kept as the lead's note 1. Two halves of files sorted elsewhere were tested as well: one placed, one dropped. Eleven new lines in all.

| Store | File | Answer | What was run, and the result |
|---|---|---|---|
| architect | feedback_count-rows-across-every-migration | placed: `architecture`, Read the database as it is now | `git log -1 cf0318deb`, a commit on `main`: its message states the miscount (0054 had added a row to the base template). |
| backend-lead | feedback_drizzle_desc_nulls_last | placed: `architecture`, A constraint, a trigger form, an index | Read `drizzle-orm/pg-core/columns/common.js`: `nulls: this.config.nulls ?? "last"`. Both descending indexes in `packages/db/src/schema/import.ts` use `.desc().nullsFirst()`, and 0065 prints `DESC NULLS FIRST`. |
| backend-lead | feedback_repeated_expr_group_by_position | placed: `backend`, Gotchas | `PREPARE` of `SELECT greatest(d, $1) … GROUP BY greatest(d, $2)` answered 42803; the same read with `GROUP BY 1` ran. |
| backend-lead | feedback_pathspec_skips_untracked | placed, two lines: `work-issue`, Gotchas and `backend`, Gotchas | Scratch repository: `git commit -- d` exited 0 and left `d/new.txt` untracked; naming the new file was refused. `node pp.ts` with a parameter property exited 1, ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX; the control with a declared field ran. |
| backend-lead | feedback_new_wire_field_carries_its_fixtures | dropped: a check already catches it | `.github/workflows/ci.yml`, the lint job's Types step, runs `turbo run typecheck` on any node change, and `pnpm pre-pr` runs the lint job's steps. |
| frontend-lead | form-build-lessons-poly-192 | placed: `frontend`, Gotchas | Removed the `$app/navigation` mock from `custodial-accounts/page.ssr.test.ts`: 7 passing tests became a failed file with no test run. File restored. |
| frontend-lead | screenshot-harness-traps | placed in part: `frontend`, Browser tests | Chromium: `expect(page.getByRole('status')).toHaveText(…)` passed with one status and failed with two. 31 unscoped reads in `apps/web/tests`. The second rule (resize an open dialog for the phone shot) is a technique and was not tested: dropped. |
| frontend-lead | feedback_server_day_vs_browser_zone | dropped: the tree contradicts it | The C4 browser test (`connections-sync-cases.ts`) sets only the browser's zone, picks it from the hour of the run, and is green in CI at any hour. A day word held in the server's zone would make it red. Not run again today. |
| qa-engineer | qa-loop-lessons | placed in part: `testing`, Gotchas | A `console.log` in a green vitest test printed nothing; with `--silent=false` it printed. Dropped: the 198.18 range note (fixed in `client-address.ts`, whose comment now says a run survives about 127 reds); the founder seat in replica-mode plants (not reproduced; the standing fixture seats founders through the trigger, `tests/db/chart-templates-backfill.test.ts`:44). |
| qa-engineer | measure-bounds-with-logging-matchers | dropped: a method, no rule | The method is on record at `process/cairn/reviews/POLY-187/row14-timing.md`. Not run again. |
| qa-engineer | reproduce-ci-flakes-under-load | dropped: its advice is wrong on this machine | `colima ssh -- mount` shows one shared folder, `/tmp/colima`; the note says the home folder is shared. The ten-run method was not run. |
| seceng | user_principal_non_expert | kept as the lead's note | Nothing in the tree to test. The lead's own notes hold it (`user-security-first`, `user-decision-style`). A `user` note: the store's copy is not deleted without the Principal's word. |
| ux-designer | feedback_shot_waits_for_content | already covered | `frontend/SKILL.md`, Browser tests and shots: "A shot taken right after opening a row waits for its content". |
| ux-designer | feedback_per_role_page_data | dropped: not reproducible | Viewers were given the schedule read during POLY-204, so the null no longer exists. The rule in kind is in `design`, A drawing that can be built (POLY-206). |
| ux-designer | reference_state_generator | placed: `design`, Gotchas | `chart-of-accounts.html`: 58 states, 53 lines over 20 KB, the longest 87 KB. |
| ux-designer | feedback_concise_dialog_controls | placed: `design`, A drawing that can be built | The built connect window has the checkbox and the per-row cards (`apps/web/src/lib/connections/map-cards.ts`). The rejected drawings are in no record; the line cites the approved one. The Principal's own preference. |

## Halves of files sorted elsewhere

| Store | File | Answer | What was run, and the result |
|---|---|---|---|
| seceng | feedback_verify-pins-without-containers (the pin half) | placed: `infra`, Images | `docker buildx imagetools inspect postgres@sha256:b60e9004…` resolved. By tag, `postgres:17.12` now answers 00bac32e…: the tag has moved since the pin, which is why the line says to look up by digest. |
| backend-lead | feedback_new_fields_cross_the_contract (the schemas half) | dropped: not reproduced | No test was found that compares a route's answer with its schema; routes answer through `reply`, which does not parse. |

## Seen on the way

`infra/postgres` pins `postgres:17.12` at a digest the tag no longer points to. The pin is doing its job; the image is as old as its pin (`infra`, Images, POLY-167).
