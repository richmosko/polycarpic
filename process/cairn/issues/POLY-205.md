---
id: POLY-205
title: Provision the credential key pair
status: in-progress
milestone: POLY-M2
parent: null
blocked_by: []
assignee: devops-engineer
paths: [process/cairn/reviews/POLY-205/**, infra/**, docs/INFRA/**, tests/infra/**]
labels: [security, infra]
priority: P1
pr: null
created: 2026-12-09
updated: 2026-12-09
---

Connecting a provider cannot work on any deployed box. The link route seals to the public key in `CREDENTIAL_PUBLIC_KEY_FILE` and answers 503 `link_unavailable` without it; no ops tooling provisions that file (`grep -rn CREDENTIAL_ infra` finds nothing), and the registry's `CREDENTIAL_KEYRING_FILE` is assigned to no service. Found on staging after POLY-194 merged (2026-12-09): the Principal completed the MFA step-up, the retry was refused, and the dialog returned to step 1. Read on the box: web's environment holds `APP_ENV`, `DATABASE_PASSWORD_FILE` and the two OAuth client-id files only; 47 migrations applied; no `provider_connection` row. Every test passes because the db harness and the e2e server give web a key.

Decided by the Principal on 2026-12-09: build seceng's stronger check from POLY-64 (RC10d, RC10e in `process/cairn/reviews/POLY-64/security-review.md`; carried on POLY-77) in this issue. At start the worker publishes the public keys of its keyring through a worker-only definer into a table `poly_app` can read but not write, and link refuses a recipient not in that table. It closes the case where someone who can alter web's mounted file has credentials sealed to their own key and opens them later from a dump or backup.

Also decided 2026-12-09: discovered accounts not tracked until the user chooses stays on POLY-204.

## Acceptance criteria

- [ ] The ops tool generates the credential key pair on the box, once per environment, without printing the private half; the keyring is mounted for the worker only and the public line for web only.
- [ ] The worker loads the keyring at start and publishes its public keys; link refuses a public key the worker has not published, and the refusal is tested with a foreign key.
- [ ] A deployment without the pair starts and stays healthy; the Connections page shows the switched-off state before any dialog or MFA step-up, for every role.
- [ ] The link route answers the missing key before asking for a step-up.
- [ ] The key pair is covered by backup and restore, or the runbook says how it is recreated and what that costs (every sealed grant re-made).
- [ ] The staging check passes on the box: the pair provisioned, Persona 1 linked through the page, two accounts mapped, drafts in For review after the worker's poll; then one link unlinked and shown Unlinked. The check is written from what the box is provisioned with, each variable traced to where a deployment gets it.
- [ ] INFRA, SECURITY and ARCH describe the pair, who holds which half, and rotation.

## Comments

### @team-lead — 2026-12-09

Feature started. Branch: `feature/poly-205-credential-key-pair`. Full tier (security-heavy infra): plan by architect, seceng and devops-engineer; build by devops-engineer and backend-lead, with frontend-lead for the switched-off state; qa-engineer tests.

### @team-lead — 2026-12-09

The Principal chose on 2026-12-09 to build everything in this loop (estimate $155 to $230 from the two inventories), published-key check included, over a split. Lead's picks on the inventories' questions: OQ1 (b), OQ2 yes, OQ3 (a), OQ4 as stated, OQ5 grants only, OQ6 `linkOn` and a reason log, OQ7 ux-designer, OQ8 fold N1 and N3; devops Q2 to Q7 accepted. OQ9 (no proof of possession at publish) and Q1 (no offline copy of the private half in this loop) are open for seceng's ruling and the Principal.

### @team-lead — 2026-12-09

Two risk acceptances by the Principal on 2026-12-09, from `process/cairn/reviews/POLY-205/security-conditions.md` §2 (seceng, b5b62a49). P1 (OQ9), accepted: the publish definer cannot prove the worker holds the private half, so someone holding only `poly_worker`'s database password could retire or replace published keys: connecting off box-wide and every connection flagged, no confidentiality reach; detection is the `credential_key.replaced` audit event and the worker's warn line. P2 (the replace rule), accepted: after a malicious replace a worker restart does not clear the `key_unavailable` flags; recovery is the runbook's statement or re-linking. The stronger form of P2 (record on each grant the fingerprint it was sealed to, about $20 to $30) goes with the key-rotation follow-up. P3 (an offline copy of the private half) is not asked now: seceng ruled it is decided before POLY-77 seals a real credential.
