---
name: export-doc
description: Renders an HTML doc (PRD / ARCH / SECURITY / INFRA / DESIGN) to a standalone, portable PDF in CI and fetches it — Mermaid diagrams included. Use when the user wants a shareable, server-free copy of a doc, a version GitHub can display inline (GitHub renders PDF but not the raw HTML), or a PDF to annotate. Optional argument: which doc(s) to export; defaults to all five.
---

# export-doc

Wrapper around `scripts/export-pdf.sh`. Produces a standalone PDF of a doc that:

- reads with **no local server** (double-click, email, drop in Drive),
- **renders inline on github.com** (GitHub shows PDFs but not the raw `index.html`),
- can be **annotated** in any PDF reader (Preview / Acrobat) for external-stakeholder review.

The in-repo review loop (the comment widget + `comments.md` + `/refine-doc`) stays the source of truth; PDF is an **export deliverable**, not an editable artifact.

## Usage

```
/export-doc              # export all five docs → docs/<DOC>/<DOC>.pdf
/export-doc PRD          # just the PRD
/export-doc PRD ARCH     # PRD + ARCH
```

## How it works (background)

The export runs in CI (`.github/workflows/pdf.yml`, read-only token), because headless Chrome cannot start inside the shell sandbox. The workflow runs `scripts/export-pdf.sh`, which serves `docs/` and drives Chrome through `scripts/print-pdf.mjs`. Diagrams are re-rendered with the **mermaid-cli** locked in `tools/pdf/` and injected as PNGs (Chrome's `printToPDF` won't paint inline `<svg>`); a diagram that fails to render fails the run. The result is one artifact, `pdf`, kept 7 days.

`scripts/pdf-fetch.sh` takes it: it checks the run, its source commit and every file, then copies only the named docs. It refuses a run whose render inputs differ from the working tree.

## Steps

### 1. Parse the argument

`$ARGUMENTS` is zero or more doc names from `{PRD, ARCH, SECURITY, INFRA, DESIGN}` (case-insensitive; normalize to upper). Empty → all five. Anything else → bail with the usage block above.

### 2. Get a run

A push that changes a render input starts a run (all five docs). Push the branch, then find the run for it:

```bash
gh run list --workflow pdf.yml --branch <branch> --limit 3 --json databaseId,headSha,event,status,conclusion
gh run watch <run-id> --exit-status
```

With no usable run (none for the current inputs, or the artifact expired), start one — this works only once `pdf.yml` is on `main`:

```bash
gh workflow run pdf.yml --ref <branch> -f docs="ARCH SECURITY"
```

### 3. Fetch

```bash
scripts/pdf-fetch.sh <run-id> <DOC ...>
```

### 4. Report

List each generated PDF with its path and size. Offer to open one with `/open-doc docs/<DOC>/<DOC>.pdf` or to commit the PDFs (so they render on GitHub).

## Notes

- **Committing PDFs is optional and a judgment call.** They're binary and re-generate on demand, so many projects gitignore them and attach to PRs instead. Commit them only when in-repo GitHub-inline viewing is the goal. Ask the user before `git add`-ing them.
- A local render outside the sandbox still works (`cd tools/pdf && npm ci --ignore-scripts`, then `scripts/export-pdf.sh <DOC ...>`), but is not the route: it needs a command outside the sandbox.
