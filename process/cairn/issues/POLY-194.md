---
id: POLY-194
title: Connection management
status: backlog
milestone: POLY-M2
parent: null
blocked_by: [POLY-64]
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-06
updated: 2026-12-06
---

The screens and jobs for managing a provider connection: the connect dialog (discover the provider's accounts, map each to a custodial account), unlink (enqueues a revoke job: the worker revokes at the provider, then deletes the row, ARCH §3.1), Sync now, and the per-entity import schedule (`entity_import_settings`). POLY-64 builds the server-side link and mapping path for the fake source; this issue builds what the user sees and the rest. Found as unhomed scope by the architect's split review on 2026-12-06.

## Acceptance criteria

- [ ] A manager or above links a connection from the UI and maps each discovered provider account to a custodial account, or leaves it untracked.
- [ ] Unlink revokes at the provider through a worker job, then deletes the connection; the job grant is revoked first.
- [ ] Sync now runs one poll for one connection and shows its batch result.
- [ ] The import schedule is set per entity and the worker follows it.
- [ ] A viewer sees connections and their state but no link, unlink or sync control.
- [ ] The dialog and controls are designed first (ux-designer).
