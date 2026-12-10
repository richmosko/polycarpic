---
id: POLY-205
title: Provision the credential key pair
status: done
milestone: POLY-M2
parent: null
blocked_by: []
assignee: devops-engineer
paths: [process/cairn/reviews/POLY-205/**, infra/**, docs/INFRA/**, tests/infra/**]
labels: [security, infra]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/213
created: 2026-12-09
updated: 2026-12-09
---

Connecting a provider cannot work on any deployed box. The link route seals to the public key in `CREDENTIAL_PUBLIC_KEY_FILE` and answers 503 `link_unavailable` without it; no ops tooling provisions that file (`grep -rn CREDENTIAL_ infra` finds nothing), and the registry's `CREDENTIAL_KEYRING_FILE` is assigned to no service. Found on staging after POLY-194 merged (2026-12-09): the Principal completed the MFA step-up, the retry was refused, and the dialog returned to step 1. Read on the box: web's environment holds `APP_ENV`, `DATABASE_PASSWORD_FILE` and the two OAuth client-id files only; 47 migrations applied; no `provider_connection` row. Every test passes because the db harness and the e2e server give web a key.

Decided by the Principal on 2026-12-09: build seceng's stronger check from POLY-64 (RC10d, RC10e in `process/cairn/reviews/POLY-64/security-review.md`; carried on POLY-77) in this issue. At start the worker publishes the public keys of its keyring through a worker-only definer into a table `poly_app` can read but not write, and link refuses a recipient not in that table. It closes the case where someone who can alter web's mounted file has credentials sealed to their own key and opens them later from a dump or backup.

Also decided 2026-12-09: discovered accounts not tracked until the user chooses stays on POLY-204.

## Acceptance criteria

- [x] The ops tool generates the credential key pair on the box, once per environment, without printing the private half; the keyring is mounted for the worker only and the public line for web only. — tests/infra/ops/test_init_keyring.py: test_the_private_half_is_in_no_output_argument_environment_or_log, test_owner_and_mode_are_set_before_the_first_key_byte_lands; tests/config/check-config.test.ts: the worker refuses CREDENTIAL_KEYRING_FILE (the keyring is the worker's only)
- [x] The worker loads the keyring at start and publishes its public keys; link refuses a public key the worker has not published, and the refusal is tested with a foreign key. — tests/db/import-link-post.test.ts: FOREIGN KEY, MISMATCH and RETIRED (a key the worker has not published is 503, zero rows); tests/db/credential-keys.test.ts: publish; apps/worker/src/publish-keys.test.ts
- [x] A deployment without the pair starts and stays healthy; the Connections page shows the switched-off state before any dialog or MFA step-up, for every role. — tests/config/check-config.test.ts: web starts with the public key file holding `none`; tests/db/connections-list-route.test.ts: linkOn for owner, manager and viewer; apps/web/tests/e2e/connections.spec.ts: switched off (the key is not published), owner and viewer, no step-up request
- [x] The link route answers the missing key before asking for a step-up. — tests/db/import-link-post.test.ts: ORDER (ruling 6.1, M4), with a stale step-up the missing key answers 503 and a published key answers 403
- [x] The key pair is covered by backup and restore, or the runbook says how it is recreated and what that costs (every sealed grant re-made). — docs/INFRA/index.html and docs/SECURITY/index.html §6.4 (the keyring is not backed up by design; losing it means relinking every connection), RB-1 and the replace runbook; tests/db/credential-keys.test.ts: B2 replace, retire, return (the cost is flagged connections, never silent)
- [x] The staging check passes on the box: the pair provisioned, Persona 1 linked through the page, two accounts mapped, drafts in For review after the worker's poll; then one link unlinked and shown Unlinked. The check is written from what the box is provisioned with, each variable traced to where a deployment gets it. — proven on staging 2026-12-10: the lead's read-only checks at 01:18Z on a12c520 and the Principal's page check on c95f4819 (comments of 2026-12-10)
- [x] INFRA, SECURITY and ARCH describe the pair, who holds which half, and rotation. — docs/INFRA/index.html (init-keyring, who mounts which half, rotation), docs/SECURITY/index.html (C-93, C-94, RB-1/RB-4), docs/ARCH/index.html (published credential keys); read, not tested

## Comments

### @team-lead — 2026-12-09

Feature started. Branch: `feature/poly-205-credential-key-pair`. Full tier (security-heavy infra): plan by architect, seceng and devops-engineer; build by devops-engineer and backend-lead, with frontend-lead for the switched-off state; qa-engineer tests.

### @team-lead — 2026-12-09

The Principal chose on 2026-12-09 to build everything in this loop (estimate $155 to $230 from the two inventories), published-key check included, over a split. Lead's picks on the inventories' questions: OQ1 (b), OQ2 yes, OQ3 (a), OQ4 as stated, OQ5 grants only, OQ6 `linkOn` and a reason log, OQ7 ux-designer, OQ8 fold N1 and N3; devops Q2 to Q7 accepted. OQ9 (no proof of possession at publish) and Q1 (no offline copy of the private half in this loop) are open for seceng's ruling and the Principal.

### @team-lead — 2026-12-09

Two risk acceptances by the Principal on 2026-12-09, from `process/cairn/reviews/POLY-205/security-conditions.md` §2 (seceng, b5b62a49). P1 (OQ9), accepted: the publish definer cannot prove the worker holds the private half, so someone holding only `poly_worker`'s database password could retire or replace published keys: connecting off box-wide and every connection flagged, no confidentiality reach; detection is the `credential_key.replaced` audit event and the worker's warn line. P2 (the replace rule), accepted: after a malicious replace a worker restart does not clear the `key_unavailable` flags; recovery is the runbook's statement or re-linking. The stronger form of P2 (record on each grant the fingerprint it was sealed to, about $20 to $30) goes with the key-rotation follow-up. P3 (an offline copy of the private half) is not asked now: seceng ruled it is decided before POLY-77 seals a real credential.

### @team-lead — 2026-12-09

PR opened: https://github.com/richmosko/polycarpic/pull/213. Awaiting Validate. Not to be merged before the staging box has the pair (staging-steps.md steps 1 to 3).

### @team-lead — 2026-12-09

Validate passed (CI run 48436539414 green on 43f9acf5, 14 jobs; both build reviews at 0 blocking); merging via PR #213 on the Principal's word. Closing. The Principal installed the ops bundle and ran `init-keyring --staging` before the merge: `status` on the box shows `OK keypair staging k1`. The seventh criterion, the staging check of ruling §10, is run after the deploy and recorded here.

### @team-lead — 2026-12-09

Staging check, the lead's read-only parts (ruling §10), 2026-12-10 01:18Z on a12c520: deploy green, 49 migrations; worker `credential_keyring.state` ok k1 then `credential_keys.published` published 1, retired 0, replaced "", flagged 0, restored 0 at info; `app.credential_public_key` holds one row `k1|`; `list-secrets --staging` 18 set; the public key appears 0 times in the worker's and web's logs; `status` OK keypair staging k1. The Principal's page check: New connection → Persona 1 → MFA step-up passes to step 2 (the POLY-194 defect is gone). Mapping could not be done: staging had no custodial account and no control made one; POLY-192 adds it and the rest of the check follows its deploy.

### @team-lead — 2026-12-09

Staging check passed, 2026-12-10, on c95f4819 (after POLY-192 gave the page a create control). The Principal, through the page: created custodial accounts with New account; Persona 1 linked with the MFA step-up passing to step 2; two accounts mapped through Change accounts; drafts in For review after the worker's poll; one connection unlinked and shown Unlinked. Reported "all working as expected". With the lead's read-only checks of 01:18Z (comment above), the seventh criterion is ticked. Not re-read on the box after c95f4819: the operator's SSH key had expired.
