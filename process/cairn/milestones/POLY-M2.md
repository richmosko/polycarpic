---
id: POLY-M2
name: Ledger, Import & Dashboard
kind: product
major: POLY-V1
status: in-progress
target_tag: null
ga: false
---

**Layers:** L3 ledger, L4 import (raw) + fake adapter, L5 posting, L7 first screens (docs/ARCH §2.1, §11).

**Definition of done:** the fake persona 1 import lands raw rows (hash de-duped), and rules propose drafts. Confirming a draft posts a balanced entry, and posted rows reject UPDATE/DELETE at the DB. Corrections are reversal + new entry. Categories and tax-treatment tags apply. The per-entity dashboard renders the posted entries in under 2 s at single-household scale.

**Re-cut 2026-12-15** (`process/DECISIONS.md`): the open issues left here are POLY-223 (combine posted entries) and POLY-63 (per-entity dashboard), which close the definition of done. They run side by side (ledger database; web reads). The rest moved to POLY-M2a (chart of accounts), POLY-M2b (notices and members) and POLY-M2c (import and drill upkeep).

**Stories:** POLY-107 (ledger core), POLY-108 (custodial accounts), POLY-130 (secrets seam: seal, open, bound opener; gap filed 2026-11-09), POLY-64, POLY-65, POLY-109 (hash chain + verifier), POLY-110 (export with ledger fingerprint), POLY-210 (manual accounts anywhere), POLY-211 (manual journal entry), POLY-63 (in that order: the dashboard needs posted entries to show; POLY-210 and POLY-211 run ahead of it so hand-added accounts carry balances, Principal 2026-12-10), POLY-206 (General Ledger screens). With POLY-M1 this is the first Implement slice (Principal, 2026-11-06).

**Hash chain (Principal, 2026-11-07):** the per-entity ledger hash chain and its weekly verifier ship with the ledger (SECURITY C-24, docs/ARCH §3.2.9); its issue is POLY-109, and the export that carries the head is POLY-110.

**From POLY-M1 (regroup of 2026-11-25):** POLY-166 (per-entity second-step lock; designed in POLY-91's ruling, built here before POLY-110 makes shared entities common). POLY-63 is blocked by POLY-133 (the shell's entity selector, POLY-M1). POLY-107 needs only done issues, so this milestone can start before POLY-M1 closes.

**Loop tiers for the open issues (proposed 2026-12-09; `process/WORKFLOW.md` → Loop tiers).** The lead confirms each tier with the Principal at that loop's start.

| Issue | Tier | Reviewer(s) | Why |
|---|---|---|---|
| POLY-65 Categorization and tax tagging | Full | architect, seceng | New ledger columns and posting rules, a tax wrapper on accounts, and three tax questions the ruling must bring to the Principal |
| POLY-194 Connection management | Full | architect, seceng | Job grants, the permission matrix, sealed columns and the unlink path |
| POLY-193 Link health and notifications | Full | architect, seceng | A new per-recipient table under row-level security, audit events and email |
| POLY-198 Members list for every member | Full | architect, seceng | Reverses a rule SECURITY states (§4.2.1, C-15); small build |
| POLY-189 + POLY-190 Ledger and drill follow-ups | Full | architect, seceng | One folded loop: triggers, timeouts and guards on ledger tables, and the drill's checks that read them |
| POLY-210 Manual accounts anywhere | Full | architect, seceng | Replaces the account guard and the postable rule, adds a delete path and an inactive column |
| POLY-211 Manual journal entry | Full | architect, seceng | A new write route onto the journal |
| POLY-216 Hand entries on linked accounts | Full | architect, seceng | Widens the hand-entry guards of POLY-211 to linked accounts and adds the database refusal of an unmarked entry (SECURITY R-46) |
| POLY-220 Custodial accounts without a feed | Full | architect, seceng | Replaces the computed feed start with a stored one, rewrites the hand-entry and import date guards of POLY-216, and adds a link route with a step-up path (closes SECURITY R-47) |
| POLY-206 General Ledger screens | Standard | seceng | Read-only screens over ledger reads; the first register of an entity's lines |
| POLY-63 Per-entity dashboard and search | Standard | seceng | Reads behind guards already built; the first page of an entity's data (404, never 403) |
| POLY-192 Custodial account create control | Standard | seceng | A control over an API that exists; the R-41 decision is the Principal's |
| POLY-201 Persona profiles and persona 1 | Standard | architect | Test-data generator; no guarded path changes |
| POLY-200 + POLY-185 MFA-lock and web follow-ups | Standard | seceng | One folded loop: a notice, two measurements and three tidy-ups; rises to Full if `app.has_role` changes |

Order notes: POLY-193 builds the notification list that the notices on POLY-200, POLY-189 (chain break) and POLY-198 (member added or removed) use, so it runs before them. POLY-201's staging criterion needs POLY-194. POLY-63 runs after POLY-65 and reads best after POLY-201.
