<!-- The reader's table for this store, as written on 2026-12-31. What the lead placed, and what it left, is in review.md. -->
# frontend-lead memory, sorted (POLY-284)

Read: the 14 files in `.claude/agent-memory/frontend-lead/` besides MEMORY.md, and the skills `frontend`, `design` (+ `references/captures.md`), `testing` (+ `references/suites.md`, `fixtures.md`), `verify`, `work-issue`. Line numbers are those of the tree at `af26cfb67`.

Rule used for a file with several lessons: the answer is for whatever is left after the covered and roster parts are taken out. A file whose every technical rule is in a skill is COVERED. A file with one technical rule left over is PLACE or PLACE-UNRECORDED for that rule, and the covered lines are listed beside it.

No file came out as plain PLACE: every rule left over has no failure stated in a record.

| file | type (from frontmatter) | answer | where or target | one-line lesson |
|---|---|---|---|---|
| `api-post-needs-json-body.md` | feedback | COVERED | `frontend/SKILL.md:23` | A bodyless changing `/api/v1` request still sends `{}` as JSON, or the hook answers 415; check one real answer. |
| `connections-window-lessons-poly-253.md` | feedback | COVERED | `frontend/SKILL.md:14`, `:15`, `:36`; `testing/references/fixtures.md:15` | Pop-over in a scrolling dialog body clips sideways; measure without scrolling; wait for the cards, not Save; New connection tests are `*-cases.ts`. Two small leftovers, see note 1. |
| `e2e-run-lessons-poly-218.md` | feedback | COVERED | `frontend/SKILL.md:16`, `:31`, `:33`, `:40`, `:41`, `:42` | Styled class as script hook; pin that holds by chance; look at every shot; `--repeat-each`; no `timeout` on macOS; scratch spec joins a running suite. |
| `feedback_no_request_clock_in_load_data.md` | feedback | COVERED | `frontend/SKILL.md:24` | Load data never carries the request's clock; the server writes the finished words. Dropped as roster: "qa edits its own test files; a test I think wrong goes to the lead". |
| `feedback_partial-push-carries-ancestors.md` | feedback | ROSTER | n/a | Pushing one sha pushes every commit under it, so a held commit goes out early. A commit is "held" only while another agent rules on it; one session pushes `HEAD` (`work-issue/SKILL.md:34`, `:73`). See note 2. |
| `feedback_read_after_the_fit.md` | feedback | COVERED | `frontend/SKILL.md:17` | Whatever depends on a fitted list height is read after the fit and on resize. |
| `feedback_server_day_vs_browser_zone.md` | feedback | PLACE-UNRECORDED | `frontend` → Timers, requests and load data | A day word computed during the server render comes out in the server's zone. The file itself says it was not checked since POLY-221, and the tree casts doubt on it. See note 3. |
| `feedback_whole-source-guards.md` | feedback | COVERED | `frontend/SKILL.md:22` (and `work-issue/SKILL.md:139` for `tests/layers` before the review) | A new timer or request means the whole web unit suite; the callback is an inline arrow that only writes state. |
| `form-build-lessons-poly-192.md` | feedback | PLACE-UNRECORDED | `frontend` → Gotchas. Rest covered at `frontend/SKILL.md:25`, `:26` and `design/SKILL.md:28` | Left over: a dialog that imports `$app/navigation`, once on a page, makes every SSR test of that page mock it. Dropped as roster: agreeing export names with qa, the lead freezing them. |
| `fresh-worktree-install.md` | feedback | ROSTER | n/a | A fresh worktree needs `pnpm install --frozen-lockfile --offline` before `tests/layers` and svelte-check. One session works in the main checkout; `work-issue/SKILL.md:18` stops on a linked worktree. |
| `popover-css-lessons-poly-222.md` | feedback | COVERED | `frontend/SKILL.md:12`, `:13`, `:15`, `:34` | Entry popovers inherit the cell's text rules; `--pop-max`, never `max-height`; shoot every popover state at 1280 and 390; a released stub lets the request through. |
| `rail-names-and-debounce-poly-225.md` | feedback | COVERED | `frontend/SKILL.md:18`, `:22`, `:44` | Rail name from `rail:sr-only`, never `aria-label`; run `shell.spec.ts`; debounce timer only writes state; real-route shots before done. |
| `screenshot-harness-traps.md` | feedback | PLACE-UNRECORDED | `frontend` → Browser tests and shots. Rest covered at `frontend/SKILL.md:33`, `:34`, `:35` and `design/SKILL.md:44` | Left over, two rules: a new page-level `role="status"` collides with existing `getByRole('status')` tests; resize an open dialog for the phone shot instead of a second pass through a rate-limited flow. |
| `worktree-shell-gotchas.md` | feedback | ROSTER | n/a. Scratch spec part covered at `frontend/SKILL.md:42` | Worktree Bash guard refuses compound git commands; bare `git stash` takes the shared stack. Two technical leftovers with no record, see note 4. |

Counts: COVERED 8, PLACE 0, PLACE-UNRECORDED 3, ROSTER 3, STALE 0.

## Notes

1. **POLY-253 leftovers, not in any skill and not in a record.** (a) a pop-over that can sit inside a mono column header takes `font-sans`; (b) a box-inside-dialog check also asserts a minimum count of pop-overs checked. Searched `process/cairn/issues/POLY-253.md` and `process/cairn/reviews/POLY-253/` (`seams.md`, `security-review.md`, `verdict-qa.md`) for `pop-?over|InfoPop|font|mono|count|clip|sideways|scrollInto`: no hit on pop-overs at all. So the two lines already in the skill that cite POLY-253 (`frontend/SKILL.md:14`, `:15`) rest on the memory file alone, not on the issue's record.
2. **Partial push.** The memory names two shas (6622eda8, 26c93567). Searched all of `process/cairn/` and `process/DECISIONS.md` for both shas and for `partial push|held commit|every commit under|reached origin`: nothing. If the lead wants it kept anyway it is a `work-issue` Gotcha and would be PLACE-UNRECORDED: "Pushing one sha pushes every commit under it: read `git log origin/<branch>..<sha>` before a partial push."
3. **Server day and browser zone.** The mechanism is still in the tree: `apps/web/src/routes/custodial-accounts/connections/+page.svelte:159` has `const now = $derived(new Date())`, and `dayOf`/`lastGoodLine` are in `apps/web/src/lib/connections/copy.ts`. But the C4 browser test (`apps/web/tests/e2e/connections-sync-cases.ts:44-58`) sets only the browser's `timezoneId` and asserts "yesterday"; nothing in `playwright.config.ts` or `serve.ts` sets the server's zone. If hydration kept the server's text as the memory claims, that test would be red wherever the server runs in another zone. Either the line is drawn client-side only or the claim is wrong. I ran nothing, so I cannot say which. The records state the intent, not a failure: `process/cairn/reviews/POLY-221/design.md:28` "the viewer's local calendar day, in the browser's zone", and `process/cairn/issues/POLY-221.md:57` "a sync 2 hours earlier across UTC midnight shows a date, never \"yesterday\"" (a UTC-day fault in `dayOf`, not a hydration fault). Recommend: do not place until someone checks it.
4. **Worktree shell leftovers.** (a) Mac `sed` is BSD: `sed -i` needs `-i ''`; use the Edit tool. General shell knowledge, no record. (b) In e2e fixtures, `SET session_replication_role = replica; DELETE …` works where TRUNCATE is refused; the tree uses the same switch (`apps/web/tests/e2e/serve.ts:160`, `:172`, `:185`). Searched `process/cairn/issues/POLY-205.md` and `process/cairn/reviews/POLY-205/` for `sed|stash|compound|heredoc|TRUNCATE|scratch`: the only hits are about the product's no-truncate trigger, none about a test run. The compound-git guard: `ls .claude/hooks` shows no hook by that name, and I did not trace which hook did it, so I have not called it STALE.

## Drafted lines

All three are PLACE-UNRECORDED: the wording is ready, the record is missing.

### `frontend` → Timers, requests and load data

- A day word ("yesterday") computed while the server renders is in the server's zone, not the reader's. Draw it in the browser, or set both zones in the test (POLY-221 C4; unchecked since, see note 3).

  Record: none states the failure. Nearest: `process/cairn/reviews/POLY-221/design.md:28` "the viewer's local calendar day, in the browser's zone". Searched `process/cairn/issues/POLY-221.md`, `process/cairn/reviews/POLY-221/*`, all of `process/cairn/` and `process/DECISIONS.md` for `timezoneId|server's zone|hydrat|time ?zone|local calendar day`.

### `frontend` → Gotchas

- A page that imports a dialog using `$app/navigation` needs `vi.mock('$app/navigation', …)` in every SSR test of that page (POLY-192).

  Record: none. True in the tree today (`apps/web/src/routes/custodial-accounts/page.ssr.test.ts:7`). Searched `process/cairn/issues/POLY-192.md`, `process/cairn/reviews/POLY-192/*`, all of `process/cairn/` and `process/DECISIONS.md` for `app/navigation|vi\.mock`: no hit.

### `frontend` → Browser tests and shots

- A new page-level `role="status"` collides with tests that ask for `getByRole('status')`: grep the e2e folder for it before adding one (POLY-206).

  Record: none. Searched `process/cairn/issues/POLY-206.md` and `process/cairn/reviews/POLY-206/*` for `status|unroute|hash|identical|cmp|stub`: the only `status` hits are the design's own use of the role (`frontend-seam.md:14`). The tree has 74 `role="status"` in `apps/web/src` and 42 `getByRole('status')` in the e2e folder, so the collision is possible.

- For a phone shot of a dialog, resize the open dialog to 390 wide: a second pass through the flow can hit the rate limit (POLY-221).

  Record: none. Searched `process/cairn/issues/POLY-221.md` and `process/cairn/reviews/POLY-221/*` for `resiz|rate.?limit|429|chevron|rotat`: only the chevron's side is recorded. Related and recorded elsewhere: `design/SKILL.md:40` (POLY-220, a capture script went on after a 429).
