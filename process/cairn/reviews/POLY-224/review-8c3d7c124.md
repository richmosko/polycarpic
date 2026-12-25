# POLY-224: review of the PDF build at 8c3d7c124 (seceng, 2026-12-24)

Read against Addendum 19's seven changes, with qa's tests at c7d660655. **Verdict: pass. No blocker; two low findings.**

| # | Change | Result | Evidence |
|---|---|---|---|
| 1 | Input through `env:`, fixed names | Met | "Render and stage" step: `DOCS` and `EVENT_NAME` through `env:`, globbing off, an unknown or empty list exits 1 before the render. 15 hostile inputs in `pdf-workflow.test.ts` |
| 2 | Job hardening | Met | `contents: read` only; the run's log shows `Contents: read` and `Metadata: read`. `persist-credentials: false`, no secret, no cache, 15 minutes, flat staging, 7-day retention |
| 3 | `mermaid-cli` pinned | Met | Read by script: all 202 lockfile entries have a sha512 and a `registry.npmjs.org` URL. `npm ci --ignore-scripts` is the only npm line. `mmdc` is called by path; no `npx` left. One package has an install script, `puppeteer`, and it does not run. The browser is `chrome-headless-shell@158.0.8127.88`, used at both sites |
| 4 | A failed diagram fails the run | Met | `print-pdf.mjs` throws on a failed `mmdc`, on no image, and on a missing `mmdc` |
| 5 | `--no-sandbox` on Linux only | Met | `SANDBOX_ARGS` at both sites, tested with the platform set to `linux` and `darwin` |
| 6 | Fetch script | Met | Repository, head repository, path, event, conclusion, ancestor and input diff are checked before the download; every entry is checked before the first copy; writes are by rename. It also refuses an untracked render input, which I had not asked for |
| 7 | `push` trigger | Met | `branches: ['**']`, `paths` as ruled, a test pins the fetch script's list equal, concurrency per ref, no `pull_request_target` or `workflow_run` |

## Findings

- **F1 (low, devops).** `print-pdf.mjs` line 144: when the page is not ready after 30 s it prints a warning and carries on, and `export-pdf.sh` shows that text only when the render fails. A half-loaded page can therefore become a PDF from a green run. It should fail, as a failed diagram does.
- **F2 (low, for a later issue).** `tools/pdf/package-lock.json` is a second lockfile. I found no audit step for it under `.github` or `infra/ci`, and did not trace whether Renovate covers it. The job holds no secret, so an old version risks a wrong PDF, not a credential.

## Notes

- **Longer PDFs from Linux fonts:** no security effect.
- CI draws diagrams with mermaid 12.4.1; the pages use the vendored 11.17.2. A look at the output is the lead's check.

## What was run

- `test_poly224_pdf_fetch.py` and `test_poly224_pdf_render.py`, sandboxed, on files identical to 8c3d7c124 (compared by blob hash): 32 tests OK.
- The log of run 51688383268 (push, head 8c3d7c124, success): read for the token scopes, the install, the browser build and five rendered PDFs.
- `gh run download` at full size: measured by devops, not by me.
- Not run by me: `pdf-workflow.test.ts`; any plant.

## Delta read: 8c3d7c124..8533ebe1b

- **F1 is closed.** A page that is not ready in time throws, and `export-pdf.sh` passes the failure on even when a later doc renders. Both are tested. `PRINT_PDF_READY_WAIT_MS` changes only the length of the wait; it cannot turn the failure off.
- **Addendum 20's conditions are met.** Read by script: every lockfile entry has a sha512 and an npm registry URL. There is one `mermaid`, 11.17.2, with the hash `scripts/vendor-mermaid.sh` holds. A test keeps version, hash and override equal to it.
- `pdf-fetch.sh` names the repository on the download, so the run that was checked is the run that is fetched.
- F2 is an acceptance criterion of POLY-272.

## Closing verdict at 15789d415

Covers 343ae1583..15789d415. The verdict for everything before that is in `review-2639b00d6.md`.

| Axis | Result | Evidence |
|---|---|---|
| Addendum 19 (PDF in CI), Addendum 20 (`mermaid`) | Met | Table and delta above |
| The committed `SECURITY.pdf` is the one CI rendered | Yes | seceng downloaded run 51690977432 again (push, 67cdc3890, success): its `SECURITY.pdf` has the same SHA-1 as the file at 15789d415. No render input differs between those two commits |
| Phone-approvals trial | Gate holds for what was run | Addendum 18. The unproven steps, 5b included, are a POLY-271 criterion |
| Nothing left over from the trial | Yes | No `settings.local.json` and no trial folder in the main checkout (seceng, 2026-12-24) |
| Settings block | Unchanged and as ruled | The `sandbox` object at 15789d415 equals `sandbox-block.json`. The user settings hold `strictAllowlist: true` and 145 hosts, no other `sandbox` key |
| Probe | Pass in both modes | Teammate: 27 PASS, 6 MANUAL, 0 FAIL (`probe-teammate-12c3b6af8.md`). Lead: 19 PASS, 0 FAIL at 4bbee6ed5, reported by the lead, output not committed |
| SECURITY C-99 | Matches the state above | Version 1.75.0. The Docker file route is closed by Colima's mount list, read from the running VM's configuration |
| WORKFLOW | Agrees with C-99 | PDF export, pulls that change `.claude/`, and the Docker limit |

**Not run by seceng:** the tests at this sha (qa reports 95 of 95 PDF tests green at 12c3b6af8), any planted fault, and full CI on 15789d415, which is the lead's.

**Open, none blocking the merge:**
- The Principal's answer on the user-wide host list. Until it comes, C-99 lists it under "Open limits (not accepted)", which is accurate.
- C-99's other open limits: Docker's network route, the shared pnpm store (POLY-267), the box install (POLY-269), the shared temp folder.
- No check reads Colima's mount list. If it returns to the default, the home folder is writable from a container again.
- POLY-271 and POLY-272.

**Verdict: pass at 15789d415, on condition that full CI is green on that sha.**

## Delta: 15789d415..f556e092f

- **Files changed:** SECURITY's page and PDF, DECISIONS, POLY-273 and this review. No code, test, workflow or settings file.
- **The CI condition is met.** Run 51692026063 on 15789d415: success, 22 of 22 jobs, read by seceng.
- **The user-wide host list is accepted by the Principal**, the GitHub token's reach in every sandboxed project included. C-99 (1.76.0) and DECISIONS say the same.
- **`SECURITY.pdf` 1.76.0 is the one CI rendered.** seceng downloaded run 51693956929 (push, ab1bac37f, success) again: same SHA-1 as the file at f556e092f.
- POLY-273 takes the missing Colima mount check and the managed-settings question.

**Verdict: pass at f556e092f, no condition outstanding.** Later commits that touch only the tracker need no new read.

## Delta: 8c2adfef0 (`scripts/cairn/prices.json`)

**Pass.** The commit adds two rows of numbers and the `retrieved` date to a data file that the cost scorecard reads; no code, permission, host or secret changes. seceng read Anthropic's pricing page on 2026-12-25 (UTC): all five rates match for both `claude-opus-5-6` and `claude-sonnet-5-6`. The other commit up to 6d8eab4ee touches the tracker and STATE only.
