# State

> Live dashboard of where the project is. Updated by the team-lead at every phase transition, feature completion, and release.
>
> **Durable work state lives in the tracker, not here.** Majors, milestones (the roadmap), and features are cairn artifacts under [`process/cairn/`](cairn/) — view them on the board (`/cairn`, `http://localhost:8766/`) or list them with `scripts/cairn/cairn ls`. This file keeps only what the tracker deliberately doesn't model: the current phase, the active feature pointer, and shipped releases. **No history accumulates here** — this file is auto-injected into every session, so it holds only current state; work history lives in the tracker (issue comments), the git log, and the PRs.

## Current Phase

**Phase:** Implement — milestone `POLY-M1` Foundations closed 2026-12-02 by POLY-106 (PR [#190](https://github.com/richmosko/polycarpic/pull/190)); `POLY-M2` (Ledger, Import & Dashboard) started 2026-12-04 with POLY-107 and closed 2026-12-15 by POLY-223 (PR [#234](https://github.com/richmosko/polycarpic/pull/234)). POLY-M1 was (L0 platform, L1 identity & tenancy, L6 app shell; `process/cairn/milestones/POLY-M1.md`). Plan gate approved 2026-11-09 (POLY-127): ARCH v1.11, SECURITY v1.4, INFRA v1.2 and DESIGN v0.17 were approved at the gate; current versions are in each doc's header. `POLY-C` closed and archived. The first session's issues (POLY-76, 82, 83, 84, 85) are done; the look-and-feel reference is DESIGN's styled screens (`docs/DESIGN/styled-screens/`).  
**Started:** 2026-11-09  
**Driver agent:** backend-lead (qa-engineer drives Validate)  
**Gate criteria:** _see [`WORKFLOW.md`](WORKFLOW.md)_

## Active Feature

A feature = one cairn issue = one PR = one Implement→Validate loop. Exists only during Implement phase. This is a pointer — the issue file (`process/cairn/issues/<ID>.md`) is the record.

**POLY-274** (Sandbox off: repo matches) — In Progress, milestone `POLY-D`, branch `feature/poly-274-sandbox-off`, started 2026-12-25. Goal: the repository describes the shell sandbox as off, as the Principal set it on 2026-12-25, and nothing in settings, docs, scripts or tests requires it.

- **Before it:** POLY-224 (Sandbox for teammate shells) merged 2026-12-25 via PR [#280](https://github.com/richmosko/polycarpic/pull/280) — SECURITY 1.76.0; the sandbox is on since 2026-12-21 (PR [#277](https://github.com/richmosko/polycarpic/pull/277)), doc PDFs render in CI, and the host list sits in the Principal's user settings under `strictAllowlist`; follow-ups on POLY-271, POLY-272, POLY-273, POLY-269 and POLY-267.

- **Before it:** POLY-268 (Staging box: old images never removed) merged 2026-12-21 via PR [#279](https://github.com/richmosko/polycarpic/pull/279) — INFRA §8.17 added; the one-time image sweep on the box is the Principal's to run.

- **Before it:** POLY-265 (Loop cost attribution) merged 2026-12-21 via PR [#276](https://github.com/richmosko/polycarpic/pull/276) — no doc changes.

- **Before it:** POLY-187 (CI and test follow-ups 3) merged 2026-12-20 via PR [#274](https://github.com/richmosko/polycarpic/pull/274) — no doc changes; follow-ups on POLY-265 and POLY-266.

- **Before it:** POLY-188 (Layer lint follow-ups 2) merged 2026-12-20 via PR [#273](https://github.com/richmosko/polycarpic/pull/273) — SECURITY 1.70.0, no migration.

- **Before it:** Three parallel loops of milestone `POLY-D` merged 2026-12-20, no doc changes: POLY-254 (Teammate memory writes refused) via PR [#270](https://github.com/richmosko/polycarpic/pull/270), the shell half of its third criterion on POLY-224; POLY-252 with POLY-264 (Unit runs clash over the Vite cache; CI: print-pdf cleanup test flakes) via PR [#272](https://github.com/richmosko/polycarpic/pull/272); POLY-231 (Board: milestone lane order) via PR [#271](https://github.com/richmosko/polycarpic/pull/271); follow-ups go on POLY-187.

- **Before them:** POLY-262 (Chart and picker fixes, holding POLY-239 to 242, 258, 260 and 261) merged 2026-12-20 via PR [#268](https://github.com/richmosko/polycarpic/pull/268) — ARCH 1.72.1, DESIGN 0.70.0, no migration; it closed milestone `POLY-M2c`; follow-ups on POLY-263 and POLY-264.

- **Next:** POLY-269 (install.sh: box checks what it receives, P1) in `POLY-D`, with POLY-271 in or after its loop; then `POLY-M2b` (Notices & Members), eight issues with POLY-255 first. Until POLY-269 lands the Principal runs `install.sh` from a terminal outside Claude Code. POLY-M2c is closed and read back on staging 2026-12-20 (8cd6ec4), its archive waits for the release tag.

- **Before it:** POLY-243 (Chart of accounts: five top levels) merged 2026-12-20 via PR [#267](https://github.com/richmosko/polycarpic/pull/267) — ARCH 1.72.0, SECURITY 1.69.0, DESIGN 0.68.1, migration 0067; follow-ups on POLY-257, POLY-258, POLY-259.; read back on staging 2026-12-20 (f882f27, 68 migrations).

- **Before it:** POLY-221 (Feeds follow-ups) merged 2026-12-19 via PR [#265](https://github.com/richmosko/polycarpic/pull/265) — DESIGN 0.67.0, no migration; follow-up on POLY-256; read back on staging 2026-12-19 (c1c2bad).

- **Before it:** POLY-204 (Sync now and import schedule) merged 2026-12-18 via PR [#263](https://github.com/richmosko/polycarpic/pull/263) — ARCH 1.69.2, SECURITY 1.66.0, DESIGN 0.65.0, migration 0065; follow-ups on POLY-77 and POLY-221.

- **Before it:** POLY-253 (Connect window: save and create accounts) merged 2026-12-18 via PR [#261](https://github.com/richmosko/polycarpic/pull/261) — DESIGN 0.64.0, ARCH 1.68.1, SECURITY 1.65.0, migration 0064; follow-ups on POLY-77, POLY-204 and POLY-221.

- **Before it:** POLY-202 (Couple persona) merged 2026-12-17 via PR [#260](https://github.com/richmosko/polycarpic/pull/260) — ARCH 1.67.3, no migration; loaded on staging by the Principal 2026-12-17; follow-ups on POLY-252 and POLY-253.

- **Before it:** POLY-244 (Page and search speed) merged 2026-12-17 via PR [#259](https://github.com/richmosko/polycarpic/pull/259) — ARCH 1.67.2, SECURITY 1.63.0, no migration; follow-up on POLY-251.

- **Before it:** POLY-190 (Restore drill and database rules) merged 2026-12-17 via PR [#258](https://github.com/richmosko/polycarpic/pull/258), and POLY-189 closed with it — ARCH 1.67.1, SECURITY 1.62.0, migration 0063; follow-ups on POLY-245; staging needs the Principal's steps in `process/cairn/reviews/POLY-190/staging-steps.md`.

- **Before it:** POLY-238 (Dashboard reads: time no longer follows other entities' rows) merged 2026-12-17 via PR [#257](https://github.com/richmosko/polycarpic/pull/257) — SECURITY 1.61.0, no migration; follow-ups on POLY-244; read back on staging 2026-12-17 (57c9993e).

- **Before it:** POLY-225 (Header search) merged 2026-12-16 via PR [#255](https://github.com/richmosko/polycarpic/pull/255) — ARCH 1.67.0, SECURITY 1.60.0, DESIGN 0.60.1, migration 0062; it closed milestone `POLY-M2d`; follow-ups on POLY-238, POLY-189 and POLY-187.

- **Before it:** POLY-226 (Dashboard rows: sparklines and last fed) merged 2026-12-16 via PR [#254](https://github.com/richmosko/polycarpic/pull/254) — ARCH 1.66.0, DESIGN 0.60.0, no migration; investment-row charts on POLY-237.

- **Before it:** POLY-235 (M2a screen follow-ups) merged 2026-12-16 via PR [#252](https://github.com/richmosko/polycarpic/pull/252) — DESIGN 0.59.1, no migration.

- **Before it:** POLY-236 (Lead context diet) merged 2026-12-16 via PR [#250](https://github.com/richmosko/polycarpic/pull/250); its measurement is on POLY-225.

- **Before it:** POLY-212 (Account move and renumber) merged 2026-12-16 via PR [#247](https://github.com/richmosko/polycarpic/pull/247) — ARCH 1.65.0, SECURITY 1.59.0, DESIGN 0.59.0, migration 0061; it closed milestone `POLY-M2a`; follow-ups on POLY-235, POLY-189, POLY-187, POLY-224 and POLY-233; read back on staging 2026-12-16 (66a0b6a7, 62 migrations).

- **Beside it:** POLY-234 (Caddy and rclone: Go and x/net CVEs) merged 2026-12-16 via PR [#248](https://github.com/richmosko/polycarpic/pull/248) — INFRA 1.3.66; the edge runs it as `edge-6` since 2026-12-16.

- **Before it:** POLY-206 (General Ledger screens) merged 2026-12-16 via PR [#246](https://github.com/richmosko/polycarpic/pull/246) — ARCH 1.64.0, SECURITY 1.58.0, DESIGN 0.58.1, no migration; follow-ups on POLY-235 and POLY-189.

- **Before it:** POLY-209 (Chart templates and chooser) merged 2026-12-16 via PR [#245](https://github.com/richmosko/polycarpic/pull/245) — ARCH 1.63.0, SECURITY 1.57.0, DESIGN 0.54.6, migration 0060; follow-ups on POLY-206, POLY-233, POLY-189 and POLY-187; read back on staging 2026-12-16 (6bcae467, 61 migrations).

- **Before it:** POLY-215 (Contra accounts) merged 2026-12-16 via PR [#244](https://github.com/richmosko/polycarpic/pull/244) — ARCH 1.62.0, SECURITY 1.56.0, DESIGN 0.53.4, migration 0059; follow-ups on POLY-206 and POLY-187; read back on staging 2026-12-16 (c868053c, 60 migrations).

- **Before it:** POLY-218 (POLY-211 follow-ups) merged 2026-12-15 via PR [#243](https://github.com/richmosko/polycarpic/pull/243) — ARCH 1.61.1, SECURITY 1.55.1, DESIGN 0.52.2, no migration; follow-ups on POLY-206, POLY-189 and POLY-187. Before it the same day: POLY-232 (M2a inputs: lists and wording) via PR [#242](https://github.com/richmosko/polycarpic/pull/242), no doc changes, the Principal's picks recorded on POLY-209 and POLY-215; POLY-227 (Recent activity: hand entries) via PR [#241](https://github.com/richmosko/polycarpic/pull/241), DESIGN 0.52.1, no migration.

- **Before it:** two parallel Light loops of milestone `POLY-D` merged 2026-12-15: POLY-230 (Receiver: cache milestone windows) via PR [#236](https://github.com/richmosko/polycarpic/pull/236), no doc changes; POLY-229 (CI: split the backup job) via PR [#237](https://github.com/richmosko/polycarpic/pull/237), INFRA 1.3.65; follow-ups go on POLY-187.

- **Before them:** POLY-223 (Combine posted entries) merged 2026-12-15 via PR [#234](https://github.com/richmosko/polycarpic/pull/234) — ARCH 1.61.0, SECURITY 1.55.0, DESIGN 0.52.0, INFRA 1.3.64, migration 0058; it closed milestone `POLY-M2`; follow-ups filed via PR [#235](https://github.com/richmosko/polycarpic/pull/235).

- **Before it:** POLY-63 (Per-entity dashboard) merged 2026-12-15 via PR [#233](https://github.com/richmosko/polycarpic/pull/233) — DESIGN 0.51.0, SECURITY 1.54.0, no migration.

- **Before it:** POLY-222 (Regroup posted entries: Ungroup) merged 2026-12-14 via PR [#228](https://github.com/richmosko/polycarpic/pull/228) — ARCH 1.60.0, SECURITY 1.53.0, DESIGN 0.50.0, migration 0057; follow-ups on POLY-223 and POLY-218.

- **Before it:** POLY-219 (Correct imported entries) merged 2026-12-14 via PR [#226](https://github.com/richmosko/polycarpic/pull/226) — ARCH 1.59.0, SECURITY 1.52.0, DESIGN 0.49.0, migration 0056; follow-ups on POLY-222, POLY-218, POLY-71 and POLY-67; read back on staging 2026-12-14 (85606866, 57 migrations).

- **Before it:** POLY-220 (Custodial accounts without a feed) merged 2026-12-14 via PR [#224](https://github.com/richmosko/polycarpic/pull/224) — ARCH 1.58.0, SECURITY 1.51.0 (C-96; R-47 closed by the Principal), DESIGN 0.48.0, migration 0055; follow-ups on POLY-221 and POLY-77; read back on staging 2026-12-14 (c810a276, 56 migrations).

- **Before it:** POLY-216 (Hand entries on linked accounts) merged 2026-12-13 via PR [#223](https://github.com/richmosko/polycarpic/pull/223) — ARCH 1.57.0, SECURITY 1.50.0 (R-46 closed, R-47 accepted until POLY-220), DESIGN 0.47.0, migration 0054; follow-ups on POLY-220, POLY-71, POLY-218 and POLY-189.

- **Before it:** POLY-211 (Manual journal entry) merged 2026-12-12 via PR [#222](https://github.com/richmosko/polycarpic/pull/222) — ARCH 1.56.0, SECURITY 1.49.1 (R-46), DESIGN 0.46.0, migration 0053; read back on staging 2026-12-12 (98322569, 54 migrations); follow-ups on POLY-217, POLY-218, POLY-215, POLY-189, POLY-206, POLY-67 and POLY-77.

- **Before it:** POLY-214 (CI: split the db job) merged 2026-12-11 via PR [#221](https://github.com/richmosko/polycarpic/pull/221) — INFRA 1.3.63; the `db` job is three shards with a 15-minute cap each; the rest of the CI follow-ups stay on POLY-187.

- **Before that:** POLY-213 (Caddy image: compress CVE) merged 2026-12-11 via PR [#220](https://github.com/richmosko/polycarpic/pull/220) — no doc changes; the edge runs it as `edge-5` since 2026-12-11.

- **Before that:** POLY-210 (Manual accounts anywhere) merged 2026-12-10 via PR [#218](https://github.com/richmosko/polycarpic/pull/218) — PRD 1.7.0, ARCH 1.55.0, SECURITY 1.48.0, DESIGN 0.44.0, migrations 0051 and 0052; follow-ups on POLY-189, POLY-206 and POLY-187 (which now holds the db job split; the job's cap is 25 minutes until then).

- **Before that:** POLY-65 (Transaction categorization + tax-treatment tagging) merged 2026-12-10 via PR [#216](https://github.com/richmosko/polycarpic/pull/216) — ARCH 1.54.0, SECURITY 1.47.0, migrations 0049 and 0050; follow-ups recorded via PR [#217](https://github.com/richmosko/polycarpic/pull/217); read back on staging 2026-12-10 (66725324, 51 migrations; detail on POLY-210).

- **Before that:** POLY-192 (Custodial account create control) merged 2026-12-10 via PR [#214](https://github.com/richmosko/polycarpic/pull/214) — DESIGN 0.41.0, SECURITY 1.46.1 (R-41: warn, the Principal's decision); the staging page check for POLY-205 and POLY-194 passed on it 2026-12-10; follow-ups on POLY-204 and POLY-188.

- **Before that:** POLY-205 (Provision the credential key pair) merged 2026-12-10 via PR [#213](https://github.com/richmosko/polycarpic/pull/213) — ARCH 1.52.0, SECURITY 1.46.0 (R-45), INFRA 1.3.62, DESIGN 0.40.0, migrations 0047 and 0048; its staging check (ruling §10, which also proves POLY-194 on the box) passed 2026-12-10; follow-ups on POLY-77.

- **Before that:** POLY-194 (Connection management) merged 2026-12-09 via PR [#212](https://github.com/richmosko/polycarpic/pull/212) — ARCH 1.51.1, SECURITY 1.45.0, DESIGN 0.39.0, migrations 0045 and 0046; follow-ups on POLY-204, POLY-77, POLY-189, POLY-200 and POLY-188.

- **Previous:** POLY-185 (Web tidy-ups, with POLY-200's measurement) merged 2026-12-09 via PR [#211](https://github.com/richmosko/polycarpic/pull/211) — SECURITY 1.44.1; POLY-200 stays open (its measurement sits at the 1.25 limit; candidate fix noted on POLY-189).
- **Before it:** POLY-110 (Export with ledger fingerprint) merged 2026-12-09 via PR [#206](https://github.com/richmosko/polycarpic/pull/206) — migration 0044; follow-ups on POLY-189, POLY-114, POLY-187 and POLY-195.
- **Also open:** POLY-190 carries the Principal's ruling of 2026-12-04 to move the drill's 20-minute check to DR4 (until built, a drill on a quiet or empty ledger ends `DRILL FAILED: DR9`); POLY-189 holds the ledger follow-ups. Tooling follow-ups: POLY-187, POLY-188, POLY-185. Staging deploys `main` on its own after each green build; last read on the box 2026-12-07 (c005251, after the POLY-109 merge). Three findings of the Principal's staging run are on POLY-180.

## Releases

**Template base:** bootstrapped 2026-09-23 from [`project_template`](https://github.com/richmosko/project_template) **v0.12.2** — diff template updates against that tag when porting them here.

Full history, every tagged release with its notes, lives at [the GitHub Releases page](https://github.com/richmosko/polycarpic/releases) — this row is a pointer, not a log. Cut via `/merge-pr`; `/merge-pr` **replaces** this row (never appends) on every tag.

| Version | Date | Major line | Milestone shipped | Branch | Notes |
|---|---|---|---|---|---|
| — | — | POLY-V1 | none yet | main | No release cut |

## Decisions

The Decision Log lives alongside this file at [`DECISIONS.md`](DECISIONS.md) (under `process/`) — split out so this file stays compact for auto-loading. Append new entries there; conventions are documented in [`WORKFLOW.md`](WORKFLOW.md) → Decision logging.
