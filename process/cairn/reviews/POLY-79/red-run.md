# POLY-79c red runs

## Slice 1: request checks (POLY-79e), base 01153013

Both files run alone against unmodified `serve-docs.py` / `server.py`.

| Command | Result |
|---|---|
| `python3 -m unittest discover -s tests/workflow -p test_docs_server_request_checks.py` | 11 ran, 7 red, 4 green (positives) |
| `cd scripts/cairn/tests && python3 -m unittest test_server_request_checks` | 11 ran, 8 red, 3 green (positives) |

Red assertions, each the status the fault should have refused: foreign / null /
other-port Origin `200 != 403`; text/plain and missing Content-Type `200 != 415`;
foreign Host on POST, GET and the SSE stream `200 != 421`. The docs server file
also asserts no `comments.md` is written; the board file asserts no issue file
is created. Mutation routes with a foreign Origin give `400 != 403` today (no
Origin check; the body is rejected first).

Green today, must stay green: same-origin JSON POST (127.0.0.1 and localhost),
POST with no Origin, `application/json; charset=utf-8`, GET with the right Host.

## Existing tests the fix will touch (builder, POLY-79e)

Every existing POST sends `Content-Type: application/json` through urllib, which
sends `Host: 127.0.0.1:<port>`, so none needs a header change. Two raw-socket
GETs send `Host: 127.0.0.1` with no port and will draw 421 under the ruled Host
rule: `scripts/cairn/tests/test_server.py:49` (`_sse_connect`, used by the SSE
tests) and `scripts/cairn/tests/test_multi_root.py:671`. Fix: send
`Host: 127.0.0.1:<port>`. Those files are outside POLY-79e's paths; the lead
decides who edits them (qa can, once the fix lands).

## Slice 2: guards (POLY-79f), base c2e582de (code unchanged since 01153013)

Each file runs alone: `cd scripts/cairn/tests && python3 -m unittest <module>`.

| Module | Ran | Red | Green (positives and mutation guards) |
|---|---|---|---|
| test_guard_push_poly79 | 13 | 8 | 5 |
| test_guard_commit_merge | 11 | 7 | 4 |
| test_feature_branch_invariant (new class) | 3 new | 2 | 1 |

Red assertions: evil merge out of scope `0 != 1` (path asserted); evil merge leaked
hand-off `0 != 1`; add-then-revert and mixed report lack "still in history" /
"in the net diff"; own and sibling issue file `1 != 0` naming the file; `--head`
`2 != 1` and `2 != 0` (flag unknown); conflicted merge of main `1 != 0` in the main
checkout and in a linked worktree (guard names @C, @D, which main already holds);
typed-in foreign headers: refused today but the message also accuses @C (the
test asserts only @E, @F are named); octopus-reachable `1 != 0`; done-flip in a
linked worktree committed with exit 0; the pre-commit shim under an absolute
hooksPath runs the main checkout's cairn.py (`FROM-WORKTREE-CAIRN` not found);
lettered branch `feature/PT-1a-*` "does not look like feature/<id>-<slug>".

Green today and held as guards: parent issue file, other assignee's issue file and
archived issue file still refused; merge of main with no changes passes; main
checkout done-flip and non-done flip in a worktree pass; shim with no cairn.py
exits 0; non-feature branch refused.

Not red today, by construction: test_merge_head_forged_to_an_unreachable_sha_is_refused
passes on today's code, which ignores MERGE_HEAD. The octopus-unreachable test is
red today only through its `@C` assertion. Neither shows the fault (accepting a parent
without the remote-tracking check). I will mutate the builder's fix (accept any
MERGE_HEAD parent) and record both red once 79f lands.

Test-shape notes for the builder: the ruling refuses on more than one added
author, so the foreign-header cases type in two authors (@E, @F); a single
foreign author is not refused under that rule. The done-flip refusal message must
contain the file path, "done" and "main checkout".

## Slice 3: tracker write path (POLY-79g), base c2e582de (code unchanged)

`cd scripts/cairn/tests && python3 -m unittest test_tracker_write_path`: 23 ran, 14 red, 9 green.

Red (each assertion is the refusal that does not happen today, `0 == 0` = exit 0 with the file written):
`cairn new` in a linked worktree, a sub-issue letter there, `--data-dir <worktree>` run from the main
checkout, the board `POST /api/issue` on a worktree data dir (no HTTPError raised); `cairn set status=done`
in a worktree, with the worktree data dir from main, on a milestone record; `cairn close` with the
worktree data dir from main; the board issue and record POSTs of `status: done`; `--priority high`
accepted; no cross-branch duplicate warning from `cairn check` or after `cairn new`; a stem in both
issues/ and archive/issues/ gives `check` exit 0.

Green (positives): main checkout allocates, no git allocates, `--priority P2`, `set status=done` in the
main checkout, a non-done set in a worktree, the board done-POST in the main checkout, same-title refs and a
stem already on origin/main give no warning, the fixture alone passes `check`.

Message contract the tests assume (builder): allocation refusals contain "worktree" and "lead"; done-flip
refusals contain "main checkout"; the duplicate warning contains "warning", the stem and both
`origin/<branch>` names; the priority refusal names the value and "P1". Exit code is any non-zero.

Not covered: the close-cost under-count has no test until its cause is measured (the 79g item allows
"recorded as unexplained").

## Slice 4: test-run guard, skill text, PDF exporter (POLY-79h), base c2e582de (code unchanged)

| Command | Ran | Red | Green |
|---|---|---|---|
| `cd scripts/cairn/tests && python3 -m unittest test_test_run_guard_discover` | 23 | 11 | 12 |
| `cd tests/workflow && python3 -m unittest test_poly79_skill_and_brief_text` | 4 | 3 | 1 |
| `cd tests/workflow && python3 -m unittest test_print_pdf_cleanup` | 3 | 2 | 1 |

Guard: red are the eight allowed forms (`-s X`, `-sX`, `--start-directory X`, `--start-directory=X`,
positional, CI's `-s X -t X`, `./X/`, a `cd` prefix) refused with exit 2 today, two chained allowed runs refused,
every CI `discover -s` dir refused, and the coupling test (no closed list exists yet). Green today and
held as mutation guards: `..`, absolute, prefix and sibling dirs, `discover -s tests`, `run_tests.py`,
two `-s`, positional plus `-s`, and an allowed run chained with a full-suite run in either order.
The coupling test finds the closed list by value (exactly one tuple, list or set module attribute containing
`tests/infra/ops`) so the builder can name it freely.

Skill text: red are merge-pr and finish-feature (no statement that the lead commits from the main checkout,
nor that `git -C <worktree>` takes the worktree's identity) and WORKFLOW.md (no role-name-exactly rule with
the mailbox-suffix exception). Green: start-feature has no suffixed git name.

PDF exporter: with a fake Chrome that creates its `--user-data-dir`, SIGTERM and SIGINT sent to
`print-pdf.mjs` leave `/tmp/print-pdf-<pid>-<ms>` behind (`True is not false`), and SIGTERM leaves the fake
Chrome running is asserted too (not reached; the first assertion fails). Green control: Chrome exiting
early cleans up. The test removes anything it leaves.

Not yet written (79h): loop-stats per-runner comparison, CI-artifact ingest in finish-feature, and the load-sensitive
watchdog test. The ruling gives no seam for them; asking the lead below.

## Slice 5: pre-push hook (POLY-79i), base c2e582de (`.githooks/pre-push` does not exist)

`test_hook_pre_push.py` (28 tests, real `git push` to a bare origin through the shim and the real engine).
Because the shim does not exist, the red run uses a permissive stand-in so the failures are the refusal
assertions and not a missing file: `PRE_PUSH_SHIM=<scratchpad>/permissive-pre-push` (`#!/bin/sh`, `exit 0`),
`cd scripts/cairn/tests && python3 -m unittest test_hook_pre_push`: 28 ran, 18 red (`0 == 0`: the push
succeeded where it must be refused, or the warning / "merge main" / engine marker text is absent), 10 green.

Red: stray file by a role author; lead pushing a teammate's stray commit; agent-email author with no family
issue; pushed sha other than HEAD; suffixed, non-role and missing worktree identity; local-scope `user.name`;
`paths:` widened in the working tree only; issue absent from the remote copy; linked worktree without a
remote-tracking ref; no-ref fallback warning in the main checkout; `worktree-*` remote ref, also through
`push.default=current`; non-fast-forward; the hook running the linked worktree's own `cairn.py` under an
absolute `core.hooksPath`; "merge main" for a missing subcommand and a missing `cairn.py` in a linked worktree.

Green positives: clean push, the lead's own commits, two assignees, role-named worktree identity, tag, delete,
`phase/*`, main checkout without `cairn.py`, `phase/*` from a tree without the subcommand, non-feature
pushes never call cairn.

Message contract: refusals name the stray path, the author name or worktree name, "you hold no issue",
"git fetch origin", "fast-forward", "user.name", "identity", "merge main", and the `worktree-*` ref.

## Slice 6: CI ingest and per-runner loop-stats (POLY-79h, addendum 1), base d430104c

Ingest: `INGEST_SCRIPT=<do-nothing script> cd scripts/cairn/tests && python3 -m unittest test_ingest_ci_runs`
(the script does not exist; the stand-in makes the failures assertions): 11 ran, 8 red, 2 errors (the
ledger / gh log file the test reads was never created), 1 green (nothing-to-do exits 0). Red: four lines
not appended and extra keys not dropped (`0 != 4`), no dedupe, in-progress run downloaded, `who != ci`
and non-`ci:` runner not rejected or named, gh failure not exit 1, `GITHUB_ACTIONS=true` not refused
(`0 == 0`), no ledger written. The stub is passed with `--gh`; `GITHUB_ACTIONS` is removed from the child
environment except in its own test.

Loop-stats: `cd scripts/cairn/tests && python3 -m unittest test_loop_stats_per_runner`: 10 ran against
unchanged code; the scalar mixes runners today (`70.0 is not None`, `4.0 is not None`), the by-runner keys
are absent (KeyError), the text lines are absent, `scorecard` lacks both keys.

Close-cost: no test; the architect's measurement comes first.

## Slice 7: newline as a chain break and short-option cluster (POLY-79h, seceng follow-ups 1 and 2), base 284e7e0f

`cd scripts/cairn/tests && python3 -m unittest test_test_run_guard_discover`: 31 ran, 5 red. Red on the fault:
a dotted target on line 1 followed by `discover -s tests` on a later line passes (`0 != 2`); a `-p` run on line 1
followed by the same passes (`0 != 2`); `discover -s tests/infra/ops -vstests` passes (`0 != 2`). Red on the
positives that follow from per-line segments: two allowed runs on two lines are refused, and a heredoc body
quoting a full-suite command is treated as a command. Green: an allowed run on line 1 followed by a full run
is refused; a narrowed run then `git status`, and a newline inside quotes, pass.

## Slice 8: literal runner buckets (POLY-79h, architect review F1/F2), base 991f38c1

`cd scripts/cairn/tests && python3 -m unittest test_loop_stats_per_runner`: 14 ran, 6 red against the build,
which folds every non-`ci:` runner into "local". Red: `{'local': -6.0, ...} != {'run_tests': -6.0, ...}`; a
`unittest` runner lands in the same bucket as `run_tests` (`{'local': 230.0}`, the cross-suite subtraction);
the scalar reads all non-ci records (`-5.0 is not None` for runner-less records, `30.0 is not None` for
`unittest`-only); the jobs-group test errors on the missing `run_tests` key. Green: ci runners never diffed
against each other, counts, empty file, text lines.

## Mutation runs for the merge baseline (POLY-79f), build 694b12b4

Green at 694b12b4: `test_guard_push_poly79` and `test_guard_commit_merge`, 24 tests.
Mutation, never committed: in `guards.py` `_accepted_merge_parents`, the reachability test
`if c.returncode == 0 and c.stdout.strip():` replaced by `if True:` (accept every MERGE_HEAD parent).
`cd scripts/cairn/tests && python3 -m unittest test_guard_commit_merge.ForgedOrUnreachableParentTests`: 3 ran,
2 red. `test_merge_head_forged_to_an_unreachable_sha_is_refused`: `0 == 0` (the commit with a forged parent
went through). `test_octopus_with_one_unreachable_parent_is_refused`: `0 == 0`. The reachable-parent octopus
test stays green. The edit was reverted by hand; `git status` clean and the three tests green again.

## Slice 9: false refusals of a real merge of main (POLY-79f, architect review F3 and F4), build 694b12b4

`cd scripts/cairn/tests && python3 -m unittest test_guard_commit_merge.MergesBringingRenamesAndDoneFlipsTests`:
4 ran, 4 red. F3: a clean merge of `main` that archived PT-1 with comments by @C and @D is refused
(`1 != 0`, "stages comments by @C, @D"); the paired case (foreign @E, @F typed into that merge) is refused
but also accuses @C. F4: in a linked worktree a clean merge of `main` carrying `status: done` for PT-1 is
refused (`1 != 0`, "sets status: done in a linked worktree"); the paired case (PT-2 flipped to done in the
merge, done in no parent) is refused but also names PT-1. The fixes must keep both paired refusals and drop
the accusation of what `main` brought in.

## Slice 10: foreign header in a linked worktree (seceng 79f review), build 694b12b4

`cd scripts/cairn/tests && python3 -m unittest test_guard_commit_merge.ForeignHeaderInALinkedWorktreeTests`:
5 ran, 2 red. A teammate worktree (`git config --worktree user.name teammate`) committing a comment by
`architect`: exits 0 today (`0 == 0`, must be refused naming @architect); a foreign `architect` header typed
into a merge of main in a worktree: `0 == 0`. Green and held: the teammate's own header passes; the main
checkout still accepts one foreign author; headers in an accepted merge parent do not count.

## Test data change for 79g (no assertion weakened)

The shared fixture archives PT-9, and six test_estimation tests write a live PT-9; the ruled error for one
stem in both `issues/` and `archive/issues/` refuses that. `drop_archived_pt9` removes the archived copy from
each affected test's own copy of the fixture (CheckEstimationFieldsTests, CostAxisCheckTests,
CloseCommandTestBase). `python3 -m unittest test_estimation`: 81 ran, OK, at the pre-79g code too.

## Slice 11: comments and line continuations in the test-run guard (seceng review of e39dab6c), hooks at d00beac2

`cd scripts/cairn/tests && python3 -m unittest test_test_run_guard_discover`: 37 ran, 4 red (`.claude/hooks`
identical at d00beac2 and the tree under test). An apostrophe in a `#` comment on line 1 followed by the full
run on a later line passes (`0 != 2`), likewise a double quote; a backslash-newline inside a sanctioned
discover is refused (`2 != 0`), and so is a sanctioned run followed by a `# comment`. Green and held: a `#`
inside a word is not a comment; a backslash-newline does not hide a second start dir. Heredoc bodies and
`-c` strings are not tested (recorded known limit).

## Slice 12: the author is read from the commit identity (seceng review of f3f0a513)

`cd scripts/cairn/tests && python3 -m unittest test_guard_commit_merge.ForeignHeaderInALinkedWorktreeTests`: 7 ran,
1 red at f3f0a513. With `user.name architect` in the worktree and `GIT_AUTHOR_NAME=seceng` in the environment, a
staged architect comment commits (`0 == 0`); the guard reads `git config user.name`, not the author the commit
will carry. Green: config and environment agreeing on the comment's author passes.

## Slice 13: author holding several issues in the family (architect F6), hook at f78a5b25

`cd scripts/cairn/tests && python3 -m unittest test_hook_pre_push.AuthorHoldingSeveralIssuesTests`: 3 ran, 1 red.
devops-engineer holds PT-79 (docs/**), PT-79e (src/**) and PT-79h (scripts/**); one commit in each: refused
today (`1 != 0`, "guard-push: outside paths", each issue judged on its own scope). Green and held: a commit
outside all three is refused and named (`lib/stray.py`), and qa-engineer's `tests/**` is not in the union.
The family sits in the seed commit (`seed_extra`): see the finding below.

Finding at f78a5b25 (not covered by a test): a push whose commits FILE a new sub-issue is refused, even
for the lead (`pre-push: PT-79h is in your working tree but not in origin's copy ... run git fetch`), because the
new issue file is not yet in the remote-tracking copy. Filing sub-issues on the feature branch is the lead's normal move.

## Slice 14: filing a new issue is not staleness (lead's rule), hook at f78a5b25

`cd scripts/cairn/tests && python3 -m unittest test_hook_pre_push.FilingANewIssueTests`: 3 ran, 1 red. The lead
filing PT-79d from the main checkout is refused today (`1 != 0`, "PT-79d ... run git fetch origin"); red. Green and
held: the same push from a linked worktree, and an agent-authored commit adding an issue file pushed from the main
checkout, are both refused naming PT-79d and "git fetch origin".

## Slice 15: F6 corrected, parent paths not unioned; malformed paths in a held issue (hook at c8c44303)

`cd scripts/cairn/tests && python3 -m unittest test_hook_pre_push`: 42 ran, 1 red. A sub-issue holder's commit
inside only the parent's `docs/**` passes today (`0 == 0`): the parent is unioned in. Green and held: two
sub-issues' paths pass, a stray and another author's paths are refused and named, a parent-only holder is judged
on the parent, and a scalar, a non-string entry and an invalid glob (`a**b`) in a second held issue are each refused with a
message naming PT-79h and no traceback (that build, c8c44303, is already in).

## Slice 16: vendored Mermaid bundle hash; every diagram parses (architect, review of 32dc13e5)

`cd tests/workflow && python3 -m unittest test_docs_mermaid_linebreaks`: 3 ran, 2 red. `EveryDiagramParsesTests`:
ARCH renders "Syntax error in text" (§3.1c, `;` in a sequence-diagram Note); SECURITY and DESIGN clean.
`VendoredBundleIntegrityTests`: `docs/_assets/vendor/mermaid.min.js.sha256` does not exist yet (path proposed to devops-79).

## Slice 17: docs CSP and the pages under it (seceng, review of 32dc13e5), at 5fd56708

`cd tests/workflow && python3 -m unittest test_docs_csp_pages`: 6 ran, 4 red. Inline `<script>` bodies in
DESIGN styled screens (e.g. sign-in-second-step.html line 9); 92 inline `onclick=` attributes, all in DESIGN;
the served CSP is `script-src 'self'; connect-src 'self'`, missing `object-src 'none'`, `base-uri 'none'`,
`frame-ancestors 'none'`; `sign-in-second-step.html#wrong` shows no `is-shown` state in headless Chrome's DOM
(the CSP blocks the inline switcher). Green: a page count sanity check and the scanner's positive control.
