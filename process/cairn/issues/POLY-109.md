---
id: POLY-109
title: Ledger hash chain + verifier
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-107, POLY-64]
assignee: backend-lead
paths: [packages/**, apps/worker/**, tests/**, layers.json, eslint.config.js, apps/*/package.json, package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, infra/**, scripts/layers/**, .github/workflows/**, docs/ARCH/**, docs/SECURITY/**, docs/INFRA/**, process/cairn/reviews/POLY-109/**, process/cairn/issues/POLY-109.md, process/DECISIONS.md]
labels: [ledger, db, security]
priority: null
pr: https://github.com/richmosko/polycarpic/pull/202
created: 2026-11-08
updated: 2026-12-07
---

SECURITY C-24 / ARCH §3.2.9 (Principal P4, 2026-11-07): journal_chain written at commit by the deferred app.chain_entry() trigger under the counter lock, the late-line guard, a pinned and versioned canonical encoding, and the weekly per-entity verifier whose break is SEV1. It exposes the head the export carries.

## Acceptance criteria

- [x] journal_chain is append-only, inserted only by poly_journal; the head lives on the counter; entries are never UPDATEd to hold a hash. — tests/db/ledger-chain-grants.test.ts: privilege set and H2 refusals; tests/db/ledger-chain.test.ts: head on the counter
- [x] The canonical encoding spec (field order, numeric text form, UTF-8 NFC) is committed beside the code with alg_version = 1 and golden vectors. — packages/ledger/src/chain-vectors.test.ts: canonical bytes and link hash; tests/db/ledger-chain-text.test.ts
- [x] The late-line BEFORE INSERT trigger on journal_line refuses a line for an already chained entry. — tests/db/ledger-chain.test.ts: the late-line guard
- [x] The weekly verifier job runs via app.job_targets; a break writes an audit_event, a notification, and an email to every owner and the operator. — tests/db/ledger-chain-verify.test.ts: a break writes one ledger.chain_break, one notification and one mail per owner; apps/worker/src/jobs/ledger-verify.test.ts (ruled as app.verify_targets())
- [x] ledger.head(entity) returns {journal_number, entry_hash, alg_version}, null for an entity with no posted entry. — tests/db/ledger-chain.test.ts: head(tx, entityId)
- [x] Tests: ARCH §3.2.9 Tests, except the export-head equality (POLY-110). — tests/db/ledger-chain*.test.ts, per the table in qa-engineer's gate record

## Comments

### @team-lead — 2026-12-06

Required here, by the Principal's decision of 2026-12-06 on POLY-191 (decision 12, deferring once more from POLY-64 and POLY-191): the restore drill's trigger list (`LEDGER_TRIGGERS` in `infra/backup/restore-lib.sh`) gains the import and posting guards, so a restore that came back without them fails the drill. At least: `raw_transaction_90_frozen` and `raw_transaction_91_no_truncate` (POLY-64), and every ENABLE ALWAYS trigger POLY-191's migrations add on `raw_transaction`, `draft`, `rule` and `journal_entry` (the names are in `process/cairn/reviews/POLY-191/architect-ruling.md`). Count the list against the catalog, not against this comment. This is an acceptance item of this issue, not a note; until it lands, the drill does not check those guards.

### @team-lead — 2026-12-06

Feature started. Branch: `feature/poly-109-ledger-hash-chain`.

### @team-lead — 2026-12-06

Lead decisions on the inventory's open points (`reviews/POLY-109/architect-inventory.md` @ 9043799d), under the Principal's loop grant.

- **O6 decided:** the drill's trigger list takes every ENABLE ALWAYS trigger on a `public` table: the 16 on the four named tables, the 15 same-family ones, and the chain triggers this loop adds. The list is counted against the catalog by a test, not typed from this comment. `app.job_grant_91_no_truncate` (schema `app`) is out of the drill's reach as built; the ruling says whether the lookup widens or it is filed.
- **O7 decided:** the migration backfills the chain for every entry already posted, in number order per entity, and qa tests it over planted rows. It is written to be correct on an empty ledger and on a populated one; it does not depend on what staging holds.
- **O4, O8:** ruling items, conditioned by seceng.
- **NOT decided:** O1 and O2 (how the verifier enters and reads; seceng's call first, and O1(a) changes recorded rule K1, which would be the Principal's), O3 (the operator's address, which may add an operator setup step), O5 (the 8-day staleness alert). These wait for seceng's conditions.

### @team-lead — 2026-12-06

Lead decisions after `reviews/POLY-109/seceng-conditions.md` @ 6b067411, under the Principal's loop grant. Inventory ids are written I-On, seceng's S-On.

- **I-O1 and I-O2 decided: seceng's H28.** One definer `app.verify_chain(entity)` owned by a new NOLOGIN role `poly_verify`; the worker gets no ledger read and no job marker; K1 and K2 are unchanged. Reason: the role that writes the chain does not judge it, and a compromised worker can neither forge a break nor a pass. Passed over: a connection-less `ledger_verify` job, which changes K1 and gives the worker a ledger read.
- **I-O3 / S-O3 decided: this loop adds the operator's address** as a configuration variable read by the worker only, not a secret, refused as missing by check-config on staging and production (a SEV1 with no recipient is silent). The ruling names it. This adds one operator setup step on staging before the merge; the Principal is told at the start, and the merge waits for the variable to be set.
- **S-O5 decided: DR12's chain verifier is in this loop** (the drill fails without it). The drill's lookup widens to schema-qualified names so `app.job_grant_91_no_truncate` is in the list.
- **S-O2:** seceng writes the "nothing before the migration is vouched for" text into SECURITY at the doc step.
- **NOT decided, the Principal's: S-O1**, the off-box anchor before POLY-110 (a weekly mail of the verified head to each owner, or the gap stated in R-1 until POLY-110). The ruling is written so the mail can be added or left out without changing anything else.
- **NOT decided: I-O5 / S-O4**, the 8-day stale-verifier alert (H29). The ruling proposes the cheapest watcher that is not the worker (for example the drill or an existing host check reading the last `ledger.chain_verified` record). If none fits this loop, the deferral goes to the Principal as a stated gap; nobody defers it alone.

### @team-lead — 2026-12-06

The Principal's answer of 2026-12-07 ("lets go with your recs for this issue run"):

- **S-O1 decided by the Principal:** no off-box anchor in this loop; the gap is stated in R-1 and C-24's limits until POLY-110. DECISIONS entry of 2026-12-07. The weekly head mail is not built.
- **The operator's address:** stands as decided at 9e575841 (the Principal was told it adds a setup step and raised no objection).
- **H29, the lead's reading of the same grant, stated to the Principal:** seceng's proposal is taken. This loop records when each entity was last fully verified and `polycarpic-ops status` shows RED past 8 days; the pushed alert waits for POLY-103's host timers. The deferral gets its own DECISIONS entry once the architect has sized it, and is listed in the closing summary so the Principal can reverse it.

### @team-lead — 2026-12-06

Lead decisions on the ruling's open points (`reviews/POLY-109/architect-ruling.md` @ 54c3af69, §10):

- **P1:** out, by the Principal's decision (DECISIONS 2026-12-07). The ruling's revision deletes the §8 items and the `ledger_head` value from the §2.8 CHECK and the §5.3 policy.
- **P2:** the status item `infra/ops/status/10_ledger.py` ships in this loop; the alert half is deferred to POLY-103 (DECISIONS 2026-12-07, second entry).
- **P3 decided:** showing the `ledger.chain_break` notification in the app is a follow-up, filed on POLY-189 after the merge and built design-first. Reason: a new user-facing state needs the designer before a build, and the owners' mail and the operator's mail already carry the SEV1. This loop writes the row and tests that it is written.
- **P4:** the two provision commands on staging are the Principal's to run before the merge; the merge waits for them. The lead hands over a complete runbook when the build is green.

### @team-lead — 2026-12-07

**Ruling frozen at ce0af678** (`reviews/POLY-109/architect-ruling.md`), confirmed unconditional by seceng at 96ad72c5 (`seceng-ruling-review.md`, "Confirmation @ ce0af678"). All of R1–R10 adopted. Further changes arrive only as numbered addenda pushed before they are built or tested.

- **Addendum 1 (seceng's correction, in its confirmation):** §14.16 as written cannot reach the postcondition. With `journal_entry_journal_select` dropped, the step-3 check fires its `(counter)` text first: qa asserts that text there, and adds a case that drops `journal_chain_journal_select` to reach `chain backfill: the chain does not cover the ledger` (23514).
- **Not gating, for devops:** run the worker's check-config before migrate if the deployer allows it, so a bad `OPERATOR_ALERT_EMAIL` stops the deploy before 0042 is applied. seceng's finding is that 0042 applied under the previous image is safe (the triggers live in the database).
- **To file on POLY-189 after the merge:** seceng's N1 (the `app.sign_in_record` and `app.tx_identity` guards are plain ENABLE, so replica mode skips them and the drill does not check them), and P3 (showing the chain-break notice in the app, design-first).

### @team-lead — 2026-12-07

**Addenda numbering, fixed by the lead after two crossings** (the file on origin at d9291594 is the reference; any earlier message of mine that numbered them differently is withdrawn):

- **Addendum 1:** seceng's correction of §14.16 (in `seceng-ruling-review.md`, "Confirmation @ ce0af678").
- **Addendum 2 @ d9291594:** (a) poly_verify's `SELECT (id, email)` column grant on `public."user"`, seceng's "A1" @ 871b7815, four MUSTs; (b) the reference encoder lives in `tests/db/helpers/chain-encoder.ts`; (c) the status item's line forms and their priority.
- **Addendum 3, not yet issued:** the deploy correction to §5.5. Its text at 206e04f2 is withdrawn from the file. What is already established from the deploy code and will be in it: all four failure cases stop before 0042 is applied; a missing role reads `plan-diverged`; four operator steps. What is NOT decided: whether the operator's address goes in a new env file or one the worker already lists (devops is measuring the effect on rollback). The lead names the form once.

### @team-lead — 2026-12-07

**Addenda numbering, final: the ruling file on origin at 4983aed6 is the reference.** This replaces my comment at b00eab6a, which crossed the architect's push. No revert; the content of the addenda did not change in any of the pushes, only the labels.

- **Addendum 1:** seceng's correction of §14.16 (`seceng-ruling-review.md`, "Confirmation @ ce0af678").
- **Addendum 2:** the deploy correction to §5.5 (all four failure cases stop before 0042 is applied; a missing role reads `plan-diverged`; four operator steps). Its file form, a new `staging-alert.env` / `prod-alert.env`, is **provisional**: devops is measuring whether an env file the worker already lists keeps rollback, and the lead names the form once.
- **Addendum 3:** (a) poly_verify's `SELECT (id, email)` column grant on `public."user"`, seceng's "A1" @ 871b7815, four MUSTs; (b) the reference encoder lives in `tests/db/helpers/chain-encoder.ts`; (c) the status item's line forms and their priority.

### @team-lead — 2026-12-07

**Env-file form decided: A, a new `<project>-alert.env` listed by the worker only** (addendum 2's provisional form becomes final). Under the Principal's loop grant, on devops's measurement.

- **Why:** under A an address that was never set stops the deploy at `render-env` without quarantining the release, so writing the file lets the next poll deploy; under B the same mistake quarantines the release for good and needs a new build. A keeps the address in the worker alone, as seceng's R10 names; B would also put it in front of auth, the internet-facing service.
- **What A costs:** no rollback across this one release on staging (`guard-env`, both automatic and by hand; INFRA §8.15). Staging holds synthetic data and the previous image runs on 0041/0042 anyway; production has no release yet, so it loses nothing.
- **Passed over:** B, a second line in the existing mail env file, which keeps rollback and needs no guard-policy or compose change.
- **Not measured:** compose's missing-file text was read on Compose 5.8.1, not the 5.7.1 pin. Tests assert the refusal reason and the file path, not the full sentence.
- The operator steps are four under either form.

### @team-lead — 2026-12-07

**journal_chain's key decided: `PRIMARY KEY (entry_id)` plus `UNIQUE (entity_id, journal_number)`; no exemption from C-18.** The lead's pick, agreed by seceng at 73203ef3 (which withdraws its acceptance of an exemption at 1a1f208d) and proposed by the architect, whose ruling had keyed the table by (entity, journal number) without checking it against C-18.

- **Why:** two constraint lines in the unmerged 0041 and `ledger.ts` avoid growing a control's exception list; no tenant ledger table has a non-uuid key today; the primary key now also refuses chaining one entry twice. The encoding, vectors, verifier and `head()` are unchanged, and pgTAP 02 stays at five entries.
- **Passed over:** a sixth `pk_not_uuid` exemption with a test that no foreign key references the table; a new uuid `id` column (no column default is allowed, so the writer and the backfill would each generate it).
- The architect records it as addendum 6 with the exact constraint names; backend and qa change code and tests only from that sha.

### @qa-engineer — 2026-12-07

**POLY-109c gate record: 6f7beb6a** (one test commit on top, 9df3a3ae, unpushed when written)

| Run | sha | Result |
|---|---|---|
| tests/db whole | 16737fbc | 117/117 files, 3234 pass, 1 skip (opt-in slow-client measurement, POLY_MEASURE_S6). Stands: later diff is restore-lib.sh and two review files |
| drill-trigger-list | 6f7beb6a | 4/4 |
| backup | 6f7beb6a | 183/183, unedited |
| tests/infra | 6f7beb6a | 736 pass, 3 skip |
| ops/test_deploy_t13.py | 6f7beb6a | 5/5 |
| ledger-read with new L4 cases | 9df3a3ae | 22/22 (about 8 s added) |
| provision | 16737fbc | 279/279 |
| image | 16737fbc | 107/109; the same 2 secret-file permission cases fail on main on this Mac |
| ops and operator suites | 16737fbc | by CI run 47790361156 only (test_status.py alone: 66/66) |
| pnpm pre-pr | 16737fbc | 20 steps ok, 1 fail: Compose pin 5.7.1, this Mac has 5.8.1 |
| pnpm test, tests/config | 16737fbc | unit green; config 106 pass, 15 skip |
| deploy-real | | CI only |

Suite time, same Mac, same night, against main 66309df: db 7.3 min (main 6.5, +0.7); backup 11.9 min (main 12.9; 17.8 at 16737fbc, which hit CI's 20-minute cap).

R8: one verify_chain call on 5 entities x 10,000 entries: 0.45 s against the 60 s timeout.

Ruled items: H1-H33, R1-R10 and addenda 1-6 each have a test. Not covered: H21 `downgrade` (unreachable with one version); H29's Path B ping (not built, POLY-103).

Red-first, security tests:
- 915e30bb, 88ce673a before 85fcf583: chain at commit, H5, H6, H9-H12.
- e736d0a3 before a2d8a0ad: poly_verify reach and WITH CHECKs, verifier text, vectors.
- 0976e17a before a2d8a0ad and f9d82150: verifier, backfill, head(), worker job, check-config (rerun: 40 red / 15 green, all "does not exist").
- 3f58e9be before 5ad3a5d4 and abde4102: drill list, DR12, status.
- NOT red-first: grant tests H1-H4 (after 85fcf583). Shown red since on planted faults: chain triggers disabled 11/34 red; INSERT granted to poly_app 2/34 red.
- 9df3a3ae: red by removing each of the two new L4 refusals.

For POLY-189: the L4 "unreadable" shim matches the text `from pg_trigger`. A rewording fails loudly (the case asserts it fired), never a false pass; tag each lib query and match the tag.

### @team-lead — 2026-12-07

Acceptance criteria ticked at 6d6b06df, each against qa-engineer's proving tests (tests/db unless a path is given):
1. ledger-chain-grants.test.ts (privilege set, H2 refusals, UPDATE/DELETE/TRUNCATE refused); ledger-chain.test.ts (head on the counter, no hash column on journal_entry).
2. packages/ledger/src/chain-vectors.test.ts; ledger-chain-text.test.ts.
3. ledger-chain.test.ts, "the late-line guard".
4. ledger-chain-verify.test.ts, ledger-chain-grants.test.ts, apps/worker/src/jobs/ledger-verify.test.ts, tests/config/check-config.test.ts; the wrapper verifyTargets() against a database at 6d6b06df. The criterion's "via app.job_targets" was ruled as app.verify_targets() (H28, ruling ce0af678).
5. ledger-chain.test.ts, "head(tx, entityId)" (signature per ruling §6).
6. ARCH §3.2.9 Tests: table in qa-engineer's gate record; export-head equality is POLY-110.
Added item (drill trigger list): drill-trigger-list.test.ts; tests/infra/backup/ledger-check.test.ts.
Not tested: the verifier's `downgrade` branch, unreachable until alg_version 2 (seceng accepted, 6a2f615a).
Sub-issues closed: 109a @ dd5442bf, 109c @ 6d6b06df, 109d @ 90e62840, 109e @ 6f7beb6a. Verdicts: seceng pass at 6f7beb6a (18e3b200); architect pins review 8c93f673.

### @team-lead — 2026-12-07

PR opened: https://github.com/richmosko/polycarpic/pull/202. Awaiting Validate.

### @team-lead — 2026-12-07

Validate passed; merging via PR #202. Closing.
PR run 47806461913 on 0965c6ad: 14 of 14 jobs green in 14.2 min (db 12.9 of 15, backup 11.7 of 20). seceng pass held at 0965c6ad; architect pins review 8c93f673; qa-engineer gate record above.
Staging prepared before the merge, by team-lead on the Principal's go-ahead: deploy timer disabled, ops tool git-0965c6ad7d06 installed, staging-alert.env and prod-alert.env written (edge, host and mail env files unchanged by sha256), poly_verify created (Cannot login), Docker not upgraded. provision-check: one FAIL, H20 (the timer, disabled on purpose). The runbook's Docker dry-run needs `sudo` on the simulated install; without it apt cannot read Docker's repository list and answers "no Docker upgrade" regardless.
