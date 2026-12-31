# POLY-314 review

Risk script: `high`, surface gate (`.claude/`, `tests/workflow/`). One reviewer, a `Plan` agent started with `model: "fable"`. It ran nothing but `risk.py`: it read the diff, the tests' code and each cited record.

## Reviewed shas

- general: `a77c0a0e9`
- blocking open: none

## General reviewer

Two reads: `fb007479d..b0f306a85` (one blocking, six notes), `b0f306a85..a77c0a0e9` (none blocking, three notes).

| Finding | Outcome |
|---|---|
| BLOCKING. Criterion 5 unmet: nothing in the range named the skill's first use on a real screen issue as owed to POLY-282 | Fixed in `1a9024377`: a comment on POLY-282. STATE's Next line names it in the closing commit |
| NOTE. No refused `.svelte` case under `routes/`: the glob narrowed to `lib/` would pass | Not planted on the old tests: the reviewer's reading was plainly right. Fixed in `1a9024377`, two route cases; the plant is caught |
| NOTE. Nothing bounded the svelte and css globs from outside the web app | Fixed in `1a9024377`: files under `scripts/cairn/dashboard` and `docs/_assets` pass; plants caught |
| NOTE. The citation test selects only `- ` lines, so a fifth numbered step with no issue would pass | Fixed in `1a9024377`: the order's four steps are pinned by number and section; plants caught |
| NOTE. The test proves a cited issue exists, not that its record holds the failure. POLY-192 is a condition met before the build; POLY-205 not found | POLY-192 reworded as the ruled hazard in `1a9024377`. POLY-205 is `security-conditions.md:119` (A6); the reviewer confirmed it at the second read: 15 of 15 hold. The hand check stays the proof |
| NOTE. The map left out user-visible files that are neither `.svelte` nor `.css`: `error.html`, `app.html`, the mail templates | Taken in `84a1d3ad1`: `apps/web/src/*.html` and `packages/mail/src/templates.ts` are mapped, with tests and plants |
| NOTE. The 80-line budget has no plant; two test paths were not real files | Paths are real files and asserted so in `84a1d3ad1`. The budget has no plant: the assertion is direct and the file is 45 lines |
| NOTE (second read). A rule written as a plain paragraph is still not selected by the citation test | Left: no test can tell a rule from prose. The paragraph under "The check of a built screen" states the form of the check and is read by the reviewer of any later change |
| NOTE (second read). Three paths in the guard test lack the `is_file` assertion the others got | Left: all three exist; a later rename would show in the mapped-path test for `templates.ts` |
| NOTE (second read). The html bound is proved only by docs paths: `apps/web/src/**/*.html` would pass | Left: no nested html file exists, and the wider glob refuses more, not less |

Lessons left out of the skill because their issue records do not hold the failure (they stay in `.claude/agent-memory/ux-designer/` for POLY-284): the per-row dialog controls (POLY-253), outcomes drawn before a ruling and the label selector (POLY-192), per-role page data (POLY-204), the state generator (POLY-210), a shot that did not wait for content (POLY-262), the missing browser tool (POLY-220), design changes sent to one builder (POLY-223), slicing a tall shot (POLY-63), a verdict from page source.

Tests changed after the red commit: the order test reads a numbered step (a plant survived: a rule below held both words); the older guard test's "frontend only" screen case moved from a `.svelte` file to a script, because a `.svelte` file now needs both skills.

Plants: 27 of 27 caught on `a77c0a0e9` (`plants.json`). One plant's match names a neighbouring assertion of the same test, which fires first.

Capture commands: the desktop shot, the thumbnail and `?dark` were run on 2026-12-31; the phone-width and tall-page recipes were not, and the reference says so.

Not checked by the reviewer: the test and plant runs, the capture commands, CI. The guard is inert until the settings lines of POLY-310 exist, so no live refusal has been seen.
