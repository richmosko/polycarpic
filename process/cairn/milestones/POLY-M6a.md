---
id: POLY-M6a
name: Backup, Monitoring & Deploy Gates
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
---

**Cut from POLY-M6 on 2026-12-15** (`process/DECISIONS.md`). Infra files only, so it can run beside any product milestone. The filing rule on POLY-M6 applies here.

**Definition of done:** a bad migration can be rolled back by copying a pre-migration backup back into prod; the off-box bucket check runs daily; the self-check, the backup and deploy pings and the alert list are in place; the deploy follow-ups that gate prod are done. Each is shown on staging or a test box.

**Issues:** POLY-158 (rollback: copy back into prod), POLY-159 (daily off-box bucket check), POLY-103 (monitoring, heartbeat, alerts), POLY-165 (deploy follow-ups: before prod).

**Lanes:** up to three (backup scripts; monitoring; deploy scripts). POLY-158 and POLY-159 both touch the backup service and run in turn.

**Before the run (the Principal):** the accounts and keys only the operator can make (the alert service, the bucket's read key for the off-box job). Steps on real infrastructure wait for the operator and do not stop the other lanes.
