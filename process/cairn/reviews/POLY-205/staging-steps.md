# POLY-205 staging steps (ruling §8, §10)

Every command is complete. `P` = the Principal runs it (it changes the box or makes a secret); `L` = the lead may run it (read-only). Nothing below prints a key. The login is `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com`. Not run by me: I have no access to the box.

**Departure from ruling §8 step 2.** `provision --stage host` needs `--target` and `--domain`, and a rerun with fewer flags than the first run may change the mail and alert files. On this box `init-keyring --staging` makes `web/credential_public_key` itself (the directory exists), so the provision rerun is not needed here; a new box gets the `none` files from `provision`. If you want it anyway, read the domain first (step 0) and ask me for the full flag line.

0. **L** (read-only, before anything): confirm what the box holds today.
   `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops list-secrets --staging'`
   Expect `worker credential_keyring set 0440 root:10102 44` (the 44-byte placeholder) and no `web credential_public_key` row.

1. **P**: install the reviewed ops bundle from the main checkout, on branch `feature/poly-205-credential-key-pair`, clean. First check the commit: `git -C /Users/mosko/Projects/polycarpic rev-parse HEAD` must print the sha the lead states beside this step at hand-over. Not with `--commit`: that refuses a commit that is not on `origin/main`.
   `infra/ops/install.sh polyops@staging.polycarpic.com --ssh-key ~/.ssh/polycarpic_ed25519`
   Wait for it to finish (it prints the bundle id `git-<12 hex>` and exits 0). Run twice it changes nothing.

2. **P**: make the pair. It asks nothing and prints no key.
   `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops init-keyring --staging'`
   Expect: `written: /etc/polycarpic/staging-secrets/worker/credential_keyring (worker, 0440 root:10102)`, `written: /etc/polycarpic/staging-secrets/web/credential_public_key (web, 0440 root:10101)`, then `init-keyring: key_id k1, fingerprint <16 hex>; run: sudo polycarpic-ops restart --staging worker web`. Exit 1 with a fixed text means a file it does not recognise, or a valid public line in web's file that is not the keyring's newest key: stop and tell the lead (nothing was changed).
   Do not run the restart yet: the running containers are the old release and the web file is not mounted by them.

3. **L**: read back.
   `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops list-secrets --staging'`
   Expect both rows `set`, `0440`, owners `root:10102` and `root:10101`.
   `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops provision-check'`
   Expect no `FAIL H6` line (`provision-check` also reads the secrets; it prints paths only).
   `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops status'`
   Expect `OK   keypair   staging  k1, fingerprint <the same 16 hex as step 2>`.

4. **L**: merge (the lead's step). Staging deploys `main` by itself after the green build; the migrations 0047 and 0048 apply. Wait for `polycarpic-ops status` to show `deploy staging` OK on the merge commit (poll every few minutes; the timer runs on its own schedule).

5. **L** (after step 4): the worker and web read the files at start and a deploy recreates both, so no restart is needed. Check by log lines, which carry no key. The container names are the project's usual ones; if a command prints nothing, run `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo docker ps --format "{{.Names}}"'` and use the names it shows.
   Worker: `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo docker logs --since 15m polycarpic-staging-worker-1 2>&1 | grep -E "credential_keyring.state|credential_keys.published|credential_keys.publish_failed"'`
   Expect two log lines. First `credential_keyring.state` with `state` `ok` and `key_ids` `k1` (a comma string). Then `credential_keys.published` at info level with `published` 1, `retired` 0, `replaced` empty, `flagged` 0, `restored` 0. A `warn` level or a non-empty `replaced` or `flagged` is a finding: stop and tell the lead. Field names are read from `apps/worker/src/publish-keys.ts` at the branch tip.
   Web: `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo docker logs --since 15m polycarpic-staging-web-1 2>&1 | grep "credential public key"'`
   Expect `credential public key: ok (key_id k1)`.

6. **L**: the table, as superuser, through the box's own psql (the same route `gate-check` uses):
   `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo docker compose -p polycarpic-staging exec -T postgres psql -U postgres -d polycarpic -XAtq -c "SELECT key_id, retired_at FROM app.credential_public_key"'`
   Expect exactly one line, `k1|` (retired_at empty).

7. **P**: the page check, ruling §10 check 4: Connections, New connection, Persona 1, MFA step-up, map two accounts, wait for the worker's poll, drafts in For review; unlink one and see Unlinked.

8. **L**: ruling §10 check 5. Take the public line's 43 characters (public, safe to type) from `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo cut -d" " -f2 /etc/polycarpic/staging-secrets/web/credential_public_key'`, then search both logs for it:
   `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'k=$(sudo cut -d" " -f2 /etc/polycarpic/staging-secrets/web/credential_public_key); for c in worker web; do echo "$c: $(sudo docker logs polycarpic-staging-$c-1 2>&1 | grep -c -F "$k")"; done'`
   Expect `worker: 0` and `web: 0`. (The private half is never searched for by value; the box never prints it.)

**A box without the pair** (for the record): the deploy and the config check pass because the files hold `none`, web and worker log `unset`, the page shows the switched-off state, link answers 503 `link_unavailable`, and `status` shows `WARN keypair ... off: links switched off; run init-keyring`.

**RB-4, the keyring lost while web's public line is still valid:** `init-keyring` refuses on the mismatch. Write `none` over web's file first, then run it again: `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo sh -c "printf none\\n > /etc/polycarpic/staging-secrets/web/credential_public_key"'` (keeps owner and mode), then `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops init-keyring --staging'`. Every connection must then be linked again. On the next worker start `credential_keys.published` is logged at warn with `replaced` k1 and `flagged` above 0; that is expected here, unlike in step 5.

**If step 4 happens before step 2**: the deploy's config check fails on the missing web file and the digest is quarantined for good; a re-release is needed. Hence the order.

## What I have not run anywhere

Every `ssh` command above, `install.sh` against the box, the merge and deploy, the two log greps, the psql query and the RB-4 commands. Run on this machine only: `init-keyring` and `status` against a fake root (unit tests), the real local `openssl pkey` derivation against the RFC 7748 oracle, and `tests/infra/provision/host.test.ts`.
