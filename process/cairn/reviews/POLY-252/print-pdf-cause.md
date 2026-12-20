# POLY-264: causes of the two `test_print_pdf_cleanup` failures

Read from `gh run view <id> --log`.

## Run 47799009252 (2026-12-07 10:23Z): `test_a_normal_export_leaves_no_profile_dir`

- Log: `AssertionError: 1 != 0 : timeout waiting for DevTools endpoint`; the file ran 26.66 s.
- Cause: a slow Chrome start. The exporter then waited 20 s for Chrome's DevTools endpoint, and a cold Chrome on a loaded shared runner did not open it in that time.
- Already fixed before POLY-264 was filed: `88a70d8aa` (2026-12-07 14:40 PT, POLY-189 item 9) raised the wait to 60 s and made a timeout print what Chrome wrote. The run predates it; the message in the run has no "after N ms", which that commit added.
- No failure of this kind since.

## Run 50667133176 (2026-12-20 19:08Z, POLY-262): same test, line 221

- Log: the export itself exited 0 and wrote its PDF (the return-code and PDF assertions come before the failing one), then `['/tmp/print-pdf-Atj26L'] != []`.
- The folder's name is the exporter's own `mkdtemp("print-pdf-")`, so it is the exporter's profile and not another test's folder. The check already ignores `print-pdf-site-*` and `print-pdf-test-*`, and the other tests of the file run one after another in one process; no other test file starts the exporter.
- Cause (not seen directly: the log does not list the folder's contents): the profile was removed, then written again. `stopChrome` waited only for the main Chrome process, then `rmSync` ran; helpers Chrome started (zygote, GPU and network processes) were not waited for and could still write into the profile (`Default/Cache` and the like) after the delete. `rmSync` failing with ENOTEMPTY while they wrote was swallowed by its `catch {}` after 3 retries of 100 ms. The folder survived the 2.5 s the test waits.
- This is the same kind of fault POLY-79h fixed for the main process (`284e7e0f0`); the helpers were the part left over.
- Not reproduced on the Mac (headless shell, 3 runs under 12 busy loops) nor on a CI runner (20 of 20 under 6 busy loops, run 50678795696): the race needs a straggler outliving Chrome's main process, which is timing. So the cause is named from the code path and the log, and proven on a deterministic stand-in (below).

## Fix and proof

- `scripts/print-pdf.mjs`: Chrome is spawned as its own process-group leader; `stopChrome` signals the group, waits for the main exit, then SIGKILLs what is left of the group before the delete; `rmSync` retries 10 times instead of 3.
- Test `test_a_helper_that_outlives_chrome_cannot_recreate_the_profile` (`tests/workflow/test_print_pdf_cleanup.py`): real headless Chrome behind a wrapper that exits at once on TERM while a helper it started keeps recreating `Default/Cache` every 0.1 s.
  - Red on the exporter before the fix (Mac, real Chrome): `a normal export left its Chrome profile: [.../print-pdf-AcY6Ob]`, 1 failure in 2 tests; the existing slow-shutdown test passed on the same code.
  - Green after the fix: 3 runs of the whole file, 7 of 7 each.
- 20 runs in a row on a CI runner: see the issue comment (a loop inside one job step, removed again before the PR).
