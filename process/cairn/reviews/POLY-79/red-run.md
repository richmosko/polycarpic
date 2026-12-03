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
