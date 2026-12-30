# POLY-310 review

Risk script: `high`, surface gate (`.claude/`). One reviewer, a `Plan` agent started with `model: "fable"`. The reviewer ran the hook suite and read-only probes of the two hooks; it did not run the plants.

## Reviewed shas

- general: `fffc2da95`
- blocking open: none

## General reviewer

Three reads: `89d1517e6..29f965a65` (one blocking), `..7cf892afa` (none), `..fffc2da95` (none).

| Finding | Outcome |
|---|---|
| BLOCKING. The guard read the edited path against the hook file's own checkout, so an edit inside a linked worktree passed with no skill loaded | Fixed in `fd07f851d`: the path is read against the file's own checkout, guarded when that checkout belongs to this repository; fixture worktree and other-repository tests, two plants |
| NOTE. An upper-case folder name passed on this Mac's disk | Fixed in `fd07f851d`: the match ignores case; planted |
| NOTE. A newline in a file name passed | Fixed in `fd07f851d`: full match across lines; planted |
| NOTE. The log's name check admitted a trailing newline | Fixed in `fd07f851d`: full match; planted |
| NOTE. Directory-scoped skill names (with `/` or `.`) were never logged | Fixed in `fffc2da95`. The name is only ever JSON data, never a path |
| NOTE. The outside-checkout case could not fail; `.resolve()` and the no-cwd fallback had no plant | Fixed in `fd07f851d` and `fffc2da95`: another repository, a symlink into the checkout, a relative path with no cwd; each planted |
| NOTE. The default log path had no test | Fixed in `fd07f851d`; planted |
| NOTE. `.test.tsx` and `.spec.js` needed no testing skill | Fixed in `fffc2da95` by naming code extensions. The first fix (`*.test.*`) wrongly held `docs/api.spec.md` and a `.test.ts.txt` review file (second read); both now pass, tested |
| NOTE. `loaded()` ran once per skill | Fixed in `fd07f851d` |
| NOTE. `metrics_sync.sh` no longer stages a tracked log that was deleted locally | Left: harmless; the logs are append-only |
| NOTE. Ignoring case also holds `Tests/x.py` on a case-sensitive disk, where it is another folder | Left: no tracked path differs only by case; the block is cleared by loading the skill |
| NOTE. The metrics worktree is read against its own root; a leftover worktree folder with no `.git` passes | Left: neither holds source |
| NOTE. The log admits `a/../b` | Left: never used as a path |

Two acceptance criteria were reworded during the loop. The fourth said a missing log never blocks an edit; a fresh session has no log line and must be refused, so it now names an unmapped path, a path outside the checkout and a broken input. The sixth lost a stray phrase.

Two tests were changed after the red commit: the sync test (text read, then a run against a throwaway repository) and the odd-name test (each case now asserts the skill its own glob asks for; two plants had survived behind a neighbouring glob).

Plants: 27 of 27 caught on `fffc2da95` (`plants.json`).

Not checked by the reviewer: the plants, the live harness payloads (the hooks are inert until the settings lines exist), the settings command, CI.
