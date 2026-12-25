# POLY-269 security verdict at `7e85a76dd`

seceng. **PASS, no open findings.** `install.sh` was reviewed at `332fb9966` and is the same at `7e85a76dd`; the commits after it change tests, SECURITY, PDFs and tracker text.

| Rulings | Result | Evidence |
|---|---|---|
| 1, 3: hashes piped from git, git's status kept | pass | `git_hash` in `install.sh`. Plant "hash the temp files": the two swap-before-hash tests fail. `7e85a76dd` makes each `git show` and `git archive` call fail alone: git's exit code, no ssh. The first review passed this row on tests that did not separate the calls; qa-269 found the gap |
| 2, 4: both hashes checked before any ssh; tool fallback | pass | `test_install_box_check.py`: six bad-hash forms, a bad bundle hash alone, `shasum` where `sha256sum` is missing |
| 5: the checker is a literal in the ssh command | pass | read; only the hashes, id and host vary, each validated; the text holds no single quote |
| 6: a swapped `install_box.py` | pass | Plant "comparison dropped": 3 tests fail, the never-runs canary among them |
| 7: a swapped, cut or empty bundle; an id already installed | pass | Plant "comparison dropped": 7 tests fail |
| 8: `install_box.py` unchanged | pass | no diff from `070dbfca6` |
| 9: 64 MiB cap | pass | its test is one of the 7 above |
| 10, 11: exit 5, one line, no switch; the installer's own exit code passes through | pass | read, and the tests for each |
| 12: guard, its tests and the skip rule removed | pass | no reference left in `infra`, `tests`, `docs`, `.github` or the skills |
| Text: INFRA, `infra/README.md`, WORKFLOW | pass | read; they match the build and SECURITY C-99 |
| 5 to 7 with real root and sudo | pass | CI run 51719832699 on `7e85a76dd`, 22 of 22 jobs green. In `provision`, both swaps are refused, and both controls land the same swap as root once the comparison is taken out |
| PDFs | pass | the committed INFRA and SECURITY PDFs are byte-identical to the artifacts of pdf run 51717716237 (on `ff832197b`); no render input changed since |

Run on this Mac at `332fb9966`: the four `test_install*` files, 49 tests, all pass; `shellcheck -x` on `install.sh`, clean. The three plants were each run alone and reverted.

What the fix does not stop is in `ruling.md` and SECURITY C-99, under R-46. No new or wider risk row.
