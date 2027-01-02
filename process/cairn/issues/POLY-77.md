---
id: POLY-77
title: Real-data import adapter for GA (SimpleFIN and/or CSV/OFX file import)
status: backlog
milestone: POLY-M10
parent: null
blocked_by: [POLY-64, POLY-130, POLY-193, POLY-196]
assignee: null
labels: [import]
priority: null
pr: null
created: 2026-09-28
updated: 2027-01-02
---

ARCH OQ-7. PRD goal 1 (100% of one entity's transactions through import → draft → confirm) needs a real data path; no backlog story covered one. Scope settled by the data-source ruling (2026-11-06): GA needs the credential-free CSV/OFX file import working end to end; a direct free API and Plaid follow, SimpleFIN only if a custodial needs it. Each adapter implements the ImportAdapter interface from POLY-64 (ARCH §2.3).

## Acceptance criteria

- [ ] File import (CSV/OFX) runs end to end into drafts for a real custodial; direct and Plaid adapters follow in that order.
- [ ] The adapter implements ImportAdapter and passes the same import-layer test suite as the fake source.
- [ ] Credentials (if any) are sealed via packages/secrets and never logged; unlink revokes at the provider.
- [ ] The log canary (SECURITY C-33) is in CI before this adapter merges: a seeded credential and account number never appear in any log line.

## Comments

### @architect — 2026-11-08

Decomposition 2026-11-08: scope settled by the data-source ruling (2026-11-06, OQ-7). GA needs the file import path (CSV/OFX) working end to end; a direct free API and Plaid for the Principal's custodials are additional, SimpleFIN only if a custodial needs it. Before GA the Plaid Sandbox runs on staging, and a backup restore drill (POLY-116) is the GA gate. C-33 log canary added (lead ruling).

### @team-lead — 2026-12-05

From POLY-130's build review (seceng, N1 and N3), to do where the keyring is first really used:
- N1: any failure to open the keyring file, a permission error included, is reported as `KeyringMissing`. It refuses safely, but an operator whose worker cannot read a root-owned 0400 file is told the file is missing. Give it its own named error; that changes the error texts, so it is a conditions change with seceng.
- N3: if `readSync` throws partway through the keyring file, the partly filled buffer is not zeroed and a raw fs error escapes (its message carries the path, never key bytes). Zero the buffer and map the error in the same change as N1.

### @team-lead — 2026-12-06

Carried from POLY-64 (seceng, RC10d and RC10e in `process/cairn/reviews/POLY-64/security-review.md` @ 465a42b1). **A decision for the Principal before this issue seals a real credential.** Web seals to whatever public key its mounted file `CREDENTIAL_PUBLIC_KEY_FILE` names; nothing ties that key to the worker's keyring. Someone who can alter web's mounted file (host or Compose access, or a tampered image) could have every credential linked meanwhile sealed to their own key and open it later, offline, from any database dump or backup. In POLY-64 the reach is nil: only job grants are sealed, and a grant sealed to a foreign key makes the poll fail loudly. The stronger option, which seceng recommends building here: at start the worker publishes the public keys of its keyring through a worker-only definer into a table `poly_app` can read but not write, and link refuses a recipient not in that table. Cost: one table, one definer, one startup write, about half a loop-day (unmeasured).

### @team-lead — 2026-12-06

Carried from POLY-64's architect build review (`process/cairn/reviews/POLY-64/arch-build-review.md` @ 3cd36de8, advisory 1). In POLY-64 `ingest` always calls `fetchTransactions(null, …)` and `adapterFor` refuses every provider but `fake`. A real adapter must read `provider_connection`'s sealed columns under the worker's SELECT policy and pass them to the opener; that read is unbuilt.

### @team-lead — 2026-12-06

From POLY-191 (Principal, 2026-12-06): a bank transaction of exactly 0.00 cannot be posted (the ledger holds no zero line; refused as G5 `zero_amount`) and POLY-191 gives it no way to leave For review. The built-in source never produces one. Before the first real feed goes live, decide what happens to such rows: a dismiss action with its own record, or not importing them as review rows at all. seceng and the designer rule it then.

### @team-lead — 2026-12-06

From POLY-191 (ruling addendum 13 and §6a): (1) nothing stores a row's position inside an import batch, so For review cannot show the bank's own order; a real adapter should set an import sequence column on raw_transaction at import (a migration on the import tables). (2) raw_transaction.memo is not sent to the review screens while the fake stores NULL; the designer places it in Bank details when a real feed fills it.

### @team-lead — 2026-12-09

From POLY-194's ruling (2026-12-09, `process/cairn/reviews/POLY-194/ruling.md` §10 S2): the fake source and the persona providers are linkable in every mode. Persona data in a production book is a product risk, not a security boundary. When this issue brings the first real provider, hide `fake*` providers outside development and staging (the registry is the one place to do it).

### @team-lead — 2026-12-09

Correction to the note above, and one more from POLY-194 (2026-12-09). (1) The lead picked seceng's form over the deferral: POLY-194 itself refuses a fake or persona link when APP_ENV=production and omits those providers from the list (conditions N11, SECURITY T-110), so nothing is left for this issue there. (2) Deferred here by condition N23a (`process/cairn/reviews/POLY-194/security-conditions.md`): showing the user that a revoke at the provider failed. With fake sources a revoke cannot fail; the first real provider makes it possible, so this issue builds the failed state and its notice.

### @team-lead — 2026-12-09

From POLY-194's build reviews (2026-12-09), for the first real provider: (1) seceng A4: `revokeConnection` builds the sealed credential with `alg_version: 1` hard-coded instead of the stored value; harmless while no credential exists, wrong once one does. (2) Architect: a slow provider revoke holds the job's transaction open; measure it and decide whether the provider call moves outside the transaction.

### @team-lead — 2026-12-09

From POLY-205's ruling (architect, 2026-12-09, `process/cairn/reviews/POLY-205/ruling.md` @ beb45d0a). A connection whose grant names a replaced or retired credential key is marked `key_unavailable`. Unlinking it can never finish: `app.finish_unlink` runs only under the `connection_revoke` job, and that job starts by opening the grant, which can no longer be opened. The architect's path for this issue: `app.unlink_connection` (the user's session and step-up) takes a `key_unavailable` connection straight to `unlinked` with no provider revoke. It needs seceng's ruling and the Principal's acceptance before a real provider, because the token at the provider is then never revoked by Polycarpic; the page must tell the user to remove the access at the provider themselves. With only test-data providers there is nothing to revoke.

### @team-lead — 2026-12-09

Carried from POLY-205 (seceng, `process/cairn/reviews/POLY-205/security-conditions.md` §2, 2026-12-09), each before this issue seals a real credential: (1) P3, a question for the Principal: an offline copy of the keyring's private half, made once by a `keyring-export` that shows it only on an interactive terminal (about 0.25 loop-day), or none, in which case a lost disk means every connection is re-linked. (2) Key rotation tooling (`init-keyring` appending `k2` and keeping the old line), built together with the fingerprint each grant was sealed to, which also lets a restart clear `key_unavailable` after a malicious replace (the stronger form of P2, which the Principal accepted without it on 2026-12-09).

### @team-lead — 2026-12-09

From POLY-205's staging read-back (2026-12-10): with the new ops bundle, `provision-check` on the box reports `FAIL H6` because the prod secrets root lacks `web/credential_public_key` and `worker/credential_keyring`. Nothing runs `provision-check` (no deploy, unit, timer or status item), and prod is not deployed. `provision --stage host` writes both as `none` when prod is provisioned; until then the FAIL stands. Not fixed by hand, by the lead's call: a hand-written command on the prod secrets root for a check nothing acts on.

### @team-lead — 2026-12-10

From POLY-65: the Rules page shows a bank's category code as sent (for example FOOD_AND_DRINK_GROCERIES); DESIGN states the page shows no display label for a provider's code. A code to label map belongs with each real adapter.

### @team-lead — 2026-12-10

From POLY-210 (Principal's decisions, 2026-12-10; inventory §3 and §8):
- **Feed start date.** A custodial account added by hand can be linked to a feed later. At linking the manager picks a start date; rows the feed delivers from before it are kept but never offered for posting, so hand entries are not counted twice.
- **Two feeds on one custodial account** are refused.
- **Loan and mortgage custodial types.** Until they exist, a loan is added by hand as a plain liability under POLY-210.

### @team-lead — 2026-12-10

Principal, 2026-12-10: the loan and mortgage custodial types noted above are to be built before the production launch.

### @team-lead — 2026-12-12

From the Principal, 2026-12-12: years of history predate the aggregator's window and must be ported, on accounts that keep importing going forward. File import is the path for that volume; product-manager to say whether this issue moves ahead of POLY-1.0.

### @team-lead — 2026-12-12

From POLY-216 (architect-points.md §3 @ 6ff228d2, seceng-preconditions.md § P6.2 @ d0218ef5): POLY-216 revokes poly_app's INSERT on import_batch, raw_transaction and raw_transaction_payload so a manager session cannot write a bank row. A manager-uploaded CSV/OFX file is a bank row the manager wrote, so this loop brings that ability back by design.
Proposed acceptance criterion (the architect's recommendation; the Principal has not ruled it): the batch records whether it came from a file or a feed and who uploaded it, and Posted shows it. seceng re-evaluates SECURITY R-46 in this loop.

### @team-lead — 2026-12-12

From POLY-216 (Principal's question, 2026-12-12). Proposed acceptance criterion, not ruled: a transaction present both in an uploaded file and in the feed for the same account is detected and shown as a likely duplicate before posting; neither row is dropped silently.
For the architect at this issue's ruling: the feed start date above is picked by the manager at linking, while POLY-216 (ruling A3) computes it as the earliest imported transaction date. One rule has to hold for both.

### @team-lead — 2026-12-12

From POLY-216 (A2, Principal 2026-12-12): a bank row dated on or before a linked account's opening balance is refused at posting and stays For review until the opening is moved earlier. The dismiss action noted above must cover such rows, for a manager who does not have the earlier balance.

### @team-lead — 2026-12-13

From POLY-220 (the Principal closed R-47 on 2026-12-13): a file import of history must read the custodial feed ranges (`custodial_feed_current`, ARCH feed ranges, SECURITY C-96). A manager can move a feed start earlier with step-up, a reason and an audit event, and adjustments can then be dated on those days; an imported file covering the same days would count them twice unless the import is checked against the ranges and against adjustments already dated there. seceng rules this at the adapter's ruling; one candidate control is refusing a move earlier than the earliest row the bank reports.

### @team-lead — 2026-12-17

Notes from POLY-253 and the Principal's discussion of 2026-12-17, for this issue's plan. From memory of Plaid's API, to be confirmed against its documentation here: `/transactions/sync` is cursor-based (added, modified, removed) and not billed per call; `/transactions/refresh` is the billable add-on; webhooks announce new data; history depth is set per Item when the link is made (up to about 24 months), so the adapter declares its depth in days and each account's feed start filters what is offered. The first pull is slow and announced by webhook: the "History is still arriving" line must hold until it ends. From seceng's review of POLY-253: add a check that every adapter the importer can serve is in the provider registry, so none is served with no declared depth and an uncapped first read (`packages/import/src/history-depth.test.ts` covers registry entries only). Institution name comes from the bank, not "Plaid".

### @team-lead — 2026-12-18

From POLY-204 (2026-12-18). (1) BLOCKING before the first real-bank adapter makes a call: write the batch row as running and commit it before each provider call, with the daily limit counting it; a failure updates the row. POLY-204's in-memory attempt log is emptied by a worker restart or crash loop, and failed unrecorded runs can reach almost twice the daily limit in one worker's lifetime (seceng SC6, `process/cairn/reviews/POLY-204/security-review.md`). Shipping a real adapter without it is a risk for the Principal to accept. (2) Nothing sets link health `stale` today; when Plaid does, decide the card's wording and whether Sync now refuses it (`link_unhealthy`). (3) "Refresh from bank" (billable) sits beside Sync now in the drawn group; webhooks come first for Plaid. (4) A declared provider must allow at least 5 runs a day (reserve of 4).

### @team-lead — 2026-12-18

From POLY-196 (parser sandbox), for real parsers:
- Every parser fits `@poly/parse` and works in bounded pieces: one row at a time, lines of at most 64 KiB, a 32 MB heap. It is gated by the image job at 1, 4 and 8 MiB.
- Input is capped at 8 MiB and 20,000 rows per answer. A busy account's first two-year Plaid import can exceed that (about 1 to 2 KB per transaction) and would fail on every retry: the adapter must fetch by cursor so no single answer nears the cap.
- A provider transaction id repeated within one answer refuses the batch (`row_duplicate`). Banks are known to reuse OFX ids: check this rule before an OFX parser ships.
- Import-file uploads are capped at 8 MiB.
- seceng follow-ups: an unknown refusal code mid-stream fails as `row_shape`, not `answer_invalid`; the policy self-check does not stop a policy edit adding keys such as `pid` to a noNetwork service.

### @team-lead — 2027-01-02

From POLY-193: the link notices are written by a trigger on `provider_connection.link_health`, whoever sets it, so this issue only has to set `token_expired` and `stale`. Two things it must make true: (1) the stale notice reads "imports keep trying on their own", but `app.job_targets` polls only `link_health = 'ok'`: a stale link must stay in the poll, and return to `ok` when data arrives; (2) `token_expired` tells the members to unlink and connect again, so set it only when the provider says the grant is dead, not on a passing failure.
