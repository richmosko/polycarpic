---
name: export-doc
description: Renders an HTML doc (PRD / ARCH / SECURITY / INFRA / DESIGN) to a standalone, portable PDF in CI and fetches it — Mermaid diagrams included. Use when the user wants a shareable, server-free copy of a doc, a copy to read on a phone, or a PDF to annotate. Run it only on request: doc PDFs are never committed. Optional argument: which doc(s) to export; defaults to all five.
---

# export-doc

Wrapper around `scripts/export-pdf.sh`. Produces a standalone PDF of a doc that:

- reads with **no local server** (double-click, email, drop in Drive),
- can be **annotated** in any PDF reader (Preview / Acrobat) for external-stakeholder review.

The in-repo review loop (the comment widget + `comments.md` + `/refine-doc`) stays the source of truth; PDF is an **export deliverable**, not an editable artifact. Doc PDFs are rendered on request and never committed. `docs/*/*.pdf` is ignored by git, so a fetched PDF stays on this machine (DECISIONS 2026-12-28, POLY-286).

## Usage

```
/export-doc              # export all five docs → docs/<DOC>/<DOC>.pdf
/export-doc PRD          # just the PRD
/export-doc PRD ARCH     # PRD + ARCH
```

## How it works (background)

The export runs in CI (`.github/workflows/pdf.yml`), with the locked renderer and a read-only token. The workflow runs `scripts/export-pdf.sh`, which serves `docs/` and drives Chrome through `scripts/print-pdf.mjs`. Diagrams are re-rendered with the **mermaid-cli** locked in `tools/pdf/` and injected as PNGs (Chrome's `printToPDF` won't paint inline `<svg>`); a diagram that fails to render fails the run. The result is one artifact, `pdf`, kept 7 days.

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

List each generated PDF with its path and size. Offer to open one with `/open-doc docs/<DOC>/<DOC>.pdf`, or to send it to the Principal's device.

## Notes

- **A PDF is never committed.** Every render input is in the repository, so any commit's PDF can be made again from that commit.
- A local render works (`cd tools/pdf && npm ci --ignore-scripts`, then `scripts/export-pdf.sh <DOC ...>`), but the CI render is the documented route.
