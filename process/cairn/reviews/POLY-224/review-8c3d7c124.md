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
