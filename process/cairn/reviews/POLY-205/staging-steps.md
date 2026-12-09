# POLY-205 staging steps (ruling §8, §10)

Every command is complete. `P` = the Principal runs it (it changes the box or makes a secret); `L` = the lead may run it (read-only). Nothing below prints a key. The login is `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com`. Not run by me: I have no access to the box.

**Departure from ruling §8 step 2.** `provision --stage host` needs `--target` and `--domain`, and a rerun with fewer flags than the first run may change the mail and alert files. On this box `init-keyring --staging` makes `web/credential_public_key` itself (the directory exists), so the provision rerun is not needed here; a new box gets the `none` files from `provision`. If you want it anyway, read the domain first (step 0) and ask me for the full flag line.

0. **L** (read-only, before anything): confirm what the box holds today.
   `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops list-secrets --staging'`
   Expect `worker credential_keyring set 0440 root:10102 44` (the 44-byte placeholder) and no `web credential_public_key` row.

1. **P**: install the reviewed ops bundle from a checkout of branch `feature/poly-205-credential-key-pair`, clean, on the commit the lead names (`git rev-parse HEAD` printed by the lead). Not with `--commit`: that refuses a commit that is not on `origin/main`.
   `infra/ops/install.sh polyops@staging.polycarpic.com --ssh-key ~/.ssh/polycarpic_ed25519`
   Wait for it to finish (it prints the bundle id `git-<12 hex>` and exits 0). Run twice it changes nothing.

2. **P**: make the pair. It asks nothing and prints no key.
   `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops init-keyring --staging'`
   Expect: `written: /etc/polycarpic/staging-secrets/worker/credential_keyring (worker, 0440 root:10102)`, `written: /etc/polycarpic/staging-secrets/web/credential_public_key (web, 0440 root:10101)`, then `init-keyring: key_id k1, fingerprint <16 hex>; run: sudo polycarpic-ops restart --staging worker web`. Exit 1 with a fixed text means a file it does not recognise: stop and tell the lead (nothing was changed).
   Do not run the restart yet: the running containers are the old release and the web file is not mounted by them.

3. **L**: read back.
   `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops list-secrets --staging'`
   Expect both rows `set`, `0440`, owners `root:10102` and `root:10101`.
   `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops provision-check'`
   Expect no `FAIL H6` line (`provision-check` also reads the secrets; it prints paths only).
   `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo polycarpic-ops status'`
   Expect `OK   keypair   staging  k1, fingerprint <the same 16 hex as step 2>`.

4. **L**: merge (the lead's step). Staging deploys `main` by itself after the green build; the migrations 0047 and 0048 apply. Wait for `polycarpic-ops status` to show `deploy staging` OK on the merge commit (poll every few minutes; the timer runs on its own schedule).

5. **L** (after step 4): the worker and web read the files at start, and a deploy recreates both, so no restart is needed. Check by log lines, which carry no key:
   `ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com 'sudo docker logs --since 15m polycarpic-staging-worker-1 2>&1 | grep -E "credential_keyring|credential_keys.published"'`
   Expect state ok with `["k1"]` and `published: 1`. Then `sudo docker logs --since 15m polycarpic-staging-web-1 2>&1 | grep "credential public key"` (same ssh prefix) expects `ok` and `k1`. (Container names are the project's usual ones; the lead reads them with `sudo docker ps` if they differ.)

6. **L**: the table, as superuser: ruling §10 check 3 (`SELECT key_id, retired_at FROM app.credential_public_key` returns `k1`, `retired_at` empty), through the usual `gate-check`-style psql the lead already uses.

7. **P**: the page check, ruling §10 check 4: Connections, New connection, Persona 1, MFA step-up, map two accounts, wait for the worker's poll, drafts in For review; unlink one and see Unlinked.

8. **L**: ruling §10 check 5: grep both containers' logs for the public line's 43 characters (public, so safe to type) and find none.

**A box without the pair** (for the record): the deploy and the config check pass because the files hold `none`, web and worker log `unset`, the page shows the switched-off state, link answers 503 `link_unavailable`, and `status` shows `WARN keypair ... off: links switched off; run init-keyring`.

**If step 4 happens before step 2**: the deploy's config check fails on the missing web file and the digest is quarantined for good; a re-release is needed. Hence the order.
