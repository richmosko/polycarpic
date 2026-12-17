# POLY-190 staging steps (after the merge)

Every command is complete. `P` = the Principal runs it (it changes the box). `L` = the lead may run it (read-only). Nothing below prints a key or a password. Run the `laptop$` commands from the repository's main checkout.

Until step 3 is done, a hand-run `gate-check` prints `FAIL` lines (ruling §2). That is expected. The staging deploy itself does not run `gate-check`.

1. **L**: the merge has deployed. Migration 0063 applies by itself.
   `laptop$ ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops status'`
   Expect the `deploy staging` line `OK` on the merge commit. If it is still the old release, wait a few minutes and run it again. Do not go on until it is.

2. **P**: install the new operations bundle, from a clean checkout. Replace `<merge commit>` with the full 40-character sha of the merge on `main` (the lead gives it).
   `laptop$ git -C /Users/mosko/Projects/polycarpic fetch origin`
   `laptop$ /Users/mosko/Projects/polycarpic/infra/ops/install.sh polyops@staging.polycarpic.com --ssh-key ~/.ssh/polycarpic_ed25519 --commit <merge commit>`
   Expect `installed polycarpic-ops git-<12 hex> at /opt/polycarpic/ops/current (previous: git-<12 hex>)`, exit 0. Run twice it prints `already installed` and changes nothing.

3. **P**: re-run the staging database stage (this is what sets the role timeouts: it re-applies `roles.sql` and the login passwords from their files).
   `laptop$ ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops provision --stage database --project staging'`
   Expect `roles.sql applied on staging`, then `database stage (staging): 5 login passwords set`, exit 0. A `die` line (`provision: ...`, `roles.sql failed on staging`) means stop and tell the lead.

4. **P**: restart the services, because pooled connections keep the old role settings until they reconnect (`auth` too: `poly_auth` gains `lock_timeout`).
   `laptop$ ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops restart --staging auth web worker'`
   Expect `auth: healthy`, `web: healthy` and `worker: healthy` or `worker: running`, exit 0.

5. **L**: run the deploy gate.
   `laptop$ ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops gate-check --staging'`
   Expect exactly one line, `gate: pass`, exit 0. A `FAIL trigger ...: tgenabled = O, not A` line means 0063 is not applied; a `FAIL role ...` line means step 3 did not take; `gate: error (trigger list unreadable)` means the bundle is incomplete. Any of them: stop and tell the lead.

6. **L**: the status screen.
   `laptop$ ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops status'`
   Expect `STATUS GREEN` or only `WAIT` lines, and the `ledger staging` line reading either `<n> entities verified, oldest ...`, `<n> live entities, none verified yet (all under 8d old)` or `no live entities`.

**Not needed for staging.** The WAL heartbeat units (`polycarpic-walbeat.timer`) are for prod only, so the host stage is not re-run here: `provision-check` asks for them only on a box with a prod release. Before the first prod deploy, the host stage must be re-run with the full flag line of INFRA §7.1 step 11 (it installs them; `first-deploy prod` enables the timer). Staging has no backup and no WAL archive, so no drill applies to it.

## What I have not run

Every command above: I have no access to the box. The expected texts are read from `infra/ops/install_box.py`, `infra/provision.sh`, `infra/ops/commands/restart.py`, `infra/postgres/gate-check.sh` and `infra/ops/status/10_ledger.py`.
