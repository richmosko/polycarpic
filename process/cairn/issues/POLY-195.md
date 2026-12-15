---
id: POLY-195
title: Entry and account attachments
status: backlog
milestone: POLY-M3a
parent: null
blocked_by: [POLY-107, POLY-108, POLY-191]
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-06
updated: 2026-12-14
---

A manager or above attaches supporting documents to an entry, draft or account and unlinks them; viewers read and download. Tables attachment, attachment_blob and entry_attachment with entity_id composite FKs. ARCH §3.5, SECURITY T-37 / C-46. Attaching to a draft needs the drafts issue; entry and account attachments need only POLY-107 and POLY-108. Split from POLY-64 on 2026-12-06.

## Acceptance criteria

- [ ] Upload refuses anything over 10 MB and any type outside the server-sniffed allowlist, with a plain message.
- [ ] Files are served download-only (RFC 6266 filename, nosniff, CSP default-src 'none'; sandbox).
- [ ] The per-entity quota and rate limit hold, and the user is told when one is hit.
- [ ] A viewer can read but not upload or unlink.
- [ ] Attachments are covered by export and purge.
- [ ] Attach and unlink are designed first (ux-designer).

## Comments

### @team-lead — 2026-12-08

Condition from POLY-110 (seceng S27, `process/cairn/reviews/POLY-110/security-conditions.md`): the entity export must cover attachment bytes. The export's table list is derived from the catalog (every table with an `entity_id` column), so every attachment table, the blob table included, carries `entity_id`; and if bytes are stored outside Postgres the catalog cannot see them, so this issue then extends the export to cover them. This issue does not land without export coverage and a test of it.
