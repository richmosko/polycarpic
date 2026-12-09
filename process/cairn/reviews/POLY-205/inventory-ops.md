# POLY-205 inventory: the provisioning side (devops-engineer)

Read at 33844598. Nothing here was run on a box. Line numbers are in the worktree; `(unmeasured)` marks a claim I did not test.

## Finding first

`credential_keyring` is already mounted to the worker in both compose files (`infra/compose/staging.yml:135,223`, `prod.yml:139,278`) and in the lint matrix, `compose-allow.json`, `provision-check.sh:64` and `deploy-real-sweep.mjs:16`. **Nothing creates it.** `set-secret` refuses the name and names a tool, `init-keyring` (`infra/ops/lib/secrets.py:17`), that does not exist (`docs/INFRA` §3.2, §7.1 step 12). Staging runs a hand-made placeholder of 32 random bytes in base64, one line, no key_id (INFRA §7.1 step 12). **That placeholder fails `readKeyring`** (`packages/secrets/src/keyring.ts:12,81`, `^<key_id> <43 chars>$`), so the worker must treat a bad keyring as "pair off", not crash, or staging breaks at the first deploy that loads it. Nothing mounts the public line to web, and the registry gives `CREDENTIAL_KEYRING_FILE` `services: []` (`registry.ts:20`).

## 1. How a secret reaches a deployment today

| Secret | Created by | On the box | Mounted by | Checked by |
|---|---|---|---|---|
| `db_password_*`, `auth_secret` | `provision.sh` `secrets_for` generates 32 random bytes, base64, never overwritten (`provision.sh:63-64,461-468`, called at `:615,:619` in the host stage) | `/etc/polycarpic/{secrets,staging-secrets}/<svc>/<name>`, dir `root:<gid>` 0750, file 0440 (`:445-480`) | `compose/*.yml` per-service `secrets:` plus top-level `<name>__<svc>` (`staging.yml:209-226`), env var `*_FILE` points at `/run/secrets/<name>` | `provision-check.sh` H6 layout and modes (`files_for` `:60-70`, no-two-alike hash check `:195-225`); `list-secrets` stat only (`commands/list_secrets.py`); the deploy's per-service config check (`deployer.py:903`) fails without the file and quarantines the digest (INFRA §7.1) |
| OAuth client ids and secrets | `provision.sh` writes `none` when absent, never overwrites (`PROVIDER_OFF_FILES` `:67`, `:471-478`) | same tree | web gets the two ids only | same; `all_off` allows any number to hold `none` alike (`provision-check.sh:198-205`); the real value comes from `set-secret` |
| Provider keys (`resend_api_key`, `plaid_secret`) | `set-secret`, hidden prompt, 0440 `root:<gid>` into each mounting service's dir (`commands/set_secret.py:70-95,146-158`) | same | same | same |
| `credential_keyring` | nothing; `set-secret` refuses it (`lib/secrets.py:17`); staging: a hand-made placeholder | `worker/credential_keyring` | worker | H6 only; `dup_ok` already refuses a copy of it (`provision-check.sh:215`) |

What `status` checks: nothing about secret files (items 01 to 10 cover disk, app health, cert, backup, slots, revokes, deploy, token expiry, ledger). Only `list-secrets` and `provision-check` look at them. The compose guard checks that each mounted file is a listed `file:` path (`compose_guard.py:517-523`) and the render readability (`dirs.check_readable`); it does not require the file to exist.

**Ordering hazard.** A service whose compose names a file that is absent cannot pass its config check, and a failed check quarantines the release digest for good. Any new mount must therefore have its file present before the deploy that first names it. The OAuth precedent solves it with `none`; I recommend the same here (Q2).

## 2. Generating the pair on the box

- **Tool.** A new `polycarpic-ops init-keyring [--staging]` (the name `lib/secrets.py` and INFRA already reserve), in the style of `staging-auth`/`set-secret`: refuses without a root-owned directory of the right mode, opens by dir fd with `O_NOFOLLOW`, temp file, `fchmod`, fsync, rename (`set_secret._write` is the model and can be imported).
- **Crypto without new dependencies.** The tool runs `/usr/bin/python3 -I` (stdlib only; no `cryptography` on the box, unmeasured). Recommended: `os.urandom(32)` is the scalar; wrap it in the keyring's own PKCS#8 prefix (`keyring.ts:12-14`) and feed it on **stdin** to `openssl pkey -inform DER -pubout -outform DER` through a pipe; the public key is the last 32 bytes of the SPKI. No argv, no env, no temp file holds the private half, and nothing prints it. openssl is on the host (provision already uses `openssl`-class tools; unmeasured for X25519, needs OpenSSL 1.1.1+, Ubuntu 24.04 has 3.x). Alternatives I rejected: pure-Python RFC 7748 (home-made crypto, though 20 lines); running the worker image (needs a pulled image, so cannot run before the first deploy). A test pins the derivation to RFC 7748 §6.1 vectors and to the TS `seal`/`open` round trip.
- **Where each half lives.** Private line `<key_id> <43-char base64url scalar>` in `<root>/worker/credential_keyring`, `root:<worker gid>` 0440 (10002 prod, 10102 staging; `keyring.ts:41` refuses only group/other-writable, so 0440 passes). Public line `<key_id> <43-char base64url>` in a new `<root>/web/credential_public_key`, `root:<web gid>` 0440, public, but its integrity matters (SECURITY §6.3), hence root-owned and not writable by web.
- **Once per environment.** Prod and staging separate (`--staging` selects the tree; they never share a file; `provision-check` already fails identical content across trees). The command refuses when the keyring already holds a valid key unless `--replace` and a typed `yes` (the `set-secret` confirm), and treats `none` or the legacy placeholder as replaceable without the flag. It writes the private file first, the public file second, and reruns safely (the public line is re-derived from the private one when only it is missing).
- **Never printed.** It prints paths, modes and the `key_id` only, plus a fingerprint of the public key (public, so safe) to compare against the page. No private byte reaches stdout, stderr, argv, env, the deploy log or `out.clean`'d text; the test greps all of them for the scalar.
- **Existing box (staging).** Both, in this order (details §6): (1) `provision --stage host` re-run, to create `web/credential_public_key` holding `none` and the directory modes, then (2) `init-keyring --staging`, then (3) restart worker and web (`restart --staging worker web`; `set-secret`'s own tail names this), or a redeploy, which also recreates them. The ops bundle (the tool, the guard policy) comes from `install.sh` run from a reviewed checkout; a deploy never changes it (INFRA §4 "Not changing during a deploy"), so **install precedes the merge** or the deploy that carries the new mount meets the old policy. Whether the old guard accepts a policy-superset compose is `(unmeasured)`; I will measure it before the build.

## 3. Mounting and the checks that move

- Compose (both files): web gains `credential_public_key__web` (top-level `file:` under `<root>/web/`), `target: credential_public_key`, `CREDENTIAL_PUBLIC_KEY_FILE: /run/secrets/credential_public_key`. Worker keeps its keyring mount and gains `CREDENTIAL_KEYRING_FILE: /run/secrets/credential_keyring` in `environment` (today nothing sets it).
- `infra/deploy/compose-allow.json` (policy per project; regenerated from the compose by `infra/lint/compose-policy.mjs`, the lint names the drift): web secrets list and env gain the one name; the worker env gains one variable.
- `infra/lint/policy.json:30-80` secret matrix (prod and staging): `web` gains `credential_public_key`; the existing test `credential_keyring in web` must stay red (`tests/infra/lint.test.ts:210`), and a new one refuses `credential_public_key` in worker/auth/migrate/operator; `tests/infra/baseline.ts:36-45` matrix likewise.
- `provision.sh`: `PROVIDER_OFF_FILES` gains `web/credential_public_key` and `worker/credential_keyring` (written `none` when absent, never overwritten); the keyring is created `none` rather than random. `provision-check.sh`: `files_for web` gains the name, `dup_ok` treats `none` copies alike for these two as for OAuth, and H6 reads a non-`none` public line as `<id> <43>` shape only (it never reads the private file's content).
- `lib/secrets.py`: `refused_by("credential_public_key")` returns `init-keyring`, so `set-secret` never writes either half. `deploy-real` harness and sweep (`tests/infra/deploy-real/harness.ts:99`, `infra/ci/deploy-real-sweep.mjs:16`, `tests/ci/deploy-real-sweep.test.ts:24`) gain the web file.
- Registry (architect's side): `CREDENTIAL_KEYRING_FILE` services `['worker']`; the loader tests that today refuse it everywhere (`loader.test.ts:112-134`, `check-config.test.ts:82`) move with it.

## 4. Backup and restore

Today: **not in any backup set**, by design. INFRA §6.1 "Not backed up, by design" names it; SECURITY §6.4/R-8 accepts unrecoverable; the nightly set is `pg_dump`, `pg_basebackup`, globals, WAL (`infra/backup/backup.sh`), none of which touch `/etc/polycarpic`. The drill restores to a scratch Postgres and never holds the box's files, so it cannot check the keyring.

Cost of losing it: every sealed `job_grant` (and from POLY-77 every sealed credential) is unopenable; each connection is re-linked (new MFA step-up, re-map accounts). No ledger data is lost.

Options:
- **A. Not backed up; runbook says re-link (current rule).** Zero new surface. Right for staging (test data).
- **B. Offline copy in the operator's secret store (the printed sheet already lists it, INFRA §3 and §7.1 step 14).** Needs a way to show the private half once, which clashes with "never printed". If wanted: a separate `keyring-export` that prints once on an interactive terminal after a typed `yes`, never to a pipe, and `keyring-fingerprint` to compare. Nothing exists; build it only when prod does.
- **C. Put it in the age-encrypted backup set.** Rejected: the set holds the sealed columns; keyring and ciphertext in one bucket, protected by the same age key, removes the separation the seal exists for (T-31, SECURITY §6.4).

Recommendation: **A for staging now, B for prod before real data, never C.** For the drill, a cheap read-only check is available and worth one line in the restore runbook rather than a drill step: after a restore onto a box with a different keyring, the published-keys table lists key_ids the worker does not hold; the worker republishes its own and link accepts only those (architect side, Q5). Drill check: none added (a per-item drill call has already blown the backup cap once).

## 5. Rotation

A second line in the keyring means two key_ids. The worker publishes **all** keys of its keyring. The public line for web names **one**, the active sealing key. Rotation order, because link refuses an unpublished key: (1) `init-keyring --rotate` appends key n+1 to the keyring, leaves the public line untouched; (2) restart the worker, wait for it to publish n+1; (3) the tool, run again with `--activate`, rewrites the public line to n+1; (4) restart web; (5) re-seal and remove n (`secrets rotate`, still refused by the CLI until it has its own review, INFRA §8). Until step 5, both key_ids are in the table so old grants open. Removing n must also remove it from the table (architect: a retire path in the definer, or a table rebuilt at each start; Q5). I would build `--rotate`/`--activate` only if the Principal wants rotation in this loop; the inventory costs it as a follow-up.

## 6. Staging steps

Mark: **P** = the Principal runs (takes or prints a secret, or changes the box); **L** = the lead may run read-only. Each command is complete; `<host>` and `<key>` are not placeholders in the final text: the lead substitutes the real ones from `operator-environment-facts` when pasting (I have no box access and do not know them), and the final runbook will carry them literally.

1. **L, before anything.** `ssh -i <key> <host> 'sudo polycarpic-ops list-secrets --staging'` → expect `worker credential_keyring set 0440 root:10102 44` (the placeholder is 44 bytes) and no `web credential_public_key` row. Read-only.
2. **P, after this branch is reviewed: install the new ops bundle** from the checkout with the project's `infra/ops/install.sh` (INFRA §4, the same command as the last tool update). Wait for its final `installed` line.
3. **P: `ssh -i <key> <host> 'sudo polycarpic-ops provision --stage host --domain <domain>'`**, same flags as the last run (read from `/etc/polycarpic/ops.conf` and the notes; the run is idempotent, prints only `change:` lines). Expect `wrote staging-secrets/web/credential_public_key (provider off)`.
4. **P: `ssh -i <key> <host> 'sudo polycarpic-ops init-keyring --staging'`.** Expect a refusal-free run that prints the two paths, `0440 root:10102` and `0440 root:10101`, the `key_id` and a public-key fingerprint, and **no** private material. The legacy placeholder is replaced without `--replace`; the file is not shown.
5. **L: `ssh -i <key> <host> 'sudo polycarpic-ops list-secrets --staging'`** → both rows `set`, modes 0440, owners `root:10102`/`root:10101`; then `sudo polycarpic-ops provision-check` (read-only) → no FAIL in H6.
6. **P: merge** (the lead's); staging deploys `main` on its own. Wait for the deploy log's `deployed` line (`polycarpic-ops status` item `deploy`). If a deploy ran between steps 2 and 6 it ran on the old compose and the new policy; I will measure that before step 2 is written for real.
7. **L: `ssh -i <key> <host> 'sudo docker compose -p polycarpic-staging exec -T worker sh -c "ls -l /run/secrets"'`** shows the keyring; the same for web shows `credential_public_key` and **no** keyring (names and modes only; the lead never `cat`s either).
8. **P: the page check (AC 6):** Persona 1 link, two accounts mapped, drafts after the worker's poll, one unlink. The lead reads `docker compose logs worker` for `published n keys`.

**A box without the pair.** `provision` has written `none` to both files, so the compose render and the config check pass and the worker and web start and stay healthy; web logs `credential public key: unset`, the page shows the switched-off state, link answers 503. `polycarpic-ops status` shows nothing about it today; I recommend one `status` item (read-only, stat and shape only): `credential pair: off | one half | ok (key_id)`, a WARN, not a failure, while the pair is optional. A pair with only one half is the one case that is wrong, and `list-secrets` plus `provision-check` should flag it.

## 7. Open questions for the ruling

| # | Question | Recommendation |
|---|---|---|
| Q1 | Offline copy of the private half: print once (INFRA §7.1 step 14) or never print? | Never print in this loop; staging needs no copy; prod gets `keyring-export` before real data (B above). |
| Q2 | Absent files: `none` convention (OAuth precedent) or required? | `none` for both files, written by `provision`; the worker and web read `none` as unset. Needs the architect's word that both services accept it without a crash. |
| Q3 | Key tool: openssl on stdin, or pure Python, or the app image? | openssl on stdin, pinned to RFC 7748 vectors in a test. |
| Q4 | key_id for the first key. | `k1` (grammar allows it); rotation takes `k2`. |
| Q5 | Retire path for a removed key in the published table (architect). | Worker rebuilds its set at start: publish all, retire the rest. |
| Q6 | Rotation tooling in this loop? | No; one paragraph in INFRA, `--rotate/--activate` as a follow-up. |
| Q7 | Add a `status` credential-pair line. | Yes, WARN-level, stat and shape only. |

## Estimate (devops part, unmeasured)

One build session: `init-keyring` command and tests (Python, `tests/infra/ops/test_init_keyring.py`), `provision.sh`/`provision-check.sh` edits, two compose files, `compose-allow.json`, `policy.json`, baseline and lint tests, deploy-real harness, INFRA §3.2/§7.1/§6 rewrite, one `status` item. About 0.75 loop-day, roughly $30 to $45 for my part, **2 gate cycles** (tests red, build green) and probably one CI repair, since the touched Python and shell are covered by `tests/infra/ops`, `tests/infra/provision` and `lint` (all runnable here except `tests/infra/backup` and the two `pre-pr` machine failures). It adds no container suite to run alone; the provision suite uses its existing harness, so the CI-time delta should be small (one new file, no per-item process calls).

## Measured after the first read (static reading, no run)

- **Old compose against the new policy: accepted.** `compose_guard._files` (`:515-523`) only requires each secret a service mounts to be a listed `file:` entry; a policy that lists more passes. The policy does not pin `environment` (the guard compares a saved render to a fresh one, `:378-383`, and checks env keys against the raw file, `:480`), so the new `CREDENTIAL_*_FILE` variables need no policy line. Installing the ops bundle before the merge is safe; the reverse (new compose, old policy) is refused with `file`.
- **`compose-allow.json` is edited by hand.** `compose-policy.mjs` only reads it (`:108-111`); no generator exists in `scripts/` or `package.json`. The build edits web's and worker's `secrets` entries and the `credential_public_key__web` file map in both projects, and `tests/infra/lint.test.ts:356` and `deploy_base.py:661` read it. Correction to §3.
- **Box facts from the lead:** OpenSSL 3.0.13 with X25519, Python 3.12.3. Q3 stands; the pure-Python alternative is not needed.
