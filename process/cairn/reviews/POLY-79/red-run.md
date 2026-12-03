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
