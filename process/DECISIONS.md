# Decisions

> Log of non-trivial decisions made over the life of this project. Conventions in [`WORKFLOW.md`](WORKFLOW.md) → Decision logging.
>
> This file lives **outside** `STATE.md` so it doesn't bloat the auto-loaded session context. Pull this file in explicitly when you need to recall *why* a past decision was made.
>
> **Consolidation rule (Principal, 2026-09-22):** a decision that supersedes an earlier one **replaces** the earlier entry with the condensed new guideline — do not stack reversals. Git history is the audit trail. The one-line "Supersedes" field records what was replaced.

## Format

```
### YYYY-MM-DD — <short decision title>
**Decision:** <one sentence>
**Why:** <one or two sentences>
**Alternatives considered:** <bullets>
**Approved by:** <name>
**Supersedes:** <ref to prior decision, if any>
```

---

### 2026-09-23 — PRs merge with a merge commit, never squash
**Decision:** `/merge-pr` and the GitHub UI merge every PR with a merge commit; squash and rebase merges are disabled in the repo settings.
**Why:** POLY-1 gave each teammate its own git author identity so work can be attributed by agent from the commit log. PR #3 was squashed and `main` now carries one commit authored by the Principal for the whole feature; the per-agent commits survive only on the PR. Merge commits keep every commit, and its author, on `main`, at the cost of a merge bubble and the tracker chore commits in `main`'s history.
**Alternatives considered:** Keep squash and read attribution pre-merge from the feature branch (works for cairn's close-time read, useless for any later analysis of `main`); rebase merge (linear and author-preserving, but rewrites shas so the ones quoted in issue comments stop matching `main`).
**Approved by:** richmosko

### 2026-09-23 — Finish-gate exception only for failures already red on `main`
**Decision:** `/finish-feature`'s full-suite gate may be bypassed for a PR only when every failure is already red on `main`, touches none of the PR's changed files, and is tracked in an open issue named in the PR body; the next loop takes that issue before any other feature.
**Why:** POLY-1's gate was red solely from template-scrub debris (five files, POLY-4). A gate that cannot pass for any PR is not a gate; the exception keeps the loop honest without blocking approved, verdicted work.
**Alternatives considered:** Fold the suite cleanup into the approved PR (scope creep after review); hold the PR until POLY-4 lands (blocks a verdicted feature on unrelated debris).
**Approved by:** richmosko

### 2026-09-23 — Kickoff decisions consolidated in `docs/project_kickoff.md`
**Decision:** The thirteen decision areas settled in the kickoff clarification pass (tracker = cairn with prefix `POLY`; delivery autonomy = `stop-at-merge` with per-milestone self-merge grants; per-agent git author identity; path ownership declared per task; initiatives as a PRD roadmap section; entity-owns-books tenant model; ledger in our Postgres under RLS; schema-ready multi-currency; draft→immutable imports with two-way immutability, opt-in auto-post rules, transfer matching, reconciliation; declarative reports with read-only templates; BetterAuth; Hetzner VPS primary with Vercel+Neon secondary; shadcn-svelte; pnpm monorepo with SvelteKit-hosted API; native Swift; deterministic fake provider; token + gate-cycle estimation in cairn) are recorded there, one section each, and are not duplicated here.
**Why:** One consolidated record beats thirteen ledger entries; the kickoff file is the operative source until the PRD/ARCH docs absorb it.
**Alternatives considered:** One entry per decision here.
**Approved by:** richmosko

### 2026-09-23 — Project bootstrapped from template
**Decision:** Use the `project_template` starter as the foundation for this project.
**Bootstrapped from:** `project_template` **v0.12.2**
**Why:** Provides the R→P→I→V workflow, team-agent roster, artifact conventions, and the cairn tracker out of the box. Template history (archive, metrics, reviews, template decisions, starting prompt) was scrubbed the same day; `PT-nn` citations in scripts, agent files, and `WORKFLOW.md` are kept as pointers into the template for porting future updates.
**Alternatives considered:** Bare repo + ad-hoc workflow.
**Approved by:** richmosko

### 2026-09-25 — Modular, atomic components with self-contained tests
**Decision:** Components are built as modules that each carry a test file runnable alone; prefer a new module over growing a large file, and reviews flag monolith growth. Recorded as a working principle in `CLAUDE.md`.
**Why:** Parallel feature loops on separate branches pay off only when features touch disjoint files; the second PR to merge eats the rebase, and semantic conflicts that git merges silently are caught only by tests. `scripts/cairn/cairn.py` (7,400 lines) is the standing counter-example.
**Alternatives considered:** Keep monoliths and serialize all loops; cross-branch path guards (they cannot see semantic conflicts).
**Approved by:** richmosko

<!--
Add new decisions ABOVE this comment, newest first.
-->

### 2026-09-26 — Backfill stops at the earliest otel day; the reader never arbitrates between sources
**Decision:** `backfill_tokens.py` derives a cutoff from the data file (the start of the earliest otel `window_start`), drops every record at or after it, stamps its lines `generated` = cutoff, and refuses under the lock if otel lines appear before its cutoff. `/api/tokens` keeps summing every source per bucket. Ruling: `process/cairn/reviews/POLY-50/ruling.md` §2.
**Why:** A backfill line aggregates one `(issue, role, model)` over its bucket's whole time span, so most buckets straddle the first otel day and the reader cannot split them after the fact. The cutoff under-attributes at most the records between midnight and the first otel export on that day (≤ 945 here); it never double-counts.
**Alternatives considered:** Per-window source precedence in the reader (needs date-granular backfill lines, a schema change for no gain); a `--until` flag (a value nobody would keep in sync with the data file).
**Approved by:** richmosko (POLY-50 plan confirmed 2026-09-26)

### 2026-09-26 — Checklist ticks go through a CLI; board write-back stays deferred
**Decision:** `cairn check-item <ID> <ordinal> [--uncheck] [--text <exact>]` is the one path that flips a body `- [ ]` item: exactly one byte changes, `updated` is untouched, the write is mtime-guarded and idempotent. The board's checkboxes stay `disabled`; qa's verdict ticks criteria with the CLI and commits the file by pathspec. Ruling: `process/cairn/reviews/POLY-56/ruling.md` R2.
**Why:** Cairn has had zero body-rewriting paths since 2026-08-19, and the loop's evidence chain is commits by pathspec. A CLI tick lives inside that discipline; a board tick would need a stale-snapshot check against a teammate editing the same body in a worktree and a server-side rewrite path with no commit attached.
**Alternatives considered:** Board write-back with an anchored rewrite (text + ordinal) and a conflict check (deferred, not rejected: it can be built on top of the same `check-item` core once the board has a commit story); leaving write-back deferred entirely (qa would keep ticking by hand, which is what produced the by-hand edits this issue set out to remove).
**Approved by:** richmosko (POLY-56 plan confirmed 2026-09-26)

### 2026-09-27 — cairn.py becomes a facade over a flat `cairnlib/` package
**Decision:** cairn's implementation lives in `scripts/cairn/cairnlib/`, 21 flat modules in a leaves-first dependency order; `scripts/cairn/cairn.py` holds only re-exports and the `__main__` guard, exposing exactly the original 237 public names as the same objects. Tests patch the module where the caller looks a name up, never the facade. The board's stale-engine check fingerprints the whole package directory. Ruling: `process/cairn/reviews/POLY-58/ruling.md`.
**Why:** one 8,000-line file made every cairn loop collide in the same file and let no module test alone. Keeping `import cairn` byte-for-byte compatible means the shim, the four sibling scripts and 54 test files needed no edits; the flat package (not nested sub-packages) keeps the import graph one level deep and the extraction one commit per module with the suite green at each.
**Alternatives considered:** the earlier 13-module sketch (11 backward calls, could not be extracted in order); nested sub-packages such as `readers/` (a second level of `__init__` re-exports for no boundary gain); rewriting callers to import `cairnlib` directly (touches every test and script for no behaviour change).
**Approved by:** richmosko (POLY-58 plan confirmed 2026-09-26)

### 2026-09-27 — Cairn record writes are bytes in, bytes out
**Decision:** every cairn command that rewrites an issue file goes through `cairnlib.records.read_record` / `write_record`: the file is read and written as bytes, the frontmatter is re-emitted with the file's own line ending, and nothing after the closing fence changes unless the command's edit is there. The text-mode writer is gone. `parse_frontmatter` accepts a `---\r` fence so CRLF files parse everywhere. Ruling: `process/cairn/reviews/POLY-60/ruling.md` R1.
**Why:** `set`, `comment` and `close` silently rewrote whole CRLF files to LF on first touch, so the tracker's byte-for-byte guarantee was false for every path except POLY-56's `check-item`. One seam under one fixture test per path is cheaper to keep true than five separate promises.
**Alternatives considered:** normalise every file to LF on read and declare LF canonical (breaks the guarantee by fiat and rewrites files nobody edited); fix only `check-item`'s refusal (leaves the three rewriting paths wrong).
**Approved by:** richmosko (POLY-60 plan confirmed 2026-09-27)

### 2026-09-27 — POLY-A split into tooling and research; Plan renamed POLY-C
**Decision:** the definition milestone `POLY-A` (Bootstrap & Research) is split: `POLY-A` becomes Bootstrap & Tooling and closes with the template scrub, the kickoff § 2.1 / § 2.12 workflow items, and the cairn/telemetry follow-up umbrellas through POLY-60; a new `POLY-B` (Research) carries the PRD half of the old definition and is now in progress; the Plan milestone that held the `POLY-B` id is renamed `POLY-C`. The three done issues that had no milestone (POLY-7, 8, 9) are attached to `POLY-A` so the archive sweeps them. `POLY-A` is archived with its issues.
**Why:** every one of the 60 issues under `POLY-A` was tooling work; the Research phase proper (PRD interview, user stories) has not started. Closing the tooling work as its own milestone gives the board a clean lane for research issues and lets `cairn archive` clear the 60-issue backlog, which it refuses while the milestone is open. `WORKFLOW.md` → Definition milestones already anticipates subdividing `A` when it turns out heavy.
**Alternatives considered:** close `POLY-A` as-is and start Research under `POLY-B` (Plan) — misnames the phase and leaves the definition of done half-met; keep `POLY-A` open through the PRD — the 60 tooling issues stay in the default view for the whole Research phase.
**Approved by:** richmosko (2026-09-27, items 2–4 of the session plan)

### 2026-09-27 — Audience is self-hostable by others, never hosted; baseline security engineering is a hard requirement
**Decision:** polycarpic is built so a competent stranger can run their own copy for their own household; a hosted multi-user offering is a standing non-goal, not a v1 deferral. No compliance program (GLBA, PCI DSS, SOC 2) is required for this build. The security engineering SecEng identified as baseline is nonetheless a hard NFR: aggregator tokens encrypted at rest, never logged or returned, revoked at the provider; RLS keyed on the membership join and proven safe under connection pooling, with policies on every table including staging, drafts and lots; an owner/manager/viewer permission matrix with tests; trigger-enforced append-only posted entries with reversal-only corrections; an actor column on journal entries and drafts; documented volume encryption and encrypted, tested backups with a stated RPO/RTO; superuser bypass documented as an accepted risk with the owner as approver.
**Why:** obligations follow the customer relationship, not the software. Self-hosting for others adds a packaging and documentation tax but no regulator; hosting would add a written security program, breach-notification deadlines, third-party pen tests and legal documents, which is proof and paperwork rather than code. The Principal wants the code half regardless, because the threats that exist today (a household viewer login, the owner's own ad hoc SQL) are the same ones the stricter engineering addresses.
**Alternatives considered:** household-only indefinitely (skips the packaging tax; forecloses nothing technically, but the Principal wants the recipe publishable); hosted offering kept open (would make GLBA-grade isolation, KMS and audit logging Plan-phase constraints now).
**Approved by:** richmosko (PRD v1 interview, 2026-09-27)

### 2026-09-27 — Transfers post through Cash in Transit when legs differ in date; the date window is import matching, not posting
**Decision:** a journal entry has exactly one posting date. A transfer whose raw legs share a date posts as one multi-leg entry; legs on different dates post as two entries through the seeded Cash in Transit clearing account (out-date: debit CIT, credit source; in-date: debit destination, credit CIT). The configurable date window belongs to the import layer, which uses it to recognise two raw rows as one transfer and link both to it. Unmatched legs post to CIT as open items; items older than a configurable threshold (default three business days) surface on an exceptions report. The Goals metric "CIT clears within a target window" is replaced by "CIT is fully explained at every check, zero aged exceptions".
**Why:** kickoff § 2.6 said the two legs are "paired within a date window into one multi-leg entry", which conflates matching with posting and would put two dates on one entry. Settlement time is the bank's, not a product goal; explainability of the clearing account is.
**Alternatives considered:** keep the kickoff wording and revisit in Plan (leaves a known accounting error in the requirement the architect designs from).
**Approved by:** richmosko (PRD v1 interview, 2026-09-27)

### 2026-09-27 — Quarterly estimated tax uses the annualized-installment method as a running accrual; payments are prepaid-tax assets; filing treatment follows entity tax classification
**Decision:** the estimate is the annualized-installment method run continuously. Any day of the year, per entity and jurisdiction, the app annualizes income to date by tax treatment through the applicable rates and shows three figures: the **pending liability** (100 % of annualized tax to date minus the prepaid-tax balance), the **two safe-harbor values** (prior-year basis: last year's filed tax × 100/110 % × the cumulative fraction due at the next due date; current-year basis: 90 % × annualized tax × the same fraction) with the required payment being the lesser, and the **gap** between required and pending liability. At each jurisdiction's period cutoff the period's annualized figure is frozen and stored, fixing the upcoming installment while the accrual continues on the next period; the frozen figures are exported at filing for Schedule AI / Form 2210 and the state equivalent. Due dates, period cutoffs, annualization multipliers and cumulative percentages are a **per-jurisdiction, per-filing-year lookup table** held as data (federal 25/50/75/100 over 3-2-3-4-month periods; California 30/70/70/100); rate tables likewise, storage decided by the architect in Plan. Prior-year tax is a once-a-year manual input per entity and jurisdiction. Each estimated payment is a transfer into a prepaid-tax asset account per jurisdiction (custodian IRS or state); filing is the settling entry, and whether that entry is an expense or a distribution follows a per-entity tax-classification attribute (individual, grantor trust, non-grantor trust, pass-through, C-corp). The Goals metric is: quarterly transfers into the prepaid accounts match the app's required figure, and filing shows no underpayment penalty. The CPA confirms trust and pass-through treatment for the actual entities (PRD open question).
**Why:** the drafted metric compared the app to a manual calculation, which measures nothing since filing stays in tax software. A single safe-harbor figure is skewed by a prior-year windfall; showing prior-year and current-year bases side by side with the full pending liability lets the Principal choose the payment and see what it leaves for April. The Principal already accrues continuously and pays the accrued figure at each due date, which is the annualized method; an earlier draft of this entry mislabelled that as a "projection" and listed the annualized method as a non-goal — corrected here before merge. Period tables as data keep a new tax year a row, not a release.
**Alternatives considered:** the IRS regular method (level installments judged against the year's final tax — penalises lumpy income); a single hard-coded safe-harbor method (catastrophic after a windfall year); treating estimated payments as expense on payment (misstates the balance sheet until filing); jurisdiction tables in code (a release per tax year).
**Approved by:** richmosko (PRD v1 interview rounds 1–2, 2026-09-27)

### 2026-09-27 — Development milestones are M-ordinals until designated to cut a release; timeline is self-paced; backlog seeded unmilestoned
**Decision:** development milestones under `POLY-V1` are named `POLY-M1`, `POLY-M2`, … while Plan defines their scope; a milestone is renamed to its version (`POLY-0.x`, `POLY-1.0`) only when designated to cut a release, preserving the tracker's milestone ↔ tag 1:1 rule. No milestone carries a target date; estimates come from the tracker's observed baseline after the first development milestone. The PRD's twelve story-grain issues are created now as `backlog` with no milestone; the architect files them into M-milestones and sets order in Plan.
**Why:** sequencing is not guaranteed during Plan, and an ordinal carries no promise a version name would. Dates now would be guesses with nothing behind them. Seeding early keeps the product's scope visible on the board through Plan; backlog status keeps the drive loop off them.
**Alternatives considered:** version-named milestones from the start (cleaner, less sequencing freedom); decoupling tags from milestone names entirely (a tracker spec change); holding the issue list in `temp/` until milestones exist (an empty board during Plan).
**Approved by:** richmosko (PRD v1 interview, 2026-09-27)

### 2026-09-27 — Research gate approved: PRD v1; Plan opens with UX and architecture in parallel, prototype as a live mocked dev server
**Decision:** the Research milestone `POLY-B` is closed and archived. PRD v1 (`docs/PRD/index.html`, header flipped to Approved) is the Plan-phase input: nine user stories, thirteen story-grain backlog issues, four interview rulings in this ledger. Plan (`POLY-C`) opens with two tracks in parallel rather than the kickoff's strict sequence: the ux-designer builds the design system and wireframes with the Principal via `/generate-designdoc`, while the architect starts the layer model and the GL build-vs-adopt research via `/generate-archdoc`; seceng and devops-engineer join once ARCH v1 exists. High-fidelity design is validated on the throwaway prototype at `prototype/` — a real SvelteKit dev server serving mocked pages with fake data (kickoff § 2.9), not static mockups — built from the wireframes once they exist. The lead runs every design interview itself, since teammates lack the question tool.
**Why:** the milestone's definition of done (PRD v1 approved, stories enumerated, backlog seeded) is met on `main` at PR #38. The kickoff orders design before ARCH because the API shape depends on the screens, not because the architect's research does; running both saves a phase-length wait. The Principal wants to judge look-and-feel on running pages, which the prototype was already scoped to provide.
**Alternatives considered:** holding Research open for the UX flows (the workflow template's "late Research" slot) — delays the gate for work the Plan milestone already owns; static wireframes only for high fidelity — the Principal asked for a running server.
**Approved by:** richmosko (2026-09-27, "Gate approved")

### 2026-09-28 — Cairn's theme assets and tests are localized to `scripts/cairn/`; cairn never writes under `docs/`
**Decision:** the inherited PT-69 shape, in which cairn's theme generator writes `docs/DESIGN/variants.css` and cairn's CI-run tests pin `docs/DESIGN/tokens.css` to the board's tokens, is reversed for this repo. Cairn's own design reference moves under `scripts/cairn/`, no cairn test reads any file under `docs/`, and the product design system in `docs/DESIGN/` is free to diverge from the tracker's look. Tracked as POLY-78 (devops-engineer), which must merge before the design-system branch can pass CI.
**Why:** `docs/DESIGN/` is the product's design directory and the Principal wants polycarpic's design to take its cues from Monarch Money and Origin, not from cairn. As inherited, any product palette change would fail the required `cairn` status check, so the coupling is a merge blocker, not a cosmetic one.
**Alternatives considered:** keep cairn's palette as the product base to satisfy the parity test (locks the product to tooling aesthetics); exempt `docs/` from CI's change filter (leaves the generator writing into the product tree).
**Approved by:** richmosko (2026-09-28, "ensure Cairn does not write or update anything in the docs directory")

### 2026-09-28 — seceng runs on opus
**Decision:** `.claude/agents/seceng.md` is retuned from the template default (`sonnet`, `effort: high`) to `opus`, `effort: high`. The sonnet instance spawned at Plan start was retired and respawned on opus before it produced deliverables.
**Why:** the security design for this project (RLS under connection pooling, credential encryption, purge path, threat model over a ledger) is novel system design in the same class as the architect's work, not pattern-matching.
**Alternatives considered:** sonnet with `effort: high` (the template's rationale; rejected by the Principal for this project).
**Approved by:** richmosko (2026-09-28)

### 2026-09-28 — Rulings live in the tracker record; `process/reviews/` is retired; a hand-off is never committed
**Decision:** durable rulings that exceed an issue comment's budget live at `process/cairn/reviews/<ID>/ruling.md`, inside the tracker's own parent directory, where CI's tracker-record exclusion already applies. The template-inherited `process/reviews/<ID>/` location is retired and its nineteen files moved with history. Hand-off files (drafts for the lead, decision candidates, review logs not meant for the record) are never committed: they live in `temp/`, which for a worktree-bound teammate means `temp/` inside its own worktree, pointed to by absolute path. `cairn guard-push` enforces it by refusing new files under `process/` outside the tracker record and the named process docs. Tracked as POLY-80. The same self-containment applies to cairn's own design assets (POLY-78).
**Why:** three principles from the Principal: cairn's records are self-contained under one parent; no unnecessary CI triggers; nothing that is a hand-off reaches GitHub. The inherited layout violated all three at once: a free-floating `process/` directory that the CI filter treats as test-relevant, with a hook and ten briefs telling agents to commit overflow there.
**Alternatives considered:** keep `process/reviews/` and exempt it from CI (leaves the hand-off path open and the records split across two parents); issue comments only with the line cap removed (rulings with tables and code would bloat issue files past the 24 KB board limit).
**Approved by:** richmosko (2026-09-28, "we should go with your rec on rulings")

### 2026-10-02 — Tax gap is measured against the custodial prepaid balance; the app never pays; rule auto-post counts as confirmation; corrections are "Correct entry"
**Decision:** the 2026-09-27 quarterly-tax entry stands on the pending liability: annualized tax to date minus the balance of the custodial prepaid-tax account for that jurisdiction (custodian: the tax authority). The **gap** is restated as the required payments to date (normally the safe-harbor figure) minus that custodial balance, so it shows whether the user is up to date with the authority. The app never initiates a payment: the user pays the authority at their bank, the payment arrives as an imported transaction with no counterparty, and the user posts it with the debit to the custodial prepaid-tax account; outside payments never enter transfer matching or Cash in Transit. The tax liability itself is debited only when taxes are filed; the architect details the exact journal entries for accrual, estimated payment, filing (settling against prepaid, with expense or distribution per entity tax classification), refund and balance due in ARCH. On posting: per-rule auto-post opt-in (kickoff § 2.6, POLY-64) stays in v1, and opting in counts as the user's confirmation for what the rule matches; the mechanism is unchanged, no editing of posted entries, only a "Correct entry" action that writes the reversal and replacement together, badged, with the reversal shown struck-through on click-through. Imported transactions are the immutable baseline; everything else reaches the GL by confirmation or by an opted-in rule.
**Why:** the Principal's DESIGN review (flows 5.2 and 5.3) separated what the user experiences from the ledger mechanism, and corrected a flow that implied the app moves money. Measuring the gap against the custodial balance tracks actuals and answers "am I up to date" directly; the original pending-liability definition already reflected the year-end position correctly.
**Alternatives considered:** gap as required minus pending liability (the 2026-09-27 wording; mixes two questions); dropping auto-post for v1 (loses the kickoff's rule-based posting for routine imports; the Principal kept it).
**Approved by:** richmosko (2026-10-02)

### 2026-10-02 — Sidebar information architecture: eight pipeline-ordered items; Securities and Import dissolve into Custodial Accounts and Transactions
**Decision:** the app's primary navigation is, in order, Dashboard, Transactions, General Ledger, Custodial Accounts, Allocation, Reports, Entities, Settings. Transactions is three stacked accordion cards in urgency order (Exceptions, Pending, Posted) with a per-card item limit; the Pending card is the bank-feed inbox (expansion panel with a locked custodial-cash leg and a suggested offset leg, split into a multi-row grid, group several lines into one entry through a bulk bar and modal, approve and post), and journal-entry creation is a near-full-screen modal; nothing leaves Pending until its entry is balanced, satisfies the accounting equation, matches dates, and is linked. General Ledger opens to the chart-of-accounts tree with balances and drills into a per-account register with a running balance, a page distinct from the time-ordered journal. Custodial Accounts carries each account's securities lots as a sub-card (a pull-down per security; short, long and total gains per lot and summed), the provider-item setup modal (aggregator, manual, or file source; discovered-account mapping; token refresh; unlink), link-health badges and a Sync button that also pulls positions and balances. Allocation versus target is its own page. Reports (Balance Sheet, Income Statement, Cash Flow) exists from day one with an empty state until the Statements milestone. Import statistics live with the pending items; batch-import scheduling lives in Settings. Viewers see no New, Sync or Post actions.
**Why:** the Principal found transactions, journal entries, the general ledger, custodial accounts and securities mixed together. The underlying confusion was flow versus state: imports, drafts and posted entries are a time-ordered flow; the ledger by account, the physical accounts and their positions are state. Ordering the sidebar along the pipeline and splitting the hidden GL/custodial toggle into two named items resolves it without a grouped two-level navigation, which would need interaction design for the collapsed icon rail.
**Alternatives considered:** a two-level Activity/Holdings grouping (more honest conceptually; deferred until the rail's group behaviour is designed); keeping Securities and Import as top-level items (they are a drill-down of custodial accounts and a setup task respectively); tabs instead of accordion cards on Transactions (hide the exception and pending counts that the cards surface).
**Approved by:** richmosko (sidebar interview, 2026-10-02: "That looks good", "Let's dispatch it")

### 2026-10-20 — DESIGN has one fidelity tier: every page is a styled screen; the wireframe tier is retired
**Decision:** `docs/DESIGN/` carries one fidelity tier. Every page of the product is a hi-fi HTML screen in `styled-screens/`, built on `tokens.css` + `screen.css` and the sidebar-07 shell, indexed by a thumbnail gallery in `index.html`. `wireframes/` and `wireframe.css` are deleted (PR #55, pass 13); superseded sketches that still carry a decision live in `history/`. The `generate-designdoc` skill, the `ux-designer` and `product-manager` agent definitions, `start-doc-update`, WORKFLOW and STATE are reworded to match.
**Why:** the Principal asked why wireframes exist when the design system can render every page ("I'd like for all the pages to be presented as style screens"). Once tokens and screen styles exist, a low-fi tier costs a second maintenance pass and shows the reviewer a layout that is not what ships.
**Alternatives considered:** keeping wireframes as a traffic-priority gate for low-traffic pages (two artifacts to keep in sync for no reviewer benefit); Figma as the only hi-fi record (not in-repo, not what `frontend-lead` consumes).
**Approved by:** richmosko (2026-10-20, "merge 55")

### 2026-10-22 — Design docs carry no decision history
**Decision:** `docs/DESIGN/` states what the design is and why, never when it changed or what it replaced. The Design history section, `docs/DESIGN/history/`, the spec's revision-history paragraph, the Resolved/Superseded bullets in Open Questions and the inline "pass N" annotations are removed (PR #58 and a follow-up). A resolved open question is deleted, not annotated. The `generate-designdoc` skill and the `ux-designer` agent definition carry the rule.
**Why:** the Principal: "I don't want to get into the habit of logging decision history in the design docs (we already have revision control in git)." Git holds the revisions; this log holds the rulings; the design docs stay a description of the current design that `frontend-lead` can read without archaeology.
**Alternatives considered:** keeping a compact changelog at the top of the spec (duplicates `git log` and drifts); keeping superseded sketches under `history/` (a design decision lives here or in git, not in a third place).
**Approved by:** richmosko (2026-10-22, "please purge the legacy history prose")

### 2026-11-02 — Every user owns a default Person entity; the Membership setup screen is retired
**Decision:** account creation creates a Person entity named after the user with an owner membership; it is the base unit for personal custodial accounts. There is no no-membership state: an invited user lands on the invited entity, otherwise on their Person entity. `styled-screens/membership-setup.html` is removed; Home entry becomes User Flow 5.1 and PRD story 1.
**Why:** the Principal: "each user should have a default entity allocation called Self … the base unit of personal custodial accounts." A first-run setup page was a dead end the product no longer needs.
**Alternatives considered:** keeping the setup page as the invite-acceptance landing (an invite already names its entity).
**Approved by:** richmosko (2026-11-02)

### 2026-11-02 — Roll-up model: parents include whole base entities, a base entity may sit in several parents, one level of nesting
**Decision:** Person, Trust and Business are base entities and hold accounts; Household and the new generic **Holding** type are parents that roll up whole base entities (never individual accounts, never another parent). A base entity may belong to more than one parent, so the parent link is a many-to-many junction (ARCH). Access is unchanged: membership per entity only; a parent member sees consolidated figures, and drill-through into an included entity stops at its boundary unless the viewer holds membership there, stated in the UI. The Entities screen shows the structure as a Pack map, equal-size circles, a shared entity drawn once per parent with an "also in" marker; no Venn geometry.
**Why:** the Principal: accounts "group first in base layer entities and those get included in roll ups to parent entities"; overlap allowed; "I'm ok without having the overlapping Pack visualization. The drill downs can have duplicated entity listings." Equal circle sizes keep small entities legible and never leak magnitudes across the access boundary.
**Alternatives considered:** one parent per base entity (simpler, Pack-exact, rejected for flexibility); per-account inclusion (roll-ups stop matching the base entity's own balance sheet); keeping four types with Household as the only parent (a holding structure is not a household); Venn-style overlap (degrades past three parents).
**Approved by:** richmosko (2026-11-02)

### 2026-11-02 — Tax is a sidebar item with its own screen
**Decision:** the Tax Liability view is the eighth flat sidebar item, after Allocation (Dashboard, Transactions, General Ledger, Custodial Accounts, Allocation, Tax, Reports, Entities), with `styled-screens/tax.html`; the Dashboard's tax card links into it. Status tiers: on track `gap < 0`; caution `gap ≥ 0` and the due date more than 14 days out; danger `gap ≥ 0` and the due date within 14 days or passed (the 0–14-day window was previously unassigned).
**Why:** no screen or nav path existed for the PRD §4 tax story; a per-entity, per-jurisdiction view with its own quarterly rhythm earns a top-level entry rather than a drill-down behind an often-empty card.
**Alternatives considered:** Dashboard-card drill-down only (one click deeper, invisible when the card is empty); a statement under Reports (Reports is empty until POLY-M5).
**Approved by:** richmosko (2026-11-02)

### 2026-11-02 — An unmatched transfer leg stays a staged draft until matched or explicitly approved into Cash in Transit
**Decision:** nothing reaches the ledger before approval. An unmatched leg waits in the Pending inbox for its counterpart, or the user approves it into Cash in Transit as a one-sided in-flight item; drafts and CIT items older than the threshold (default 3 business days) go to Exceptions. The PRD §2 metric covers approved CIT items plus staged drafts; reconciliation shows unapproved drafts as a known unposted delta, not a break.
**Why:** the PRD's earlier wording posted unmatched legs to CIT on arrival, which conflicted with the Plaid-style review inbox and "immutability is visible": a matcher mistake would need a visible correction.
**Alternatives considered:** post to CIT immediately (ledger mirrors the bank same day; wrong guesses fixed with Correct entry).
**Approved by:** richmosko (2026-11-02)

### 2026-11-03 — Categorical chart palette is brand-literal and vivid; the fill-vs-surface contrast rule is waived for it
**Decision:** identity-coded charts (treemap, Pack, Sankey, bars, Allocation) use seven fixed-order categorical tokens plus a neutral Other, the same values in both modes: `--cat-1` is the literal brand green `#2CFF05`, `--cat-2` the literal sky blue `#05A9FF`, and gold, magenta, cyan, violet and rose are derived at the brand pair's lightness and chroma. Each slot carries its own AA label ink and a 1px `--cat-edge` hairline (page ink at 35% light / 25% dark) plus a 2px surface gap. Colour-vision separation must pass the dataviz validator; the lightness-band and fill-vs-surface checks are accepted as failed and compensated by label, edge and gap. Assignments are fixed: accounting elements and entity types take slots 1–5, asset classes 1–4, anything else by first appearance, folding into Other past the seventh. The sequential `--chart-1..5` ramp remains the magnitude ramp.
**Why:** the first, validator-conforming palette (darkened steps for 3:1 against white) was rejected by the Principal: "too dark. the colors are muted and depressing. I would like the actual brand colors to be used, and to have the other colors mimic their brightness and intensity." The hairline was tried and kept ("that looks good"); the large neon Assets tile and the one-step-dimmer gold were accepted.
**Alternatives considered:** the darkened palette (passes every check, reads as a different brand); eight slots (every eighth hue collides with a status hue or a neighbour); darkening only the light-mode steps (contradicts the ruling).
**Approved by:** richmosko (2026-11-03)

### 2026-11-03 — Allocation is contemporaneous: no inflation toggle; targets are two-level with sub-categories
**Decision:** the nominal / inflation-adjusted (CPI-U) toggle is removed from Allocation only; PRD §4.10 still applies to time-series views (Dashboard, Reports). Asset classes carry sub-categories behind a pull-down in both the chart and the target editor; sub-targets are whole-portfolio percent that must sum to their class, and Save waits for both levels to reconcile. Sub-rows are indented under their class.
**Why:** the Principal: "the Allocation is contemporaneous, so inflation adjusted does not add relevant information"; "Allocation targets should have pull downs for sub-categories." Whether the taxonomy is fixed or user-editable, and how a security gets its sub-category, are open (DESIGN/ARCH).
**Alternatives considered:** keeping the toggle for an over-time allocation view (no such view exists); sub-targets as a share of the parent rather than whole-portfolio points (two scales on one editor).
**Approved by:** richmosko (2026-11-02)

### 2026-11-03 — Custodial figures read market value, book value, cash; the derived figure is labelled "Unrealized"
**Decision:** every custodial card and the totals card list, left to right, market value, book value, cash, then Unrealized (= market value − book value, signed, Delta-coloured). Lot rows follow the same order.
**Why:** the Principal: the order "more clearly implies that the market/book values include cash holdings"; "unrealized is more concise and more naturally descriptive" than "Market − book".
**Alternatives considered:** cash first (reads as if cash were outside market and book).
**Approved by:** richmosko (2026-11-02 order; 2026-11-03 label)

### 2026-11-03 — Transactions has a top-level account filter; every entry row names its source account and provider
**Decision:** a selector above the Exceptions / Pending / Posted cards scopes all three at once; opening Transactions from the sidebar always lands on All Transactions. Each row carries a muted source line (account · institution via provider), omitted when the filter already names one account.
**Why:** the Principal: "Mentally easier to go through if the user can select the Account that the transactions were imported from"; "Each transaction header bar should indicate somewhere which Account (and service?) the import came from."
**Alternatives considered:** per-card filters (three controls for one question); a badge per row (too loud at the mock's density).
**Approved by:** richmosko (2026-11-02)

### 2026-11-03 — Journal entries carry a per-entity, gapless, human-readable Journal ID; the General Ledger gains a Journal entries card
**Decision:** every posted journal entry shows a display number (`JE-000214` style) that is serialized per entity, gapless and never reused, distinct from the UUID key; it appears as a column on the General Ledger's new Journal entries card, the Transactions Posted card and the account register, is searchable, and deep-links to its entry. The GL card lists entries by posting date with page size, a date range defaulting to This month, and sort; it lists reversed originals and reversals by default, greyed, with the reversed original's description struck through. The chart-of-accounts tree gets a card header. Gapless numbering means ARCH must serialize postings per entity (a locked counter row inside the posting transaction) rather than a bare sequence, which would burn a number on rollback.
**Why:** the Principal asked for the header, the card ("the normal qty limit and probably a date range and sort criteria selection") and "a column for the Journal Header ID for exact reference"; on gaps: "serialized and non-reused is fine" once the only gap source (a rolled-back posting) was explained as avoidable.
**Alternatives considered:** showing the UUID (not a human reference); monotone-but-gapped numbers from a plain sequence (accountants expect gapless); hiding reversals behind a filter (the card is the audit view).
**Approved by:** richmosko (2026-11-03)

### 2026-11-03 — Transactions and General Ledger switch to tab rows; tabs carry count badges so no count is hidden
**Decision:** Transactions is one `Tabs` row — Exceptions · Pending · Posted — with a count badge on each tab (Exceptions red when non-zero), Pending as the default, and the account filter above still scoping all three. General Ledger is one `Tabs` row — Chart of accounts (default) · Balance sheet map · Journal entries — one section visible at a time; a Journal ID deep link or a treemap tile selects the matching tab. The account register expands each line to the full journal entry (every leg plus any correction trail), the same block the GL Journal entries card uses, and its Journal ID links to that card.
**Why:** the Principal: the GL "is getting a bit busy. I would like select toggle buttons at the top like the tax and Reports pages", and for Transactions "The top header … could be select buttons with count badges." This reverses the 2026-10-02 choice of stacked accordion cards over tabs, which was made because tabs hid the exception and pending counts; count badges on the tabs keep those counts visible, so the objection no longer holds.
**Alternatives considered:** keeping stacked cards with collapse controls (still three cards of chrome on one page); a dropdown section switcher (hides the counts again).
**Approved by:** richmosko (2026-11-03)

### 2026-11-04 — The Posted list is transaction-grained; the GL Journal entries card is the entry-grained view
**Decision:** on Transactions, Posted mirrors Pending: one row per posted transaction (the imported transaction or draft that was approved), each carrying its journal entry's Journal ID. An entry built from several transactions (a grouped entry, a matched transfer) appears as several rows sharing one ID; a split stays one row with a multi-leg entry. The GL Journal entries card remains one row per entry. A manually created entry is a Posted row like any other (source line "Manual entry"); with one account selected, the filter shows only the rows whose own leg debits or credits that account (a transfer's counterpart row is hidden; a manual entry with no custodial leg appears only under All Transactions). A row's Date is the transaction's own date, never the time the entry was logged; the logged-at timestamp lives in the popover. A manual entry whose leg matches an imported transaction (same account and amount, date within the entity's Settings "Duplicate detection window") gets a caution warning in the New entry modal with "Match to that transaction instead" or "Post anyway", and a posted-anyway row carries a dismissable "possible duplicate" badge; an import that arrives after a matching manual entry was posted gets the mirror warning on its Pending row with "Match to that entry". Clicking a Journal ID on Posted opens a popover with the entry's header, legs and correction trail (with an "Open in General Ledger" link) rather than navigating; the register's Journal ID still links to the GL. The account filter sits at the right end of the tab row; the "3 accounts" summary tag is dropped as redundant with the filter's own account list.
**Why:** the Principal asked to confirm "that Posted Card shows the posted Transactions (mirroring the Pending) and not just the list of Journal Entries"; the mock and spec had drifted to one row per entry ("entry-scoped"), which hides which bank transactions produced an entry.
**Alternatives considered:** keeping Posted entry-grained with the transactions nested under each row (two grains on one list; Pending and Posted stop mirroring each other).
**Approved by:** richmosko (2026-11-04)

### 2026-11-04 — Allocation opens on a current-allocation treemap; target editing moves behind a gear
**Decision:** the Allocation page leads with the current allocation as a nested treemap, one tile per asset class in its fixed categorical slot with sub-categories nested inside it. The Actual vs. target card follows as its table view. Target editing leaves the page and opens from a gear at that card's top right, in a popover anchored to the gear.
**Why:** the Principal: "a tree map with each major asset category in a different cat-* color. This should be the top thing shown, displaying the *current* allocation", with target editing as "a popup menu that comes up by clicking a gear icon on the target/actual card."
**Alternatives considered:** a modal `Dialog` for the editor (covers the bars the targets are being set against); keeping the editor as a third card (a form most visits never use takes a full card).
**Approved by:** richmosko (2026-11-04)

### 2026-11-05 — Allocation classes: four classes under Current / Non-Current, Digital Assets under Alternatives
**Decision:** the seeded allocation hierarchy is tier, class, sub-category. Current: Cash & Cash Equivalents. Non-Current: Fixed Income Securities, Marketable Securities, Alternative Investment Assets. Crypto sits as Digital Assets under Alternative Investment Assets. US and international equity fold into Marketable Securities as sub-categories. A tier is a label and takes no categorical slot. The target editor stays a popover with its unsaved-edit guards, and the gap between the mock's lots and its allocation percentages is accepted.
**Why:** the Principal set "the top level classes (initial mapping)" on 2026-11-05, placing crypto as "Digital Assets" under Alternative Investment Assets, and ruled to "accept the gap in the mock" and that "the unsaved form is fine." Crypto is part of the custodial total and needed a class. Marketable Securities stay Non-Current because a personal or trust entity holds them over 12 months for long-term capital-gains treatment.
**Alternatives considered:** keeping the four US Equity / Intl Equity / Fixed Income / Cash classes with crypto as a fifth (no liquidity grouping); a modal `Dialog` for the editor (covers the bars).
**Approved by:** richmosko (2026-11-05)

### 2026-11-06 — Custodial Accounts groups by Institution or Account type; a credit card shows what is owed as a negative
**Decision:** Custodial Accounts has a group-by toggle under the totals card, Institution (default) or Account type, persisted per user. Group headers carry the account count and summed market value, book value and cash. A credit card is a liability: market and book value show what is owed as a negative, cash and Unrealized show a dash, the negative nets into its group, and the totals card sums asset accounts only with what is owed stated beneath. On every account card, reconciliation moves from a row at the bottom to a header badge after link health, and the card rests collapsed to its header and figures, with a chevron opening its details: reconciliation, then on an account that holds securities the lots sub-card with a pull-down per security. The GL's Savings and Prepaid Tax custodial badges with no Custodial Accounts card are accepted as a mock gap.
**Why:** the Principal: "have a selection toggle at the top to choose to group by Institution, or Account Type (ie: credit cards grouped together)." Institution is the default because a provider link belongs to an institution, so a broken link reads as one group. The totals stay asset-only so they remain the figure Allocation reads. On the card, the Principal: the reconciliation line "takes up a lot of visual attention", asking for "a header badge... and a way to accordian expand the card", and "The lots should show below (with individual accordions) when the chevron for the account expands for more information."
**Alternatives considered:** a fixed grouping by institution (loses the credit-cards cut); netting cards into the totals card (the total stops matching Allocation).
**Approved by:** richmosko (2026-11-06)

### 2026-11-06 — The Allocation drill opens an in-place holdings popover
**Decision:** a treemap tile, class name or sub-category name on Allocation opens a read-only popover on the page: the holdings behind that figure, grouped by custodial account, with the Custodial card's lots pull-downs and an aggregate total. Custodial Accounts is reached from one link in its footer, which arrives with the listed accounts' cards open. This replaces navigation to Custodial Accounts as the drill.
**Why:** the Principal: "The drill into lots from Allocation doesn't really work because those categorical sums can (and do) span multiple accounts. We need a way to view the aggregate in place."
**Alternatives considered:** navigating to Custodial Accounts filtered to the class (cards are per account, so the aggregate is never on screen).
**Approved by:** richmosko (2026-11-06)

### 2026-11-06 — Entities nest to any depth; the consolidated roll-up is a planned quick follow-up
**Decision:** a parent entity (Household, Holding) may include base entities and other parent entities to any depth, provided the structure stays acyclic; a roll-up counts a base entity once however many paths reach it. The product sets no depth cap; the architect may impose a technical sanity limit surfaced as a validation error. A parent that holds its own accounts gets the ordinary per-entity dashboard from the first initiative. The consolidated view that sums the entities beneath a parent stays a Non-Goal for the first initiative but is a planned quick follow-up milestone immediately after it, with the schema (parent link plus membership) shipping first; the DESIGN parent-entity holdings popover belongs to that follow-up.
**Why:** the Principal: "I would like nesting to support more than one level... This doesn't seem like a big technical complexity." On the roll-up: accept the PM's rewrite "with a note of a planned very quick follow up to add the roll up." The one-level cap was a simplification, not a product need.
**Alternatives considered:** a fixed cap (three levels: Holding over Households over base entities), which a real structure could hit; pulling the roll-up into the first initiative (adds scope to POLY-V1).
**Approved by:** richmosko (2026-11-06)

### 2026-11-06 — Account deletion resolves each solely-owned entity in-flow; departing owners notify, never block
**Decision:** on a request to delete their account, the user is shown every entity where they are the sole owner and chooses per entity: transfer ownership to a named existing member, delete the entity's books through the purge path (mandatory export and retention warning apply), or abort the whole deletion. The account is deleted only once every such entity is resolved. Transfer is never the default and never automatic. Entities with another owner are untouched; when an owner leaves an entity that keeps at least one other owner, every remaining member is notified and nothing waits on them. This replaces the rule that refused deletion while it would orphan an entity.
**Why:** the Principal's scenario: a partner who leaves "wants to delete her account, wouldn't it be proper to delete her account? Transferring it to me seems like the wrong approach." The blocking rule protected against orphaned ledgers but gave the leaving user no path except transfer. Notification without a hold keeps the departing user's deletion from depending on anyone else.
**Alternatives considered:** keeping the blocking rule (transfer or delete beforehand, outside the flow); purging solely-owned entities by default (highest data-loss risk); holding deletion for a fixed export window (adds a timer and a stuck state).
**Approved by:** richmosko (2026-11-06)

### 2026-11-06 — Hosting order: Hetzner VPS, then a local-network box (outbound-only), then Vercel + Neon
**Decision:** the hosting targets are, in order: primary a Hetzner VPS via Docker Compose; secondary a user-owned and managed Linux box on a local network, the maximum-security option, same Docker Compose shape as the Hetzner path, outbound-only networking (it may reach the internet for updates, aggregator pulls and outbound email, accepts no inbound connection from it, the UI and OAuth callbacks are reached only from browsers on the LAN, backups leave the box encrypted; seceng specifies the posture in SECURITY); tertiary Vercel + Neon kept working and CI-verified as the serverless, free-tier last resort. The local box is a deployment target, not a separate architecture. The import-provider order (fake, SimpleFIN, Plaid, direct broker APIs) is the implementation order, not the priority of use.
**Why:** the Principal asked for "a tertiary fallback of a user owned/managed linux box running on a local network. This would be the MAX SECURITY option that is not exposed to the internet at all", then chose to rank it above Vercel + Neon once it was pointed out that only the two Compose paths share a deployment shape. Outbound-only keeps aggregator pulls and sign-in working; a fully air-gapped tier would lose Plaid, SimpleFIN, OAuth sign-in and email.
**Alternatives considered:** keeping Vercel + Neon secondary; dropping it (loses the zero-ops fallback); a fully air-gapped box.
**Approved by:** richmosko (2026-11-06)

### 2026-11-06 — First Implement slice: invite sign-in, per-entity dashboard, import via the fake source; CPA confirmation stays open
**Decision:** the first Implement→Validate loops of POLY-V1 are story 1 (invite sign-in), story 2 (per-entity dashboard) and transaction import via the deterministic fake source; the architect breaks that slice into milestones and issues. The tax-classification attribute (individual; trust grantor or non-grantor; business pass-through or C-corp) ships as a per-entity settable field; the CPA confirmation of the Principal's actual entities stays an open §10 item that nothing blocks on.
**Why:** the slice proves the ledger, row-level security and the shell end to end with no external provider. The classification is a tax fact about real entities, not a product decision; the routing logic is the same code either way, so only the data entered depends on the answer.
**Alternatives considered:** ledger and import first with UI later (slower to anything visible); deferring the sequence to the architect; blocking the tax story on the CPA (the calculation does not change).
**Approved by:** richmosko (2026-11-06)

### 2026-11-06 — Parent entities may hold accounts; nesting consent is notify-and-pull-out; the roll-up shows category totals
**Decision:** a parent entity (Household, Holding) may own accounts directly, so a joint checking account lives in the Household; the refusal rule in ARCH is dropped and the future roll-up adds a parent's own accounts to its sum. Placing a parent under another parent needs no approval from the owners beneath: agreeing to a parent accepts its future placement, every owner beneath is notified, and either the entity's own owner or the parent's owner may remove the link, with a child's owner able to see the names of the parents that include their entity. In the consolidated roll-up a parent member without membership on a child sees class totals plus income and expense by top-level category; seceng reviews that exposure given nesting depth.
**Why:** the 2026-11-02 roll-up ruling and today's PRD FAQ disagreed on whether a Household could hold a joint account; the Principal chose the joint-account case. Consent-by-notification fits the notify-never-block ruling on departing owners, and the exposure is reversible by pull-out. The category grain keeps the roll-up useful.
**Alternatives considered:** accounts base-only (a joint account in one spouse's Person); approval from every owner beneath (a waiting state and a screen); blocking nesting unless one user owns everything; class totals only or net worth only for the roll-up.
**Approved by:** richmosko (2026-11-06)

### 2026-11-06 — The ledger is organised by nature with a custodian sub-account under each; custodial accounts are their own record
**Decision:** the chart of accounts under Assets is the four nature classes already used as Allocation's top level (Cash and cash equivalents, Fixed income securities, Marketable securities, Alternative investment assets), each with a sub-account per custodian; the GL's `Assets › Investments` grouping goes. A custodial account (institution, account type, number mask, provider link) is its own table; a custodial ledger account references the one custodial it belongs to, and a custodial owns one ledger account per nature class it holds, so the mapping is one-to-many with no junction table. Lots reference the custodial and the security; the security's nature class derives the ledger account its basis posts to. A custodial's book value is the sum of its ledger accounts, cash is its cash account, market value is cash plus lots at the latest price; reconciliation runs per ledger account against the provider's reported balances and positions. Allocation's top level reads the nature accounts and ties by construction; its sub-categories stay a per-security mapping outside the ledger, with unmapped holdings shown as a visible gap. Lot matches store proceeds and per-lot basis as values, and realised-gain income accounts split by holding period and jurisdiction, so the 8949 and a trade blotter read stored facts.
**Why:** the Principal asked how a normal chart of accounts (Cash, Marketable Securities, Fixed Income under one custodial) would be organised and resolved, and chose the orthodox shape: "Definitely option C." It settles the GL-versus-Allocation taxonomy question left open on 2026-11-05: the ledger's nature classes are Allocation's top level.
**Alternatives considered:** one ledger account per custodial with Allocation classifying on its own (a conventional balance sheet only at report time; two descriptions of what is owned); mirroring every Allocation sub-category in the ledger (rebalances post as entries, reclassification becomes correction entries).
**Approved by:** richmosko (2026-11-06)

### 2026-11-06 — Data sources: files, then a direct free API, then Plaid, then SimpleFIN; no real books before GA, the Plaid Sandbox on staging
**Decision:** for any custodial the data-source priority is 1 file import, 2 a direct free API such as Schwab, 3 Plaid, 4 SimpleFIN, which is the fallback for institutions Plaid does not cover (such as Synchrony Bank) and is not used or paid for unless a custodial needs it. The implementation order follows: fake, files, direct API, Plaid, SimpleFIN; GA needs the files path working, with direct and Plaid for the custodials the Principal holds. Before v1.0 everything runs on staging: the Plaid Sandbox feeds the real adapter with realistic data, the deterministic fake source stays the repeatable fixture, and a backup restore drill becomes a GA gate in place of early real data.
**Why:** the Principal: "SimpleFin is actually the fallback service, since it is there to support institutions not supported under Plaid... if we can access data directly through a free API, that would be preferable to burning an Item on the Trial Tier of Plaid." On pre-GA data: "There are sandbox credentials for Plaid... This might be a better test pattern pre 1.0."
**Alternatives considered:** SimpleFIN first (the PRD's earlier implementation order); 0.x releases carrying one real entity before GA; a late single 0.x shakedown on real data.
**Approved by:** richmosko (2026-11-06)

### 2026-11-06 — Transfers choose their booking per entry; daily grouping; prior-year tax typed with a ledger check; purge has no delay
**Decision:** a cross-entity transfer carries one choice on the draft, contribution/distribution preselected or due-to/due-from, and the two choices are described in plain language at the point of choice so the user understands what each does to both balance sheets. Imported transactions group into one entry only within a single bank date. Prior-year filed tax is typed per entity, per jurisdiction, per year, with the ledger's settled-filing figure shown beside it as a check once it exists. An entity purge runs without a waiting period: the existing guards stand (fresh re-login, typed entity name, fresh export, operator backups) and every member is emailed immediately.
**Why:** the Principal on transfers: "I like option (1)... It feels functionally complete. But we need to make sure that the choices are well described so that the User understands what they are selecting." Weekly grouping would post on the last date with cash balances wrong in between. A typed prior-year figure comes from the return and works in the first year. On the purge delay, seceng's hijacked-session rationale and the architect's objections (a background job the design forbids, stale freshness guards, a stalled account deletion) were both presented; the Principal chose no delay.
**Alternatives considered:** always contribution/distribution or always due-to/due-from; weekly summaries; deriving prior-year tax from the ledger only; a 24-hour purge delay on every purge or on standalone purges only.
**Approved by:** richmosko (2026-11-06)

### 2026-11-06 — Gains split by holding period only; tax is accrued per jurisdiction at close; parents carry a settable tax classification
**Decision:** realised-gain income accounts split by holding period only (short-term, long-term). Jurisdiction lives on the tax side: the period close posts income tax expense against income tax payable, one pair per jurisdiction, and estimated payments in the per-jurisdiction prepaid-tax accounts settle the payable at filing. A pass-through or grantor entity accrues nothing at close; its income allocates to its owners. Parent entities carry the same settable tax classification as any entity, with two values that matter: joint filers, where the parent accrues its own payable at close, and pass-through to members, where its tagged income is allocated to member Persons by ownership share, who accrue; a new Household defaults to pass-through. A combined filing group across a Household plus its Persons, one joint return, is not in v1 and joins the CPA open item.
**Why:** the Principal asked how a book-closing cycle normally handles tax: "The tax amount should be an Accounts Payable Journal Entry at book closing, no?" The close accrual is where jurisdiction enters, so the gain itself needs no per-jurisdiction account, which also resolves the architect's objection that one gain is taxed by two jurisdictions. A Household with a joint account is either the joint-filing taxpayer unit or a pass-through to its members, so the existing settable field covers it.
**Alternatives considered:** per-jurisdiction gain accounts (no rule for a gain taxed twice); no classification for parents with income shown to allocate by hand; a fixed-share pass-through with no joint-filer option.
**Approved by:** richmosko (2026-11-06)

### 2026-11-06 — The tax accrual is trued up at each reporting period close, monthly by default
**Decision:** a taxpayer entity's income tax payable is brought to the current estimate at each reporting period close, with one user-confirmed true-up entry per jurisdiction (the change in estimate since the last close against income tax expense). The cadence is a per-entity setting, monthly by default or quarterly. Between closes the balance sheet report adds a computed line for the estimated tax since the last close, so net assets are right on any day without posting on read. Year end is the last period close; filing trues it up to the return and settles from prepaid. Nothing is posted per journal entry, and the accrual is not deferred to year end.
**Why:** the Principal: "The taxes due are real liabilities... and would paint a skewed picture that would only show a lump sum liability once a year." Per-entry accrual was rejected because tax is nonlinear in income, so each new entry would require correction entries against earlier ones on an immutable ledger. Period-close accrual is the standard interim-statement treatment, and the estimate engine already supplies the figure.
**Alternatives considered:** year-end close only (understates liabilities for eleven months); quarterly only (a fixed cadence with up to three months uncovered by postings); real-time per entry.
**Approved by:** richmosko (2026-11-06)

### 2026-11-07 — Real estate sits beside the nature classes, outside Allocation; custodian sub-accounts are named institution plus type
**Decision:** real estate (and any asset with no custodian and no lots) is an asset account beside the four nature classes, with no nature class, like Prepaid tax. It counts in net worth and the balance sheet, never in Allocation's classes or targets. A custodian sub-account is named by institution plus account type, with the number mask added when one institution holds two of a type; the custodial account record keeps its own name.
**Why:** the Principal chose "beside the classes, outside Allocation": a home has no custodian, and placing it under Alternative investment assets would require lots and would swamp the allocation percentages. The naming is the designer's recommendation, accepted by the lead as drawn.
**Alternatives considered:** real estate under Alternative investment assets with a lot per property; a fifth nature class for real assets.
**Approved by:** richmosko (2026-11-07)

### 2026-11-07 — Every entity carries a cap table; equity is separate from access; the economic view ships with the roll-up
**Decision:** every entity carries a cap table: a total unit count and effective-dated, append-only holder rows (holder entity, units, effective-from). Holders are Persons, Trusts or Businesses, never users; units sum to at most the total and the remainder is outside owners. Equity is independent of the access roles: owner controls the entity, manager controls the books, viewer reads, and any role or none may hold units; a 0-unit owner is a bookkeeper. The share editor lists owner-access members first with an "add holder" for anyone else, and a holder with no access is offered viewer. Pass-through allocation applies the split in force on each income entry's posting date; a joint-filers parent ignores its cap table for tax. A holder that is itself an entity composes one level deep in v1, cycles refused. Adding or changing a holder notifies that holder. The economic view, every figure weighted by the viewer's units, sits beside the gross roll-up, reveals nothing the gross view does not, and ships with POLY-1.1. This replaces the tax-allocation-share table.
**Why:** the Principal: "shouldn't we be keeping track of (for any entity): total share count, number of shares held by each person...", with the cases of 50/50 partners, 25/50 leaving 25% to outside owners, and an owner with 0/N shares who only keeps the books; and the Household view where some items are shared and others exclusive to one partner, such as an inherited trust. Separating equity from access keeps a co-owner from needing purge and export rights to carry units, and the economic view answers "my net worth" in a marriage with separate property without structural tricks.
**Alternatives considered:** holders limited to owner-access members; holders limited to Persons included beneath the entity (no candidates for a Business); a single share percentage without dates.
**Approved by:** richmosko (2026-11-07)

### 2026-11-07 — The economic view weights only the selected parent's roll-up set
**Decision:** in POLY-1.1 the economic view and economic net worth weight exactly the entities the gross roll-up of the selected parent already shows, each counted once, and add none. An entity the viewer holds units in but which sits outside that parent contributes nothing there. A cross-parent "my net worth" across every entity a Person holds units in is a later option that needs seceng review. This corrects the cap-table entry of the same day, whose "sum over every entity the Person holds units in" conflicted with its "reveals nothing the gross view does not".
**Why:** the architect found the two sentences in conflict when a Person holds units in an entity outside the viewed parent, possibly with no membership on it. Weighting the parent's own set keeps the privacy grain ruled on 2026-11-06 intact; a user who wants everything includes those entities in a parent of their own.
**Alternatives considered:** summing every held entity regardless of parent (reveals totals of entities the viewer has no membership on).
**Approved by:** richmosko (2026-11-07)

### 2026-11-07 — A second sign-in step is required for owners and managers
**Decision:** owners and managers must enrol a second factor (an authenticator app or a passkey); viewers may. Signing in with Google or Apple does not exempt anyone. The second factor is asked on a new device and at the step-up before export, purge, granting access and linking a bank; a known device asks nothing until the session expires. Lockout recovery is the operator's audited reset command.
**Why:** those roles can export, purge, link banks and grant access, so a stolen password alone must not reach them. The people who can do damage carry the one-minute cost; people who only look do not.
**Alternatives considered:** required for everyone, viewers included; optional for all (the PRD's "MFA available").
**Approved by:** richmosko (2026-11-07)

### 2026-11-07 — Parent members may query a non-member entity's totals over any date range, under explicit consent
**Decision:** no period guard on the roll-up, economic or allocated-income figures. The step that places an entity under a parent, and the upward-consent notice, state plainly that parent members see class and category totals for any period, which for a small entity effectively reveals individual amounts and dates, and never a payee, memo, account or counterparty. That wording is a security requirement; the residual is an accepted risk.
**Why:** the Principal: inclusion in a parent is an explicit grant by the entity's owner, so the exposure is consented, provided the consent is honest about what it grants.
**Alternatives considered:** whole calendar months for history with today live (seceng's recommendation); whole quarters.
**Approved by:** richmosko (2026-11-07)

### 2026-11-07 — Every accepted security risk is approved; R-1 re-confirmed on its corrected text
**Decision:** SECURITY §11 rows R-2 to R-5, R-8 to R-13 and R-15 are approved. R-1 is re-confirmed as corrected: the operator's superuser can disable the append-only triggers and edit history undetectably; nothing inside the database binds the owner of the machine, and detection (the hash chain) is the only countermeasure.
**Why:** each row is inherent to a self-hosted single-operator system or costs more to remove than it is worth, and each has a compensating control.
**Alternatives considered:** ruling row by row.
**Approved by:** richmosko (2026-11-07)

### 2026-11-07 — The ledger hash chain ships with the ledger in POLY-M2
**Decision:** each entity's posted entries are chained by SHA-256 in journal-number order, written at commit into an append-only chain table with the head on the journal-counter row; a weekly verifier alerts a break as SEV1; every export carries the head and a purge records the final head.
**Why:** the gapless journal counter already serialises postings per entity, so most of the cost is paid, and with no real books before GA a chain built now covers every real entry. A chain added after launch leaves the first real year unverifiable. Seceng reversed its own earlier "after GA" recommendation.
**Alternatives considered:** after GA.
**Approved by:** richmosko (2026-11-07)

### 2026-11-07 — Owners beneath are notified when anyone is invited to a parent above them
**Decision:** when an invitation to a parent goes live, every owner of every entity beneath it, at any depth, is notified. The notice names the parent and the new member, carries the consent sentence above and the pull-out link; any role triggers it, a later role raise does not, and nothing waits on the recipients.
**Why:** the notify-never-block rule set for placement, applied to the other way a parent's audience grows.
**Alternatives considered:** no notice; owners beneath approve each new member first; per-entity opt-in with default exclude.
**Approved by:** richmosko (2026-11-07)

### 2026-11-07 — On a multi-owner entity every other owner approves membership, owner and cap-table changes
**Decision:** with more than one owner, these take effect only once every other owner has approved: inviting a member or raising a role; removing or demoting a co-owner; any cap-table edit. The change is held pending and the invite email goes out only after approval. Removing a viewer or manager, and lowering one's own role, stay single-owner actions. A request unanswered for 14 days expires as declined, with a reminder at day 7; a departing owner's approvals stop counting; the sole owner adds the first co-owner alone. Sole-owner entities are unaffected.
**Why:** the Principal: if there is more than one owner "and just one owner added a new member, then the other owners (in my mind this is like trustees) didn't vote on if this was acceptable." Since owner is an access role and not a stake, a 0-unit owner could otherwise admit anyone or rewrite ownership alone.
**Alternatives considered:** any owner acts alone with others notified (the prior rule); any one other owner approves; a per-entity setting defaulting to all-owners.
**Approved by:** richmosko (2026-11-07)

### 2026-11-07 — The founding owner breaks a co-owner removal deadlock
**Decision:** each entity records a founding owner, its creator, who must hold owner. The target of a removal or demotion still votes; after a decline or expiry the founder may force it, with step-up, an audit event and a notice to every owner including the target. The founder has no other extra power; leaves the role only by stepping down or transferring it; must name a successor among the owners before deleting their account; and the operator's audited command is the backstop for a founder who vanishes. The hostile-founder case is an accepted risk.
**Why:** without a tie-breaker a two-owner dispute blocks forever and only the box operator, who is outside the entity, could resolve it; without the target's vote either owner of a two-owner entity could remove the other alone. The Principal proposed the creator who issued the invites as the final say.
**Alternatives considered:** deadlock stands with the operator command as the only escape (seceng's recommendation); the target has no vote.
**Approved by:** richmosko (2026-11-07)

### 2026-11-07 — No switch reopens public sign-up
**Decision:** after the bootstrap user, invitation is the only way in and no configuration flag enables self-signup. An operator command on the box issues an audited, single-use invitation that shares no entity, for adding a person before any entity is shared with them.
**Why:** a reopen switch has one use, letting strangers in, and hosting for others is a standing non-goal; a switch that exists can be flipped by mistake or by an attacker in the configuration. Seceng reversed its own earlier off-by-default switch.
**Alternatives considered:** keep the switch, off by default.
**Approved by:** richmosko (2026-11-07)

### 2026-11-07 — Home-box TLS: a real domain by default, a `.local` private CA as a supported fallback
**Decision:** default: a subdomain resolved only on the LAN with a DNS-01 wildcard certificate and a zone-limited registrar token on the box, which keeps Google and Apple sign-in. Supported fallback: a `.local` name with an operator-run, name-constrained private CA; in that mode the OAuth providers are disabled server-side and sign-in is email, password and the second factor. Plain-http sign-in is refused in both modes. Moving from `.local` to a real domain ends every session and passkey, so authenticator or backup codes are required first.
**Why:** the Principal: a registered domain enables OAuth; where the box runs on a `.local` name it is acceptable for OAuth to be disabled. The registrar token on the box and the private root on each device are accepted risks (R-18, R-20), the latter gated on measuring browser name-constraint enforcement at the first home-box deploy.
**Alternatives considered:** real domain only; private CA only.
**Approved by:** richmosko (2026-11-07)

### 2026-11-07 — The home box's disk unlocks automatically through the TPM; backups go to append-only off-box storage
**Decision:** LUKS2 with a TPM2 key slot sealed to Secure Boot and an offline recovery passphrase; firmware password, no USB or network boot, no unauthenticated console or emergency shell. Whole-box theft yielding a box that boots and unlocks itself is an accepted risk (R-21). Nightly encrypted backups go to an internet storage box on a credential that can add but never delete; a rotated drive is optional and never kept beside the box.
**Why:** a passphrase-at-boot box stays down after every power cut, a pulled disk stays unreadable, and whole-box theft from a home is rare. Append-only storage means a compromised box cannot destroy its own history.
**Alternatives considered:** passphrase at every boot; a rotated removable drive only; both destinations.
**Approved by:** richmosko (2026-11-07)

### 2026-11-07 — A purged holder shows as "Former holder" with an optional owner-typed label
**Decision:** every entity purge tombstones the entity row (id and purge date, no name), so other entities' append-only cap-table rows that name it still resolve. On those cap tables the holder reads "Former holder (purged <date>)"; its units count as outside owners from the purge date by a read rule, with no new rows and no exception to the append-only trigger; the affected owners are notified. The other entity's owners may type an optional label for the former holder, stored as their own append-only data, read through their entity's RLS, purged only with their entity, and gated as a cap-table edit on a multi-owner entity.
**Why:** the purge promise (PRD §5) holds because the system copies nothing of the purged entity; the other entity's owners keep their ownership history using knowledge they already had. Shape: ARCH v1.4 §3.4b (OQ-33).
**Alternatives considered:** "Former holder" with no label (loses the name from the other entity's records); keeping the purged entity's name as it stood (its name survives in records its owner can no longer see or remove).
**Approved by:** richmosko (2026-11-07)

### 2026-11-08 — Login and Sign up offer Google, Apple and GitHub sign-in in v1
**Decision:** the Login and Sign up screens show "Continue with Google", "Continue with Apple" and "Continue with GitHub", the three providers SECURITY §4.1 names. On a `.local` home box all three are hidden and sign-in is email, password and the second step.
**Why:** the designed screens showed Google only and the ux-designer asked which providers v1 offers; the Principal chose all three, matching the PRD §8 line "OAuth day one via Google, Apple, GitHub". Each provider is one OAuth client to register per box.
**Alternatives considered:** Google only until native iOS (the ux-designer's recommendation); Google and Apple.
**Approved by:** richmosko (2026-11-08)

### 2026-11-08 — The own Person is exempt from the second-step requirement until the first real action
**Decision:** every user owns their own Person from sign-up, so the 2026-11-07 rule "a second step is required for owners and managers" would otherwise bind everyone. The owner row on a user's own Person is exempt while that Person has no other member. Enrolment is forced before: creating a Trust, Business, Household or Holding; sharing the own Person; accepting a raise to manager or owner, or an owner or manager invitation; and any step-up action on the own Person (export, purge, granting access, linking a bank). Viewing shared entities never triggers it. A raise to manager or owner on a shared entity is held as a pending role, with the member keeping viewer access, until they enrol (ARCH §3.1c).
**Why:** the architect found the literal reading of SECURITY §4.1 made "optional for viewers" empty. The exemption keeps the intent, the people who can do damage carry the cost, with damage measured by what they actually do.
**Alternatives considered:** everyone enrols at sign-up (simplest rule; reverses "optional for viewers").
**Approved by:** richmosko (2026-11-08)

### 2026-11-08 — First second-step enrolment is anchored on the account email; an unenrolled account is deleted with password plus email confirmation
**Decision:** setting up a user's first second-step factor requires confirming a code or link sent to the account's email address, in addition to the password. This applies wherever the OQ-34 gate forces enrolment (creating an entity, sharing the own Person, a role raise, export, purge, grant, bank link). Deleting an account that has no second step requires the password plus the same email confirmation, with no factor set-up. Once a factor exists, later actions use it as before.
**Why:** the Principal: "can't the password thief do all of the same steps on their own device? especially since the system has nothing to compare it to?" A gate that asks for the password and then accepts whatever first factor is offered stops only someone at an unlocked laptop, not a stolen password. The account email is the one thing such a thief is unlikely to hold, and SECURITY already treats it as the recovery root (invitations, new-device alerts, operator reset). A departing user gains nothing from a factor they would use once.
**Alternatives considered:** email-anchored enrolment with deletion still going through enrolment; the gate as drawn (password then set-up), which a stolen password defeats for unenrolled users.
**Approved by:** richmosko (2026-11-08)

### 2026-11-08 — BetterAuth claims measured; R-12 re-approved as measured
**Decision:** SecEng measured better-auth 1.7.18 against a scratch PostgreSQL (SECURITY v1.2.3, POLY-62 comment). Session tokens are stored in the clear, so R-12 is confirmed and re-approved as measured: the browser cookie is the token signed with the auth secret, so a database read alone cannot forge a session, and a database read already exposes the books themselves. The library has no native email-confirmed first enrolment, its writes bypass the tenant transaction unless its pool is routed through `withTenant` (measured to work), and the first TOTP verification replaces the session before marking the factor verified, so the enrolment guard moves to the `twoFactorEnabled` flip (ARCH A-31/A-32). OAuth token encryption is off by default and must be turned on; the ID token is nulled by a hook. Backup codes are encrypted, not hashed, and that is accepted.
**Why:** the Principal asked to resolve the measurement rather than leave it to Implement. On R-12: "accept as measured" at no cost, against a patch maintained on every upgrade.
**Alternatives considered:** patch or fork BetterAuth to hash session tokens.
**Approved by:** richmosko (2026-11-08)

### 2026-11-08 — INFRA v1 vendor and location choices: Cloudflare DNS, Hetzner EU, Backblaze B2 Object Lock, Healthchecks.io
**Decision:** the domain's name servers move to Cloudflare's free DNS in DNS-only mode, so the home box holds one zone-scoped token for its wildcard certificate. The primary Hetzner VPS is in an EU location (devops picks the site). Backups go to a Backblaze B2 bucket with Object Lock in compliance mode (35-day lock), the box holding a put-only key and the operator a separate read key, over port 443; Hetzner Object Storage is an alternative once its lock is verified and the Storage Box is the fallback only. Both boxes send heartbeat pings to Healthchecks.io's free tier, which emails the operator when they stop and holds no data.
**Why:** the Principal chose each from devops's options in INFRA §10.1. Cloudflare has a maintained Caddy plugin and scoped tokens; the EU sites are cheaper with a larger traffic allowance and latency is invisible for this app; the Storage Box has no documented immutable mode and its SFTP port is blocked by the home box's outbound allowlist (SECURITY C-76); without an outside monitor a dead box and a dead email relay fail silently together.
**Alternatives considered:** the registrar's own DNS; a US Hetzner site; Hetzner Object Storage or Storage Box; UptimeRobot or no monitor.
**Approved by:** richmosko (2026-11-08)

### 2026-11-08 — Tertiary-target backups are weekly and manual; no passphrase fallback for the home box; no spare box
**Decision:** on the Vercel + Neon tertiary target the self-held backup is a weekly operator-run encrypted export, with Neon's point-in-time restore for the rest, and no database credential in GitHub; revisited with seceng only if real data ever lands there. If the home box's hardware cannot bind the TPM at setup, the runbook stops and different hardware is used; the automatic-unlock ruling of 2026-11-07 stands and no passphrase-at-boot path is designed. Home-box recovery is the rented-Hetzner break-glass restore (about four hours of work, one-day RTO), the same drill as the GA restore gate; no spare machine is kept.
**Why:** a nightly Actions export would make GitHub a holder of ledger-read access for a target that may never carry real data; a passphrase box stays down after every power cut; a day without a household ledger loses nothing, since syncs catch up, and the spare would cost money and upkeep.
**Alternatives considered:** nightly GitHub Actions export; passphrase at every boot; a spare mini PC.
**Approved by:** richmosko (2026-11-08)

### 2026-11-08 — The home box encrypts its root partition too, unlocked by the TPM
**Decision:** the home box's root partition is encrypted alongside the data volume and unlocked by the same TPM path, so the box still restarts unattended. DevOps proves the method on Ubuntu 24.04 server at the first home-box deploy (INFRA OQ-INFRA-10). The whole-box-theft risk (SECURITY R-21) is re-approved on its reworded text; tampering with the small unencrypted boot files remains the accepted residual.
**Why:** SecEng found that PCR 7 binds the TPM unlock to the Secure Boot policy, not to the files that boot, and INFRA v1.0 left the root partition in the clear, so an attacker with the box for an hour could add a login to the unencrypted system, reboot, and have the TPM unlock the data for them. Encrypting root costs about an hour once and nothing day to day; a PIN at boot would reinstate the cost the 2026-11-07 TPM ruling rejected.
**Alternatives considered:** keep the layout and accept that opening the case yields everything; a PIN at every boot.
**Approved by:** richmosko (2026-11-08)

### 2026-11-08 — Sign in with Apple is deferred to the native iOS milestone; web v1 ships Google and GitHub
**Decision:** amends the 2026-11-08 "Login and Sign up offer Google, Apple and GitHub" entry. Web v1 offers Google and GitHub. Sign in with Apple ships with the native iOS milestone, where the App Store rule requires it, and its known requirements ride that issue: the paid Apple Developer Program, a Services ID and signing key with a secret regenerated at most every six months, a real public domain for return addresses (never `.local`), relay-email registration for Hide My Email addresses, the Hide My Email mismatch with the invite-match rule (SECURITY C-05), name and email delivered only on first sign-in, and token revocation on account deletion.
**Why:** the Principal asked what Apple requires and whether the $99 program is needed to develop iOS at all (it is, for anything beyond a seven-day personal build). Paying earlier buys a third web button and the Hide My Email complication now; deferring costs nothing that iOS will not pay anyway.
**Alternatives considered:** Google and GitHub in M1 with Apple before GA; all three in M1.
**Approved by:** richmosko (2026-11-08)

### 2026-11-08 — The economic view is unaffected by a parent's joint-filers classification
**Decision:** the economic view (POLY-1.1) is a net-worth lens and shows cap-table-weighted figures on every parent, including one classified as joint filers. Only tax allocation ignores the cap table on a joint-filers parent (2026-11-06 ruling).
**Why:** the PM could not settle whether the tax ruling also switched off the view. The two rulings answer different questions, and hiding the view would remove the separate-property case the cap table was introduced for.
**Alternatives considered:** hide the economic view on joint-filers parents.
**Approved by:** richmosko (2026-11-08)

### 2026-11-08 — Bad-migration recovery runs off the box; RTO 60 minutes
**Decision:** the pre-migration backup is encrypted to a key that never reaches the box, so the restore runs from the operator's laptop; INFRA's recovery time for a bad migration is 60 minutes, not 30. No plaintext dump is kept on the box.
**Why:** devops found the 30-minute figure assumed an on-box decrypt. Keeping 30 minutes would mean a readable copy of the ledger on the box's disk, which defeats the backup-key design. A bad migration is rare and follows a watched deploy.
**Alternatives considered:** a plaintext pre-migration dump on the encrypted spool (needs a SecEng ruling).
**Approved by:** richmosko (2026-11-08)

### 2026-11-09 — The general ledger is built in our own schema, not adopted
**Decision:** the general ledger is a home-grown schema in our Postgres under our RLS (ARCH §3.1, §3.2, §6.1), taking the borrow list from pgledger (append-only entries; a per-line running balance deferred until measured) and mosko-fintech (immutability-trigger fence, append-only lot-match junction with `match_seq`, price observations with source priority, structural de-dup, RLS inversion self-test, account-number masking, NOLOGIN-owner migration ownership). It leaves behind mosko-fintech's direct-owner `users_id` tenancy, post-hoc journal grouping and Supabase `auth.uid()` / JWT policy clauses. Each item is traced to the issue that builds it in ARCH §6.1.
**Why:** a GL core is about six tables, two triggers and a posting service. The hard parts are membership tenancy under RLS, multi-leg and multi-currency-ready lines, the securities sub-ledger and declarative reports, and no candidate provides any of them. We own correctness, and DB-enforced invariants, property tests and the RLS battery carry that cost.
**Alternatives considered:** adopting pgledger, or forking it (no tenant column or RLS, two-legged transfers, one currency per account, no versioned migrations: a fork that adds all of these is building with extra steps); TS ledger libraries such as Medici (MongoDB; none found that manages Postgres tables under host-app RLS); mosko-fintech's journal model as-is (not a stored double-entry GL); the external services kickoff §2.5 already ruled out (Formance, TigerBeetle, Blnk).
**Approved by:** richmosko (2026-11-09)

### 2026-11-09 — Drizzle Kit is the migration tool, provisional on the POLY-76 spike
**Decision (provisional):** migrations use Drizzle Kit (`generate` to committed SQL, plus hand-written SQL migrations for triggers, functions and roles, applied by the one-off migrate step as `poly_migrator`). The fallback is dbmate + Kysely codegen, confined to `packages/db`. The decision is confirmed or flipped by the POLY-M1 spike POLY-76, whose acceptance items (a) to (f) are the flip conditions: a failure of (a) policy round-trip, (c) trigger + definer through the real runner, or (e) FORCE RLS, role-targeted policy and non-owner definer flips it outright; a failure of (b) / (b′) BetterAuth tables and grants, (d) Neon from a Vercel build step, or an (f) OQ-16 result Drizzle cannot accommodate returns it to the architect and the Principal. POLY-76 blocks POLY-83, so no schema migration is written before the result. POLY-C closes on this provisional decision.
**Why:** one TS schema serves the query layer and the migration chain, so types never drift, and BetterAuth's tables sit in the same chain. Its policy-diffing maturity is unmeasured, which is what the spike measures; the fallback's blast radius is one package because every other package consumes `withTenant()` and typed tables.
**Alternatives considered:** dbmate + Kysely codegen (the fallback: plain SQL, boring, no schema-as-code); Atlas (some Postgres objects in the paid tier, unmeasured; a second schema language); graphile-migrate (SQL-only, smaller community); Supabase CLI, the mosko-fintech incumbent (assumes a Supabase stack).
**Approved by:** richmosko (2026-11-09)

### 2026-11-09 — Plan gate approved: ARCH v1.11, SECURITY v1.4, INFRA v1.2, DESIGN v0.17; Implement opens on POLY-M1
**Decision:** the Plan milestone `POLY-C` is closed and archived. ARCH v1.11, SECURITY v1.4, INFRA v1.2 and DESIGN v0.17 are approved at their versions and their headers flip from Draft to Approved. The design system is accepted as encoded on the strength of the throwaway prototype (POLY-123, approved as is). The general ledger is built in our schema (POLY-124) and Drizzle Kit is the provisional migration tool (POLY-125). The first Implement session is POLY-76 (the migration spike) with POLY-82, 83, 84 and 85 in `todo`; the roster is backend-lead and qa-engineer, with the architect on call for the spike's result. Everything deferred carries an owner and a trigger: the post-GA candidates (Sign in with Apple, the home-box first deploy, the Vercel target) are unscheduled issues, and every doc-table confirmation is closed or points at an issue.
**Why:** the milestone's definition of done is met on `main` (PRs #78–#92): the three architecture documents exist and were walked question by question with the Principal, the design system is encoded and running, both research questions are concluded, the product milestones exist with GA on POLY-1.0, and the first session is planned. Caveat stated at approval: the runbooks and the enrolment design are specified, not yet run; the first staging deploy and POLY-76 are where they get proven, and both are the first things M1 does.
**Alternatives considered:** approving with conditions; holding the gate until POLY-76 confirms the migration tool (rejected on 2026-11-09, POLY-125: Plan would wait on M1 scaffolding).
**Approved by:** richmosko (2026-11-09)

### 2026-11-09 — Every issue has a milestone: POLY-D for tooling, POLY-1.2 and POLY-1.3 for the post-GA candidates
**Decision:** amends the Plan-gate entry's "the post-GA candidates are unscheduled issues". Three milestones are added under `POLY-V1`. `POLY-D` Workflow Tooling (process, untagged) is the standing home for tooling work and holds the POLY-79 umbrella. `POLY-1.2` Operator & Deploy Targets (tags v1.2.0) holds the Admin view (POLY-81), the home-box first deploy (POLY-120) and the Vercel + Neon target (POLY-121). `POLY-1.3` Native App Prep (tags v1.3.0) holds Sign in with Apple (POLY-122). The four finished tooling issues (POLY-74, 78, 79a, 80) are filed under the closed `POLY-A` and archived. Placement is not scheduling: the order and timing of POLY-1.2 and POLY-1.3 after POLY-1.1 are still the Principal's to set, and each milestone's definition of done is written when it is scheduled.
**Why:** nine issues sat outside every milestone lane, so the board's roadmap view did not show them. Tooling gets its own process milestone so that an umbrella that keeps growing never holds up a product milestone's close.
**Alternatives considered:** one untagged holding milestone for all four post-GA candidates; folding them into POLY-1.1 (widens the roll-up follow-up past its scope); POLY-79 in POLY-M1; reopening POLY-A.
**Approved by:** richmosko (2026-11-09)

### 2026-11-09 — Layer boundaries are enforced by a per-package allow-list, in lint and in the package manager, from one layer-map file
**Decision:** amends ARCH §2.1 (v1.12). The enforced rule is the ARCH §2.2 per-package allow-list (the "Consumes" column), bounded by the layer order, with no cycles between packages; "strictly downward or its own layer's shared contracts" is retired, and type-only imports count as imports. The lint tool is eslint-plugin-boundaries, with dependency-cruiser as a fallback only if a rule proves inexpressible. The package manager enforces the same boundaries: each package's `exports` map exposes only its index and declared subpaths, and every cross-package import is a declared workspace dependency under strict pnpm. One tracked layer-map file, `layers.json` at the repo root (package, layer, public subpaths, allowed imports, and the restricted external modules such as the Postgres driver, the HPKE library and SvelteKit), is the authority: the lint config is built from it, and CI checks declared dependencies against it, that every `packages/*` and `apps/*` directory appears in it, that it is acyclic and never points up a layer, and that the §2.2 Consumes column agrees with it. The architect owns the file; sign-off on a change to it is review, not a machine check. Two design touches make the rule mechanical: credential opening is the `secrets/open` subpath that only `apps/worker` imports, with `import` handed the opener by the worker (seceng to concur), and the `SessionUserId` constructor is the `db/session` subpath that only `auth` imports. The §2.2 Consumes column is corrected to match (`db` added to four packages, `auth` → `tenancy`, `portfolio` → `ledger`, web and worker enumerated). It all lands in POLY-82 before that issue starts, together with the rule that `secrets.open()` is reachable only from the worker; POLY-96 gains "each package's tests run from inside that package on every CI run", and POLY-128 gains the `{@html}` ban (SECURITY C-41).
**Why:** the Principal asked how modularity and the layer boundaries would be enforced in code. The architect's review found that §2.1's rule contradicted §2.2 (`reports` imports `portfolio` and `tax`; `securities` imports `ledger`), that the lint as specified allowed any lower import regardless of the allow-list, and that deep imports, undeclared dependencies, tests that run alone and drift between ARCH and the lint config rested on convention. All of it is nearly free while every package is an empty stub and expensive to retrofit.
**Alternatives considered:** keeping "strictly downward by layer" as the rule; dependency-cruiser as the primary tool (a second tool and config, no editor feedback); lint alone without the package-manager guards; deleting the §2.2 Consumes column in favour of the file; splitting the enforcement work out of POLY-82 (a second full loop).
**Approved by:** richmosko (2026-11-09)

### 2026-11-09 — SECURITY v1.5.1 approved: SecEng concurs with the layer map, with conditions (A-39)
**Decision:** follows the layer-map entry above. SecEng concurs with ARCH v1.12's two design touches (the opener handed to `import` by the worker; the `SessionUserId` constructor on `db/session`), with conditions recorded as SECURITY A-39 and accepted in full, the two recommended items included. The opener is bound to one connection. A check keeps the `secrets` index from pulling in the open module. An inline or blanket `eslint-disable` of a boundary, cast or session-SET rule fails lint. A cast to `SessionUserId` is refused outside its constructor. The driver rule names every Postgres driver. Raw cipher calls from `node:crypto` and WebCrypto are refused outside `packages/secrets`. ARCH v1.12.1 folds them in. They land in POLY-82, POLY-128, POLY-64 and the new POLY-130 (secrets seam, POLY-M2), which fills a gap: no issue built `packages/secrets`.
**Why:** SecEng's review found that the `exports` map does not guard the two restricted subpaths, so lint is the only source-side check there and one disable comment would defeat it, and that a brand is a compile-time label a cast can skip. The boundary around bank tokens is the keyring mounted into the worker alone; the import rule is a second line.
**Alternatives considered:** the required conditions only, without the cipher and WebCrypto bans; leaving SECURITY v1.5.1 in Draft.
**Approved by:** richmosko (2026-11-09)

### 2026-11-09 — Drizzle Kit is confirmed as the migration tool (POLY-76 spike)
**Decision:** makes final the 2026-11-09 "Drizzle Kit is the migration tool, provisional on the POLY-76 spike" entry; ARCH v1.13 §6.2. The spike ran (a), (b), (b′), (c), (e) and (f) on Postgres 17 with drizzle-kit 0.31.11, drizzle-orm 0.45.4 and better-auth 1.7.18, and no flip condition failed (record and ruling: `process/cairn/reviews/POLY-76/`). (b′) passes with BetterAuth's `fields` map: its tables keep snake_case columns and `packages/db` derives the map from the Drizzle tables. (e) passes with FORCE RLS in a hand-written migration, guarded by the catalog battery. The runner is ours on top of Drizzle's: it takes an advisory lock and refuses when the tracking rows are not a hash-for-hash prefix of the journal, because Drizzle's `migrate()` has no lock and judges "pending" by timestamp alone, so an out-of-order merge would be skipped silently. Ownership is by `SET ROLE` on the dedicated migrate connection, the one place a session-level SET is allowed. ARCH names Postgres 17; the Drizzle 1.0 release candidate is not adopted. (f) measured that `user.create.after` runs outside the user insert's transaction and that a context-free transaction of ours makes sign-up plus provisioning atomic; whether to adopt that wrapper is a separate question to the Principal.
**Why:** every flip condition passed on evidence the lead reproduced, and the two qualified passes do not discriminate between tools: dbmate would meet the same BetterAuth column names and has no FORCE RLS model either.
**Alternatives considered:** dbmate plus Kysely codegen (the fallback); camelCase columns for BetterAuth's tables (forces quoted identifiers into every hand-written SQL object; the spike's own check hit that error).
**Approved by:** architect ruling (POLY-76c, 2026-11-09), under the Principal's provisional decision of 2026-11-09 (POLY-125)

### 2026-11-09 — Every user-creating sign-up route runs inside our own transaction
**Decision:** answers the one question the POLY-76 ruling left for the Principal (`process/cairn/reviews/POLY-76/ruling.md` §3, OQ-16). Every auth route that can insert a `user` row runs inside a context-free transaction of ours (`withContextFreeTx`, from the `db/auth` subpath), so the Person, the owner membership and the seeded accounts commit with the user row or not at all. The session-loader re-run stays, as a backstop only. Inside that transaction the hook sets `app.user_id` to the new user's id with `is_local = true` before it calls `provisionPerson`, because the real tables are under FORCE RLS and a context-free transaction has no user set. That step is unmeasured and POLY-87 proves it. Which routes create users (invitation sign-up, OAuth first sign-in, magic link) is a POLY-86 / POLY-87 fact. ARCH §3.1 and the affected issues follow in a doc update; until it lands, §3.1 still names the re-run as the guarantee.
**Why:** the spike measured that BetterAuth 1.7.18 runs `user.create.after` outside the user insert's transaction, so a failure between the two leaves a user row with no Person until the next session load repairs it. Wrapping sign-up in our transaction was measured atomic in all three cases.
**Alternatives considered:** keep the session-loader re-run as the only guarantee (nothing breaks today, but the repair is load-bearing and a user row can exist without its Person); wrap invitation sign-up only (OAuth first sign-in and magic link may also create users).
**Approved by:** richmosko (2026-11-09)

### 2026-11-09 — SECURITY v1.6 approved: SecEng concurs with the POLY-76 ruling and the sign-up decision, with conditions (A-40)
**Decision:** follows the sign-up transaction entry above. SecEng concurs with the `db/auth` connection path, the context-free sign-up transaction and the one migrate-module exemption from the session-level `SET` ban, with conditions recorded as SECURITY A-40 (threats T-90 and T-91, controls C-84 and C-85, C-13 widened) and accepted in full. The step that sets `app.user_id` for a new user accepts only a user row inserted in the same transaction, runs once, is local to the transaction, and refuses an id that has no user row or already has its own Person; the three transaction wrappers refuse to nest; the invitation is consumed in the same transaction; the sign-up hook throws when no wrapper is open and never opens a transaction of its own. The migrate exemption names one file and one never-pooled client; only `poly_owner` may write the tracking table, so a file ending on another role rolls the run back; `poly_migrator` is the only member of `poly_owner`, granted `WITH INHERIT FALSE, SET TRUE` and no ADMIN option, and owns no object. The FORCE RLS probe covers every relation outside the system schemas, with a named exemption list whose entries are asserted to exist, and fails materialized views and foreign tables unless exempted. ARCH v1.14.2 folds them in and INFRA v1.3 carries the provisioning side (with the Postgres 17.10 image and the major/minor pin split). They land in POLY-82, POLY-83, POLY-84, POLY-86, POLY-87 and POLY-95.
**Why:** the sign-up step is a second way to assert an identity with no session behind it, so it has to be unreachable for any id but the one just created; and Drizzle's runner commits with no hook and skips an out-of-order migration silently, so the chain's integrity has to rest on grants and checks of ours. Three of the mechanisms are the architect's, worked out from the code and Postgres semantics, and are unmeasured until POLY-83 and POLY-87.
**Alternatives considered:** checking the row's `xmin` (fails: BetterAuth inserts in a savepoint); a `current_user` check before commit as the only guard (Drizzle's `migrate()` gives no hook); leaving SECURITY v1.6 in Draft until POLY-83 measures the grants.
**Approved by:** richmosko (2026-11-09)

### 2026-11-10 — Staging is held to production's secret-handling bar; the release image refuses development mode
**Decision:** from the POLY-85 ruling (R2) and seceng concurrence (S-2, S-9b), SECURITY v1.8 §6.2. A secret-looking environment variable that does not end in `_FILE` is refused in staging as well as production; a registry row's plain stem (`AUTH_SECRET`, `BETTER_AUTH_SECRET`, …) is refused in every `APP_ENV`, development included; and an image carrying `POLY_IMAGE_REVISION` refuses `APP_ENV=development`, so CI runs of the built image use a staging-shaped env.
**Why:** what passes staging must pass production, so the two cannot differ on this check; BetterAuth reads its own plain variables and has a dev default, so a plain stem is a silent fallback, not a convenience; and one variable must not be able to switch off both the `https` origin rule and the secret-env refusal inside the shipped image.
**Alternatives considered:** production-only refusal as SECURITY v1.7.1 read (staging would then pass what production rejects); allowing development in the image for local runs (`pnpm dev` outside the image covers that case; `check-config` is offline, so a staging env in CI is just strings).
**Approved by:** team-lead (2026-11-10), surfaced to richmosko with the option to drop S-9(b); no objection raised.

### 2026-11-11 — The app image is patched at build time, so a commit can carry several attested images
**Decision:** from the POLY-96 ruling, Addendum 1, with seceng concurrence (A1–A5), SECURITY v1.9 C-80/C-83. The runtime stage runs `apt-get upgrade` from the base image's own signed sources and carries no package manager; the weekly build.yml run is a full rebuild; each run pushes under its own tag and no shared tag moves before that run's attestation passes; release and deploy take the digest from the newest successful build on `main` for the commit, never from a tag, and production's digest is frozen at the release tag. Every attestation check requires `--source-ref refs/heads/main`.
**Why:** Trivy's first run found 10 fixable HIGH findings in the pinned base image and no patched digest exists, so patching only by digest bump would fail every build. A patched image is worth more than one that rebuilds identically; the attestation and the SBOM record what shipped. The `--source-ref` flag closes a gap in C-83 as first written: a branch that edits build.yml could produce an image whose attestation still names build.yml.
**Alternatives considered:** patch by digest bump only (no patched digest to bump to); a scan-only weekly run (ruled first, withdrawn once rebuilds pick up patches); keeping one digest per commit by refusing to rebuild a commit (production would then wait on an unrelated commit for a security patch).
**Approved by:** team-lead (2026-11-11) on the architect's ruling with seceng concurring; surfaced to richmosko, no objection raised.

### 2026-11-11 — POLY-96 scope: timing ingest and the Caddy and tools images move out
**Decision:** criterion 11 is met by each CI job uploading its timings as an artifact; CI never writes the repository. Pulling those artifacts into `process/cairn/metrics/test-runs.jsonl` and the per-runner scorecard moves to POLY-79. build.yml builds the app image only; the Caddy and tools images join when POLY-95 and POLY-97 bring their Dockerfiles. CodeQL moves to POLY-102.
**Why:** writing the metrics branch from CI needs `contents: write` on a PR-triggered workflow, which SECURITY C-81 refuses; the ingest touches tracker tooling outside the issue's files. Neither extra image has a Dockerfile yet. CodeQL's cost per PR is unmeasured and it is outside the issue's criteria.
**Alternatives considered:** keeping POLY-96 open until the ingest lands (blocks the required `app` check on tooling work); placeholder Dockerfiles for Caddy and tools (attests images nothing runs).
**Approved by:** richmosko (2026-11-11) for criterion 11; team-lead (2026-11-11) for the images and CodeQL, surfaced to richmosko with no objection raised.

### 2026-11-11 — The design docs carry current state only; history lives in git, the PR, the issue and this ledger
**Decision:** `docs/{PRD,ARCH,SECURITY,INFRA,DESIGN}/index.html` describe the system as it is now. A header holds Owner, a one-phrase Status, Version and Last updated. A doc has no changelog section, no per-version status run, no "changes to re-fold" list, and no body text about who ruled something, when, or which version it came from. Cross-references name a control, section or open-question id without a version number; an issue id appears only where work is still to be done. The rule is in `process/WORKFLOW.md` (Decision logging → What goes where), the five doc owners' definitions and the doc skills.
**Why:** the header and changelog blocks alone had grown to about 35 KB of ARCH and 18 KB of SECURITY, and every loop added more; a reader had to get through the history to find the design. The principal's words: "This is EXACTLY what git revisions are for! Do not put them in the docs themselves."
**Alternatives considered:** remove only the headers and "Changes" blocks and leave attributions in the body (the same history, spread thinner); keep a collapsed changelog (still maintained by hand, still out of step with git).
**Approved by:** richmosko (2026-11-11)

### 2026-11-11 — Decisions that were recorded only in a design doc, moved here when the docs lost their attributions
**Decision:** each rule below stays in its doc as present-tense text; this entry keeps who decided it and when, as the doc recorded it before the cleanup (`git show 241c0f9:docs/ARCH/index.html`, `…:docs/DESIGN/index.html`).
- **Entity types (ARCH §3.1; Principal, 2026-11-02):** five system types in two kinds. Base (Person, Trust, Business) never have children; parent (Household, Holding) roll up whole entities.
- **Posting gates (ARCH §3.2a; Principal, 2026-10-02):** an item whose entry is not correct stays in the Pending queue; a draft leaves Pending only by passing every gate.
- **Second step for a later-created Person (ARCH §3.1c; lead ruling, 2026-11-08):** a newly created Person is a new owned entity like the rest and needs the second step first; only the sign-up Person is exempt.
- **Deleting a roll-up link (ARCH §3.1; Principal, 2026-11-06):** delete requires owner on the parent or on the child; insert requires owner on both.
- **Who accrues tax (ARCH §4.5; Principal, 2026-11-06):** a taxpayer entity accrues its own tax at each close (an individual, a non-grantor trust, a C-corp, or a parent classified joint filers); a grantor trust, a pass-through business or a pass-through parent accrues nothing and allocates to its holders by the cap table.
- **Held-raise notices (ARCH §3.1c; ux-designer, 2026-11-08):** on cancel, the member's "Role raise waiting" notice is replaced; on the one-owner to two-owner transition, both the raiser and the member are notified.
- **Journal entries default range (DESIGN §5; recorded in DESIGN as "by ruling", author and date not recorded):** the General Ledger's Journal entries card defaults its date range to This month.
**Why:** removing an attribution from a doc must not remove the only record of who decided it.
**Alternatives considered:** leaving these seven attributions in the docs as exceptions (the rule would then have exceptions nobody could list from memory).
**Approved by:** as attributed on each line; recorded by team-lead (2026-11-11).

### 2026-11-11 — The chart-of-accounts table is `ledger_account`
**Decision:** the ledger's chart table is named `public.ledger_account`. ARCH §3.1 and the permission-matrix rows `read-books` and `chart-rules-edit` use that name.
**Why:** BetterAuth owns `public.account`, which is on the RLS exemption list; a second table of that name cannot exist, and a matrix row naming an exempt table now fails the battery.
**Alternatives considered:** moving BetterAuth's tables to their own schema (a change to the pinned BetterAuth setup measured on POLY-76, for a naming gain only).
**Approved by:** architect (POLY-62 ruling R6, PR #109); recorded by team-lead.

### 2026-11-11 — Custom entity types are not shareable by use
**Decision:** an entity may use only a system type or a custom type its creator owns (`app.check_entity()`). A co-member can read a custom type's label and kind so the entity renders, never its creator, and cannot create an entity of it.
**Why:** the kickoff makes a type readable by co-members and says nothing about reuse; reuse let a user keep reading another user's type after leaving the entity (seceng O3). Refusing is the fail-closed reading, and opening it later is one predicate plus SECURITY R-9 wording.
**Alternatives considered:** types shareable by use (needs R-9 reworded to accept the longer-lived read).
**Approved by:** architect (POLY-62 ruling R2), with seceng's concurrence (SECURITY 1.9.3). The Principal was told on 2026-11-11 and has not overruled it.

### 2026-11-11 — A multi-owner entity cannot change its owners by direct write until POLY-90 and POLY-112
**Decision:** once an entity has more than one owner, a direct invite, a role raise and any change to another owner's row are refused (`app.gate_owner_changes()`, default-deny). The approval path that will allow them ships with POLY-90 and POLY-112; until then those changes are blocked.
**Why:** as first ruled, either of two owners could remove or demote the other, and the one matrix row that would catch it was inactive (seceng O1). Blocked is safe on staging; open was not.
**Alternatives considered:** leaving the gate in POLY-90 as planned (ships the hole in between).
**Approved by:** team-lead, on seceng's objection; built in POLY-62 (PR #109).

### 2026-11-11 — The sidebar has eight items; DESIGN owns the sidebar's information architecture
**Decision:** the shell renders eight nav items in DESIGN §5.10 order, with Tax after Allocation. Where ARCH, the PRD or an issue disagrees with DESIGN on the sidebar, DESIGN wins and the other is corrected.
**Why:** DESIGN added Tax as the eighth item on purpose, and ARCH §2.4 cites DESIGN as its source; ARCH, the PRD and POLY-128 still said seven. ARCH and the issue were corrected in POLY-128 (PR #110); the PRD line is on POLY-134.
**Alternatives considered:** building seven as the issue said and filing the difference (one of three docs would stay wrong, and the shell would not match DESIGN).
**Approved by:** team-lead; the Principal was told on 2026-11-11 and has not overruled it.

### 2026-11-11 — POLY-128's sidebar defects were fixed inside the loop, not in a follow-up issue
**Decision:** the seven findings from the lead's visual leg (V1–V7: no navigation when collapsed, not a floating card, no mark or icons, popover side, state not remembered, the rail's expand cue, the current-theme marker) went back through tests-red and build-green inside POLY-128.
**Why:** a follow-up issue costs a full loop and CI run; the collapse control would have landed on `main` broken; two of the items were ruling text that was not built. The cost was a scorecard over two soft caps (30 commits, 5 ruling sections).
**Alternatives considered:** the architect's first verdict proposed a follow-up issue before POLY-88 serves the shell, since the findings sat outside the written criteria and no user can reach the shell yet.
**Approved by:** team-lead; the Principal was told of the disagreement on 2026-11-11 and has not overruled it.

### 2026-11-11 — Generated-output freshness is a content check; commit order is not evidence
**Decision:** every committed generated output that reaches the image is a pair in `infra/ci/generated.json`, and the `lint` job regenerates it in an isolated copy and compares bytes (`scripts/cairn/check_dist_freshness.py --ci`). The Drizzle migrations are the first pair. A feature that commits a generated file registers its pair in the same PR. The check proves the schema matches the latest snapshot; a stray committed file outside the journal is not seen, and that limit is accepted.
**Why:** measured on POLY-102 (ruling R1): a hand-written migration committed after an ungenerated schema edit reads fresh by commit order while the schema change never ships (T-91). A stray file never runs, since the migrator applies only journal entries.
**Alternatives considered:** the issue's original ancestry-based pattern from PT-58, kept only for the dashboard `dist/`, which never reaches the image; a second copy of the check in `build.yml`, dropped because `main` takes no direct push and requires `app` in strict mode.
**Approved by:** architect (ruling `process/cairn/reviews/POLY-102/ruling.md`, R1–R3 and Addendum 1), reviewed by seceng; the Principal confirmed the scope (2026-11-11).

### 2026-11-11 — A CI job runs on every path it executes or imports, transitively
**Decision:** the change filter (`infra/ci/changes.mjs`) follows that rule. The `db` job also runs on `packages/config`, `packages/tenancy`, `apps/migrate`, the web ops and startup code, `tests/log` and the lockfile; `image` on its own scripts, `.trivyignore` and `tests/layers/tsc/package.json`. A static test walks the database battery's import closure and fails on a file the filter does not match. This amends the POLY-96 ruling §2 table.
**Why:** a PR touching only the tenancy or config package skipped the row-level-security battery. The `db` job had been broken on `main` since POLY-128 and nobody saw it, because that PR never ran the job.
**Alternatives considered:** the one-line `image.sh` fix first scoped for POLY-102, with the `db` gap as a separate issue; the Principal chose to fix it in the same loop.
**Approved by:** the Principal (2026-11-11), on seceng's finding; patterns ruled by the architect (R5).

### 2026-11-11 — No guard forcing new database tests onto the shared template, for now
**Decision:** `cloneMigrated()` in `tests/db/helpers/api.ts` stays a convention. No static test, run-wide template or agent-definition line is added.
**Why:** the `db` job is at 93–120 s of a 180 s budget after POLY-102; the Principal chose to skip the additions for now.
**Alternatives considered:** a `tests/ci` case failing on a direct real-chain migrate outside an allowlist, and building the template once in global setup. Raise again if the `db` job time climbs.
**Approved by:** the Principal (2026-11-11).

### 2026-11-12 — The layer-lint relative-import gap is its own issue, ahead of POLY-87
**Decision:** POLY-140 closes the gap where a relative import across packages passes the layer lint. It runs before POLY-87 and is not folded into POLY-131.
**Why:** POLY-87 builds the new-user step on a boundary the lint is meant to hold, and POLY-131 cannot close until the M2 secrets design (its HPKE sign-off).
**Alternatives considered:** adding it to POLY-131 and running that umbrella's ready items first; leaving it at P3 and relying on review.
**Approved by:** the Principal (2026-11-12), on the lead's recommendation.

### 2026-11-12 — Installs run strict everywhere; `allowBuilds` holds only `false` entries
**Decision:** every `pnpm install` (local, each `ci.yml` job, `build.yml`, the image) runs in strict dependency-build mode. `allowBuilds: { esbuild: false }` declines esbuild's build script by name, and the four strict-off lines are gone from `ci.yml`. Allowing a build is a C-80 change that needs seceng review.
**Why:** local and CI installs disagreed (local exit 1, CI exit 0), and a new dev dependency with a build script merged with only a warning.
**Alternatives considered:** stating a CI-equivalent local command in the README and leaving `ci.yml` relaxed.
**Approved by:** architect ruling with seceng conditions S1–S4 (POLY-136, `process/cairn/reviews/POLY-136/`); SECURITY 1.9.10.

### 2026-11-12 — `db` job headroom is judged by a median and a fastest-three mean
**Decision:** a timing campaign is five sequential dispatch runs; it passes at a median ≤ 130 s with the fastest three averaging ≤ 120 s. A run over 150 s is recorded with a per-file comparison against the fastest run. The 180 s budget in `infra/ci/budgets.json` stays a warning.
**Why:** one of five runs on POLY-136 took 157 s on a slow runner (every file 1.06–1.83× slower, the timer-bound files barely moved), which a "no run over 150 s" rule reads as a regression.
**Alternatives considered:** a sixth run; landing the reserve cut (one auth instance per file).
**Approved by:** architect ruling addendum 3 (POLY-136), requested by the lead.

### 2026-11-12 — CI test time is held down by parallel files, an area split and a bookkeeping-push skip
**Decision:** POLY-141 runs the `db` battery's safe files in parallel, splits it into area sub-batteries keyed in the change filter, and stops tracker-only pushes rerunning the heavy suites. A failing per-file budget ratchet follows once per-file numbers settle.
**Why:** the `db` job grows with every feature and POLY-136's cuts left about 5 s of room; the last two pushes of every loop rerun every suite with no code change.
**Alternatives considered:** PR/nightly tiering (gives up the "every issue must not break `main`" gate); sharding across runners (kept as the fallback).
**Approved by:** the Principal (2026-11-12), on the lead's recommendation.

### 2026-11-12 — A package is left only by its `@poly/<name>` import
**Decision:** a non-test source file never leaves its own package by path, and never imports test code; a path import into another package is refused even where the layer map allows the edge. Test files inside a package may reach only repo-root `tests/`. Inline ESLint directives are inert in package source, so any exemption is a named block in `scripts/layers/generate.mjs`. `module` / `node:module`, `createRequire` and `getBuiltinModule` are refused (POLY-140 ruling, conditions 4, 6, 14, 15).
**Why:** a path import skips the target's `exports` map, and a list of forbidden destinations grows with every shared folder; the loader route bypassed every layer rule. No source file tripped any of it.
**Alternatives considered:** refusing only a path that lands in another package (the issue as filed); extending the resolver so the layer map's allow-list covers path imports.
**Approved by:** the Principal (2026-11-12), on the architect's ruling with seceng's review.

### 2026-11-12 — A CI job skips only when nothing it reads has changed since a green state
**Decision:** three rules hold the merge gate while CI runs less (POLY-141). The `db` battery is split into four areas proven by import closure, and a `db` path in no area runs all four. A push whose changes since the last green `pull_request` run on the branch are tracker and ledger files only skips lint, unit, db and image, and runs the four ledger-reading cairn tests plus `cairn check`; any failed lookup, ancestry check or diff gives the full run. Every file a job executes triggers that job, including the workflow file and filter for `db` and the harness for the web e2e. The aggregate is red on a missing or malformed filter output.
**Why:** the `db` job grew with every feature and each loop's closing commits reran every suite. Measured: full `db` job 124 s to an 86 s median, an auth-only change 48 s, a bookkeeping push about 450 s to about 50 s of summed job time.
**Alternatives considered:** PR/nightly tiering; sharding across runners; a fourth worker (the 4-vCPU runner is already saturated at three).
**Approved by:** the Principal (direction 2026-11-12; merge 2026-11-12), on the architect's ruling with seceng's review.

### 2026-11-12 — Area-only CI timings are measured with dispatch runs, not scratch pull requests
**Decision:** POLY-141 criterion 6 was measured with four `workflow_dispatch` runs carrying a `base` sha on scratch branches of one comment-line commit each, deleted afterwards.
**Why:** they go through the same filter code as a pull request and leave no throwaway PRs in the history.
**Alternatives considered:** one scratch pull request per area, as the criterion was written.
**Approved by:** the Principal (2026-11-12), on the architect's ruling.

### 2026-11-13 — Invite-only sign-up ships in two parts, and an invitee seats as a viewer only
**Decision:** POLY-87 is the sign-up transaction; the operator command that issues the first invitation is POLY-142, so a fresh instance has no way in until it lands. At sign-up an invitee is seated as a viewer at once; a manager or owner invitation is claimed and seated after second-step enrolment in POLY-89. A person's own unshared Person is owned from sign-up without a second step (SECURITY C-03). POLY-89's database gates must land before, or with, the first route that creates a non-Person entity or sends an invitation.
**Why:** sixteen criteria across auth, tenancy, definers, a CLI and routes were more than one loop, and the two parts share only the invitation table. A manager or owner seat gives power over other people's data, which the second step protects; a Person holds only its owner's own books.
**Alternatives considered:** one loop; refusing manager and owner invitations at sign-up until POLY-89.
**Approved by:** the Principal (2026-11-12 split; 2026-11-13 seating rule), on the architect's ruling with seceng's review.

### 2026-11-13 — Three sign-up risks are accepted
**Decision:** SECURITY R-22 (an invitation link is as strong as a magic link), R-23 (a sign-in provider vouches for addresses it controls, so a verified email alone claims an invitation on the token-less paths) and R-24 (the provider callback holds a pool connection and is not rate-limited) are accepted. R-22 and R-23 are reviewed at POLY-90; R-24 is fixed on POLY-137 before the first production deploy.
**Why:** the invitee's inbox is already the recovery root; requiring the token on every path costs every provider sign-up; R-24 is availability only on an instance that is not deployed.
**Alternatives considered:** a second proof beyond the link; the token required on the OAuth and magic-link paths.
**Approved by:** the Principal (2026-11-13), on seceng's review.

### 2026-11-13 — A loop's test-time cost is measured against main on the same day
**Decision:** a loop's `db` cost is the branch's battery-step median minus `main`'s at the merge base, in the same session, at least three full runs each, judged against the ruling's own estimate. The 100 s budget stays a warning on `main`; when `main`'s same-day median passes it, a cut is filed against the suite (POLY-143), not charged to the loop in flight.
**Why:** on 2026-11-13 `main` measured 93 s where it had measured 86 s the day before with no change; identical code on the POLY-87 branch ranged from 87 to 109 s.
**Alternatives considered:** a fixed line per loop (POLY-87's 92 s, which `main` itself exceeded).
**Approved by:** architect ruling (POLY-87, "Timing guard"), requested by the lead.

### 2026-11-13 — Postgres takes the user from a live session, checked in the database; sign-in becomes its own service
**Decision:** the identity design moves to POLY-145's option (e1). Sign-in (BetterAuth, the auth secret, the session and verification tables) runs as a separate service on its own database role. Postgres sets a transaction's user only through definers that write a transaction marker, and `app.current_user_id()` reads that marker, never a setting. Web enters by a session handle the database stores only as a hash. The order is POLY-146 (hardening: hashed reset and magic-link tokens, the auth secret out of the worker, the operator CLI on its own role), POLY-147 (stage 1: the marker, scoped worker entry, an interim web definer, three guards), POLY-148 (a spike on the hashed handle and BetterAuth as a same-origin service), POLY-89, then POLY-149 (stage 2). Stage 2's design is confirmed from the spike's record. Scoped job grants and the parser sandbox land with import (POLY-64, POLY-77). SECURITY R-2 is re-worded, not retired.
**Why:** today web and the worker tell Postgres who the user is, so one SQL-injection bug or a stolen `poly_app` password reaches every user, and through plain reset tokens their accounts for good. Under (e1) those reach the requesting user or nobody, and the code that decides identity in the database is short enough to read in full and test exhaustively. Nothing is deployed, so no data or sessions migrate. POLY-89 goes between the stages so it waits about 6 loop-days, not 15 to 18, and so stage 2 is committed only after its two unproven parts are measured; the price is 2 to 3 loop-days to move POLY-89's guards in stage 2 (19 to 24.5 loop-days in all, the architect's estimates as filed on the four issues).
**Alternatives considered:** today's design with the hardening fixes only (one SQL bug still reaches every user); a signed token verified inside Postgres (the one maintained verifier, `pg_session_jwt`, accepts its key from the connecting client, and sign-out is not immediate); a Supabase or PostgREST style gateway (Supabase's Postgres verifies nothing, so the trust moves into the gateway, and every query is rewritten); one database role per user (today's weakness with `SET ROLE`, or (e1)'s protection at higher cost with a sign-in service holding `CREATEROLE`); both stages before POLY-89 (the architect's recommendation).
**Approved by:** the Principal (2026-11-13), on seceng's and the architect's separate recommendations and the lead's independent read (`process/cairn/reviews/POLY-145/`).

### 2026-11-15 — Runtime database roles lose plpgsql and the query-string built-ins, and identity definers accept only their own exact call
**Decision:** in POLY-147 the bootstrap revokes `USAGE` on language `plpgsql` from PUBLIC and grants it back only to the owner and definer-owner roles, so `poly_app`, `poly_worker` and `poly_operator` can run neither a `DO` block nor `CREATE FUNCTION`. It also revokes PUBLIC's `EXECUTE` on the built-ins that run a caller-supplied SQL string (the `*_to_xml*` family, `ts_stat`, `ts_rewrite(tsquery, text)`). Each `enter_*` identity definer refuses unless the client's statement is exactly its own canonical call with bound parameters.
**Why:** injected SQL cannot bind parameters, so with the exact-call check no injection on any path can name a user to Postgres directly; without it, one fragment on an unmarked path could call a definer and `query_to_xml` together and read a victim's tenant rows in a single statement. What is left on an unmarked path is planting a magic link and signing in, which shows in the victim's sign-in events and Sessions list, until POLY-149 closes it (SECURITY R-2). The plpgsql revoke removes the one-statement `DO` route for everything else. The built-ins revoke is defence in depth against a future definer that writes identity state and forgets the check. Together they cost about 0.45 loop-day, and nothing at runtime uses `DO` or those functions.
**Alternatives considered:** dropping the exact-call check (chosen first on both specialists' advice, then reversed the same day when seceng's delta review showed the remaining route would be a silent query, and that the `track_activities` dependency cited against the check does not exist; the architect then found the `query_to_xml` route and withdrew its case); the plpgsql revoke at POLY-97's provisioning (the route stays open until a Hetzner project exists); no revoke of the built-ins (the architect's position: it narrows nothing today and changes built-in ACLs that upgrades and restores must carry; answered by an idempotent bootstrap and a catalog test that fails if the revoke is lost).
**Approved by:** the Principal (2026-11-14 and 2026-11-15 local), on seceng's review (`process/cairn/reviews/POLY-147/security-review.md`, S4, §2 D1 and §3 E1).

### 2026-11-15 — The sign-in pages stay in web; stage 2 does not move them
**Decision:** `/sign-in` and `/sign-up` (and the other pages that take a secret) stay in web; stage 2 (POLY-149) does not serve them from the sign-in service. The Principal accepts the risk that a persistent compromise of web captures passwords typed into the app, to be stated in SECURITY's Open Risks. Two mitigations go with it: Caddy refuses any request carrying `Service-Worker: script` (POLY-138), and the second factor (POLY-89) limits what a captured password is worth.
**Why:** The POLY-148 spike measured in Chromium that on one origin web's script can `window.open('/sign-in')` and read the typed password whichever process served the page (`process/cairn/reviews/POLY-148/spike.md` §2a, §7), so the same-origin move costs 1–2 loop-days (guess) and stops nothing a web compromise would do. A separate origin walls off the real page but not a fake prompt inside web, and it redesigns the cookies and the hand-off.
**Alternatives considered:**
- Moved to the sign-in service on the same origin — measured not to stop the capture.
- Separate origin (`auth.<domain>`) — the stronger option; unpriced, needs its own spike; reconsider if hosting for several families (SECURITY R-6) comes back.
**Approved by:** Principal (seceng recommended it in the record's §7)
**Supersedes:** none; it answers the open pages item in POLY-148.

### 2026-11-16 — Backup codes stay on; the copy risk is accepted until stage 2's revocation
**Decision:** POLY-89 keeps BetterAuth's backup codes. The Principal accepts, until the last PR of POLY-149 (the revocation) merges, that SQL as `poly_app` can copy its own encrypted backup codes into another user's `two_factor` row and, with the planted magic link SECURITY R-2 already records, sign in as any user who has an authenticator app, with no signal to the victim. SECURITY R-2 states this (seceng, at POLY-89's build review), and POLY-149 carries a criterion that removes the item when the revocation lands.
**Why:** the hole belongs to the in-between state, not the finished design. It needs `poly_app`'s SELECT and UPDATE on `two_factor` and INSERT on `verification`; POLY-149's revocation removes all three. Nothing is deployed, and nobody can enrol until the second-step screens exist. Turning backup codes off would leave the operator's `reset-mfa` as the only recovery from a lost phone, because nothing re-confirms a session after first enrolment yet. After stage 2 only someone who controls the sign-in service can copy codes, which adds nothing to creating a session outright, and planted codes die when the auth secret is rotated at eviction (seceng's reading, 2026-11-16).
**Alternatives considered:**
- Turn backup codes off (seceng's recommendation in `process/cairn/reviews/POLY-89/ruling-review.md`, D1 option (a)) — closes the copy now, under an hour of work (a guess); the user loses self-service recovery.
- Store recovery codes our own way, bound to the user — not priced.
**Approved by:** the Principal (2026-11-16), on seceng's review of the ruling at `7e73fd7e` and its note on what remains after stage 2.

### 2026-11-16 — No real household data is deployed before stage 2's revocation merges
**Decision:** the first deploy that holds real household data waits until the last PR of POLY-149 (the revocation of `poly_app`'s grants on BetterAuth's tables) has merged. A staging deploy with test data (POLY-97) does not wait.
**Why:** until the revocation, one injection bug in web lets an attacker plant a magic link and sign in as any user without a second factor (SECURITY R-2), and with copied backup codes as any user with an authenticator app too (the entry above); only passkey-only users are out of reach. R-2 carried a review date (no later than 2027-03-31), which is a deadline and not a gate. The Principal accepts holes in the in-between state on the condition that nothing real is exposed to them.
**Alternatives considered:**
- Deploy real data earlier and accept R-2 as it stands until the revocation — rejected.
- Gate staging as well — not needed; staging holds test data only.
**Cost:** no real data until stage 2 is done, which POLY-149 estimates at 11.5–15.5 loop-days over 3 loops.
**Approved by:** the Principal (2026-11-16), on seceng's recommendation.


### 2026-11-17 — The second-step lock grows, then shuts until an emailed code is confirmed
**Decision:** two changes to the second sign-in step. (1) In POLY-149, each lock in a row lasts twice as long as the last (15 minutes, doubling to a 24-hour cap), and only a correct second-step code resets the doubling; a passkey sign-in does not. This joins the deploy gate: no real household data is deployed without it. (2) In POLY-137, once the mailer exists, the second step shuts after 3 locks in 24 hours and stays shut until the person confirms a code sent to their email, and the person is emailed at the first lock too. Two conditions bind (2): the emailed code is an extra requirement and never shortens or clears the growing lock; a passkey still passes the second step while it is shut, and the operator's `reset-mfa` stays.
**Why:** measured on better-auth 1.7.18 (POLY-152, `process/cairn/reviews/POLY-152/red-run.md`), the 10th wrong code locks the step for 15 minutes and the count then starts again from zero. Someone past the first step (the password, the inbox, or the Google or GitHub account) gets 960 guesses a day at 3 valid codes in a million, about 65% in a year, and nobody is told (SECURITY R-26). The growing lock cuts that to about 10 guesses a day (about 1% a year) and needs no mailer. The cap then stops an attacker without the inbox at 30 guesses in total and tells the person. Against an attacker who holds the inbox only the growing lock works, which is why the emailed code must never clear it.
**Alternatives considered:**
- Accept until the mailer exists — tolerable only while nothing real is deployed.
- The growing lock alone (seceng's recommendation in its brief) — leaves about 1% a year and no signal until the email-on-lock lands.
- Passkey required for owners — the strongest; a product change (DESIGN, PRD), not priced.
**Cost:** 0.5 to 1 day for the growing lock and about 0.5 day for the cap (seceng's guesses). Someone holding the password can lock the real person out for up to a day at a time; today they can re-lock every 15 minutes.
**Approved by:** the Principal (2026-11-17), on seceng's brief (measured by qa at `454660da`) and the lead's two conditions.

### 2026-11-17 — A sign-in record the sign-in service cannot edit or delete
**Decision:** POLY-149 adds a record of every new session, written by the database: who, when, from which address and browser. `poly_auth` can add lines and can neither change nor remove them. It is in place before any real household data is deployed. The same record takes one line for each wrong second-step code that counts toward a lock and one for each lock (user, time, address, browser); the typed code is never stored, and a request that has not passed the first step adds no line. Rows are kept 400 days and are removed only by a purge path, and with the person's account.
**Why:** after POLY-152 the sign-in service can create any session and delete it again, and reading data leaves no other trace, so a break-in to that service (a bug, or its stolen database password) could be erased completely (SECURITY R-2; `process/cairn/reviews/POLY-152/ruling-review.md` §4; verdict V2). The record turns that into a trace the attacker cannot remove.
**Limits accepted:** reusing a session that is already open creates no new line; someone with full control of the database server can still erase the record.
**Alternatives considered:**
- Accept and document — free; a break-in would leave nothing.
- Also copy the record off the server — covers the database-server case; needs log shipping that does not exist; reconsider when off-site logging arrives.
**Cost:** about half a day for the sign-in lines (the architect's guess) and about a quarter day for the failed tries (seceng's guess); one small row per sign-in, and about 11 rows a day per person under attack (about 6 MB a year for ten people under constant attack).
**Why failed tries and 400 days:** the per-address limit lives in memory and sees one address at a time, so nothing durable shows a guessing attack or one address trying several people; alerts and any later blocking need that data. Addresses are personal data, so the record has a retention period: 400 days covers a full year plus a margin (the lead's reading of seceng's proposal); a shorter period was offered and not taken.
**Approved by:** the Principal (2026-11-17), on seceng's recommendation.

### 2026-12-03 — The dependency audit runs with no exemption; the picomatch exemption is removed (POLY-143)
**Decision:** `pnpm audit --audit-level high` runs in CI with an empty ignore list. The 2026-11-17 exemption for GHSA-fc5q-39xc-vjpf (`picomatch`) is removed ahead of its 2026-12-17 date. `tests/ci/audit-exemption.test.ts` now fails if any advisory is ignored in `pnpm-workspace.yaml` or `package.json`, and still fails if `picomatch` reaches the production install or the web bundle.
**Why:** the advisory was withdrawn on 2026-11-18, the day after the exemption was written ("not a security issue", per the GitHub advisory page and OSV; seceng's read, `process/cairn/reviews/POLY-143/security-read.md` §3). No patched release exists and none is needed: the lockfile still holds `picomatch` 4.0.7, in development and CI tools only. The audit passed without the exemption on CI runs 47193564807, 47196043311 and 47200667417. An exemption that is no longer needed only hides the next advisory.
**Alternatives considered:** leaving the entry until its date (a dated exemption nobody needs still silences the audit for that advisory).
**Approved by:** the Principal (2026-12-03, in the POLY-143 scope), on seceng's review.
**Supersedes:** the 2026-11-17 entry that exempted the advisory until 2026-12-17.

### 2026-11-19 — Only `app` and `staging` live under the app's domain; a DNS check enforces it before real data
**Decision:** the risk that a sibling address under the app's domain plants a sign-in cookie is accepted, with a rule and a check. The rule: under the domain there are only `app` and `staging`, no wildcard record and no alias to an outside service. The check: before the first deploy that holds real household data, a step lists the domain's DNS records through Cloudflare's API and stops if it finds anything else. The rule and the check are built in POLY-97 and the check joins the deploy gate. SECURITY carries the remaining risk as an Open Risks row.
**Why:** POLY-153 keeps the sign-in service's cookies on `/api/auth` only, so web never receives them. That forces their type from one only the app's own address can set (`__Host-`) to one any address under the same domain can set (`__Secure-`). A page on a sibling address could then plant a sign-in cookie, and a user's sign-in actions (adding a passkey, linking Google) could land in another account on the same instance. The attacker needs control of a sibling address and, for anything beyond a nuisance, an account of their own on the instance (sign-up is by invitation only). They never sign in as the user and reach none of the user's existing data; the handle cookie keeps the strict type. Which cookie the service reads when two arrive, and the reach beyond the cookie rules themselves, are seceng's reading and are not measured.
**Remaining risk:** `staging` is the one sibling left. Using it takes a break-in to the allow-listed staging site and an account on the real instance.
**Alternatives considered:**
- Accept and record only — free; leaves a forgotten DNS alias or a later second service as open routes.
- Also move staging to its own domain — removes the last sibling; about a quarter-day more and a second domain at roughly $10–15 a year (guesses). Offered as the stronger option and not taken.
- The sign-in service refuses a request carrying two sign-in cookies — does not cover the Google or GitHub sign-in case; reconsider if more than one family shares an install.
- Go back to the strict type for the sign-in cookies — web would receive the sign-in cookie on every page again, which is the more likely attack and the reason for POLY-153.
**Cost:** about a quarter-day of work in POLY-97 (seceng's guess); no running cost.
**Approved by:** the Principal (2026-11-19), on seceng's brief and the lead's recommendation.

### 2026-11-19 — Three limits of the sign-in record and the growing lock are accepted
**Decision:** three limits found in POLY-149's ruling (`process/cairn/reviews/POLY-149/ruling.md`, seceng's `ruling-review.md` §2.2 and §4) are accepted and stated in SECURITY.
1. **The backup role reads the sign-in record.** It reads every table, so the record is in every backup and comes back after a restore. The rule becomes: no login role reads the record, except the backup role.
2. **The sign-in service's own SQL can reset the lock's doubling while no lock is running.** The database cannot check a code, so it recognises a correct-code reset by the shape of the write. It still refuses, for every role, to shorten, clear or replace a lock that is running.
3. **The migration credential can erase the sign-in record,** as well as someone with full control of the database server (the limit accepted on 2026-11-17). The migration role can act as the table's owner and drop the triggers that make it append-only.
**Why:** (1) the same credential already reads every session, every second-factor row and all household data; leaving the record out of the backup would let a forced restore erase it. (2) Using it takes a break-in to the sign-in service, which can already create a session for any user; every wrong code, lock and new session still lands in the record. qa measured that only a correct code sends the reset write in normal use (`red-run.md`). (3) That password already reaches every table and every access rule in the app's database.
**Alternatives considered:**
- (1) Per-table backup grants that skip the record — weaker: a restore loses the record. About $5 (a guess).
- (2) A reset counts only if the same transaction creates a session — adds a visible line per reset and no protection; rests on an unmeasured claim that every correct-code path creates a session. About $3 (a guess).
- (3) An owner the migration role cannot act as — every later change to the table is then made by hand as superuser, and the superuser is still not stopped. About half a day (a guess).
- (3) Copy the record off the server — the cure for (3) and for the database-server case. Needs log shipping that does not exist. Filed as a follow-up on POLY-103.
**Approved by:** the Principal (2026-11-19), each on seceng's assessment and the lead's recommendation.

### 2026-11-19 — Second-step set-up is one dialog inside the app; the per-entity lock is built later, in the database
**Decision:** two changes to the POLY-150 screens, from the Principal's review. (1) Set-up is one dialog used everywhere, not a standalone page. It opens from Settings → Sign-in and second step and from a message on Entities (and later from any action that needs a second step), and the sidebar behaves normally. `/sign-in/second-step` stays a bare page, because it is part of signing in. (2) For a user who must have a second step and has none, POLY-150 keeps the single block (POLY-89 R5) and aims it at that one Settings page, which loads no shared-entity data. The Principal's preferred behaviour, the user's own Person usable and shared entities greyed out until set-up, is built as its own loop and enforced in the database (filed on POLY-91).
**Why:** (1) the Principal: a bare page "seems like a UX departure"; someone should be able to set up a second step from Settings independently of adding an entity, and the Entities page should say a second factor is required and offer a button that opens the same pop-up. (2) Today's block is one check that runs before every page and denies by default, so a new page cannot forget it. In practice it holds only a manager or owner whose second step the operator has reset, which is the case a password-only attacker aims for. A per-entity check in web's page code would swap that for a check every page must remember: one missed page shows a shared entity's books to someone holding only a password. Enforced in the database, a locked entity's rows are invisible to the session whatever web does, which is also stronger than today.
**Alternatives considered:**
- A bare set-up page with no app shell — designed first; rejected by the Principal.
- The per-entity lock in web's loaders, in this loop — about $20 (a guess); rejected by the architect and seceng as open by default.
- The per-entity lock in the database, in this loop — about $45 to $80 and 2.5 to 4 hours (guesses), with its own ruling and seceng review; deferred to its own loop.
**Open for that loop:** whether a locked entity shows its name or only a count to a password-only session; a sole owner who is reset leaves the entity with no effective owner until they set up again.
**Approved by:** the Principal (2026-11-19), on the architect's and seceng's assessments (`process/cairn/reviews/POLY-150/ruling.md`, Addendum 3).

### 2026-11-19 — "Trust this device" is offered at the second sign-in step, unticked by default, as its own issue
**Decision:** the second step offers a "trust this device" tick-box, unticked by default, so a person opts in per device. It is built as its own issue (POLY-154), with its own ruling and seceng review. Until it ships, the sign-in service keeps refusing the option (POLY-150 ruling R7). The sign-in library's own version is not used as it stands.
**Why:** the Principal: it "is user useful. And the user can opt out for added security." The architect and seceng had recommended not offering it. Read in the library's code (better-auth 1.7.18, not run): its trust cookie is tied to the user and not the machine, renews for 30 days on every use, survives a password change, a method change and sign-out, and has no list or revoke. Our code also applies the second-step check to magic-link and Google/GitHub sign-ins, so trust plus a magic link would sign in with the inbox alone.
**Accepted in principle, to be stated in SECURITY when it ships:** a copied browser profile with a saved password signs in without the second step until the password changes.
**Not yet decided (the issue's ruling brings them back with costs):** who may use it (every role, or not owners and managers of shared entities); the lifetime (30 or 14 days); whether "sign out everywhere" ends trust.
**Alternatives considered:**
- Do not offer it — the stronger option; recommended by the architect and seceng; not taken.
- The library's version as it is — about $5 (a guess); permanent and unrevocable.
- Build it inside POLY-150 — about +$40 and 2 hours (guesses) and a re-review of a loop that is built and green.
**Cost:** about $45 and 2 hours 15 minutes as its own issue (the architect's guess).
**Approved by:** the Principal (2026-11-19), against the architect's and seceng's recommendation, on their assessments.

### 2026-11-19 — The Confirm it's you route is built in the second-step screens loop
**Decision:** POLY-151 (the Confirm it's you route) is brought into the POLY-150 loop and ships in the same PR, so the prompt works when the screens ship. It still gets its own ruling and seceng review before any test is written.
**Why:** without it, an enrolled user can add or remove a second-step method, or make new backup codes, only in the first 5 minutes after set-up. Someone who loses a phone cannot remove it, and the operator's `reset-mfa` is the only way out. The Principal chose a working prompt over an interim dialog that says it cannot confirm yet.
**Alternatives considered:**
- Ship the interim dialog and build POLY-151 next — recommended by the architect, seceng and the lead; about $3 (already built). seceng's concern with the choice taken is rushing the proof design: the database cannot check a code itself, so a passed re-check is the sign-in service's word.
**Cost:** about +$35 and 1 hour 45 minutes (the architect's guess), a second ruling cycle, and a re-gate of POLY-150.
**Approved by:** the Principal (2026-11-19).

### 2026-11-19 — Four choices on the second-step screens
**Decision:** the Principal's answers on the POLY-150 screens, each on the designer's, architect's and seceng's recommendation (`process/cairn/reviews/POLY-150/ruling.md` and `ruling-review.md`).
1. **No count of wrong tries left.** A wrong code says only that it did not work.
2. **Sign-up asks for the emailed code,** like every other first set-up.
3. **Someone who sets up only a passkey gets no backup codes.** The screen says to add an authenticator app to get them; a lost passkey is recovered by the operator's `reset-mfa`.
4. **A locked-out person is told a rough time band:** "in under an hour", "in a few hours" or "within a day". The band is returned only on the lock refusal, to a held sign-in whose cookie signature checks.
**Why:** (1) a count helps someone guessing more than the owner. (2) The invitation link is printed to the operator's terminal and passed on by any channel, so it proves who received it, not who controls the mailbox; the emailed code stays the one anchor for every first factor. (3) The sign-in library's backup codes belong to the authenticator app; codes for passkey users would put ten guessable codes, outside the growing lock, on accounts that have nothing to guess today. (4) A person locked for up to a day needs some idea how long; someone holding the password can already find a lock's end by retrying, so a band changes the effort and not the exposure.
**Alternatives considered:** (2) trusting the invitation, about $12 (a guess), a second path that grants a first set-up; (3) our own backup codes, about one loop; (4) saying nothing, which is stronger and free, and the exact time, which shows the minute to resume and whether the real person signed in correctly in between.
**Cost:** about $6 and 20 minutes for (4) (a guess); none for the others. Until the mailer exists (POLY-137), (2) means an invitee cannot finish set-up in production, as for everyone else.
**Approved by:** the Principal (2026-11-19).

### 2026-11-19 — The Confirm it's you route ships with a known limit; a 24-hour delay and an email warning follow with the mailer
**Decision:** the Confirm it's you route is built in POLY-150 as ruled (`process/cairn/reviews/POLY-150/ruling.md`, Addendum 3, accepted by seceng at `fa3bac5c`), and the limit it adds is accepted. When the mailer exists (POLY-137), a second-step method added through Confirm it's you works only after 24 hours, and the account's owner is emailed at once and can cancel it; the owner is also emailed whenever a method is added or removed. That delay and those emails are a condition of the first deploy with real household data.
**The limit accepted:** the database cannot check an authenticator code or a passkey, so a passed check is the sign-in service's word. Someone who gets SQL as the sign-in service (a bug in it, or its stolen database password) can create a session for any user, mark it confirmed, and so pass every check that needs Confirm it's you. For an account with a second step that is new: they can add their own authenticator or passkey and remove the owner's, sign in again after being shut out, and lock the owner out until `reset-mfa`. Each confirmation and each session leaves a line in the sign-in record that they cannot remove, and Settings shows each method's added date; nothing reads the record at runtime and no email warns the owner until the mailer exists. For an account with no second step nothing is new.
**Why:** the Principal: "No one is going to use this service before the email capabilities are present." Without the route, nobody can change their methods after the first 5 minutes, and a lost phone needs the operator's reset.
**Alternatives considered:**
- Ship the interim dialog and build the route in its own loop — recommended by the lead; removes the new reach from this loop.
- Accept the limit with no delay or email — detection would be Settings and the record only.
- The database checks the authenticator code — declined by the architect and seceng: passkeys would still rest on the service's word, and the authenticator seeds would be readable in every backup.
- Tie the confirmation to the web handle — declined by both: the attacker creates the session and its handle.
**Cost:** about $60 and 3 hours for the route (the architect's guess); about $12 for the delay and email on POLY-137 (seceng's guess). Someone adding a method through Confirm it's you will wait a day once the delay ships.
**Approved by:** the Principal (2026-11-19), on seceng's assessment (`ruling-review.md` §13.2).

### 2026-11-19 — A backup code is accepted for Confirm it's you
**Decision:** Confirm it's you accepts the password with a backup code, as well as the password with an authenticator code, or a passkey. The database writes an audit event for every second-step method added or removed.
**Why:** the route was built so that someone who loses their phone can replace the authenticator without the operator's reset; refusing backup codes here would leave that case unsolved.
**The risk accepted:** recovering an account and taking it over are the same act here. Anyone who finds a backup code (a printout, a downloaded file) and knows the password can confirm, remove the owner's authenticator and add their own: a permanent takeover with no break-in needed. Once the mailer exists, the 24-hour delay and the email with cancel on a method added through Confirm it's you (the entry above; POLY-137; a condition of the first deploy with real household data) turn that into a takeover the owner is warned of and can stop.
**Alternatives considered:**
- Do not accept a backup code here — recommended by seceng: a found code plus the password could then sign in up to ten times but could not change the methods, and a password change would end it. About $6 cheaper (a guess). The cost falls on someone who loses a phone, who needs `reset-mfa`.
**Approved by:** the Principal (2026-11-19), on the architect's and the lead's recommendation and against seceng's.

### 2026-11-21 — POLY-137 takes the deploy gates only; the second-step cap waits for a second auth loop
**Decision:** The POLY-137 loop builds the mailer, password reset, the method-change emails, the 24-hour delay, the callback and magic-link rate limits, the S9 pin test, the magic-link 302, the purge jobs and the small fixes. The cap after 3 locks, the lock notice and the remaining auth items move to a second loop, which is not a condition of the first deploy.
**Why:** the issue had grown past 20 items across five loops, too many for one reviewable PR; the chosen set is what the first deploy with real household data waits on.
**The risk accepted:** a first real deploy can go out with the growing second-step lock (15 minutes doubling to 24 hours) but without the cap after 3 locks and the first-lock notice decided on 2026-11-17. Someone holding a user's first step can keep trying codes at the lock's pace, and the user is not told.
**Alternatives considered:**
- Add the cap to this loop — about a day more (a guess) and a larger security review.
- Split, with the second loop recorded as a condition of the first real-data deploy.
- Everything in one loop — advised against by the lead.
**Approved by:** the Principal (2026-11-21), on the lead's recommendation.

### 2026-11-21 — The mailer caps token emails per recipient
**Decision:** The POLY-137 mailer refuses more than about 10 token emails (magic link, password reset, second-step code) to one address in an hour; the ruling sets the number. Security notices are exempt.
**Why:** the per-email sign-in limit is deferred, and the per-IP limit alone lets anyone with many addresses make us mail a member without bound. That spends the Resend quota and puts the sending domain's reputation at risk, which decides whether the security notices reach the inbox.
**The risk accepted:** someone can use up a member's allowance and block that member's own sign-in or reset email for up to an hour.
**Alternatives considered:**
- Defer it with the per-email limit and accept flooding until the second auth loop.
- Defer it and make the second loop a condition of the first deploy that sends real mail.
**Approved by:** the Principal (2026-11-21), on seceng's and the lead's recommendation.

### 2026-11-21 — A read-only weekly workflow runs Renovate
**Decision:** A scheduled GitHub workflow with `contents: read`, no secrets, and the Renovate image pinned by digest looks up updates for the pinned Postgres, Caddy and `age` versions once a week and fails when one is due. A person makes the bump. Built in POLY-138 (ruling D1, option b).
**Why:** nothing ran Renovate although SECURITY and INFRA said it did, and POLY-138 holds the Postgres server packages at the pinned minor, so this signal is the only way a Postgres security fix reaches the image. The workflow gives the signal without giving any party write access.
**The risk accepted:** the signal is a failed scheduled run and its email, checked weekly; a fix can wait up to seven days before it is seen, and longer if the red run is ignored.
**Alternatives considered:**
- The Mend Renovate GitHub App — update PRs appear by themselves, but a third party gets write access to contents, PRs and workflows.
- A manual monthly lookup from a runbook line — nothing automated, and easy to forget.
**Approved by:** the Principal (2026-11-21), on the architect's, seceng's and the lead's recommendation.

### 2026-11-21 — Caddy forbids browsers from caching pages
**Decision:** Caddy overrides `Cache-Control` to `no-store` on every response except the content-named files under `/_app/immutable/`. Built in POLY-138 (ruling R10, D3; seceng brief A).
**Why:** someone in control of `web` could tell browsers to keep an altered sign-in page for a year, and the copy would outlive the clean-up and keep collecting typed passwords. Caddy is outside `web`'s control, so its override holds.
**The risk accepted:** the rule does not reach altered script files a browser already holds under their real `/_app/immutable/` names; only the incident step (`Clear-Site-Data` for 30 days) clears those. Every page is fetched from the server each time; the cost to page speed is not measured.
**Alternatives considered:**
- Decline in this loop — the route stays open under SECURITY R-25 and the rule becomes a follow-up.
**Approved by:** the Principal (2026-11-21), on seceng's, the architect's and the lead's recommendation.

### 2026-11-21 — Caddy keeps no access log
**Decision:** Caddy writes no per-request access log on either site (POLY-138 ruling D2). Its error log stays, filtered of query strings and token-bearing paths, and the lint refuses a site-level `log` without a new ruling.
**Why:** invitation, magic-link and OAuth callback URLs carry secrets, and an access log is one more place they can land if the filter drifts; it would also hold visitor addresses that need retention and access rules.
**The risk accepted:** after an incident there is no edge record of who requested what, from where and when; requests that never reach the app leave little trace. The app's logs, the filtered error log and the database's sign-in record remain.
**Alternatives considered:**
- An access log per site with the token filter — a per-request record at the edge, at the price of a standing target and retention rules; to be looked at again with monitoring (POLY-103).
**Approved by:** the Principal (2026-11-21), on the architect's and the lead's recommendation.

### 2026-11-21 — Four additions to POLY-137 are kept
**Decision:** The four protections the POLY-137 ruling added beyond the scoped rows stay in the loop (ruling D1 to D4): no login role can change a user's email; the owner is emailed when backup codes are replaced or one is used, and a direct change that lengthens the list is refused; the three pages `/sign-in/forgot`, `/sign-in/reset` and `/sign-in/cancel-method`; the owner is emailed when the password changes.
**Why:** each closes a way around the 24-hour hold or announces a takeover step. An attacker with SQL as the sign-in service could otherwise redirect the hold's warning by rewriting the email, swap in backup codes, or set a password, all silently; and without the pages, reset and the cancel link are unreachable.
**The risk accepted:** the backup-code and password notices warn but do not delay, and someone who also holds the mailbox can delete them (SECURITY R-28). An operator who must correct a user's address does it as a database superuser. A reset that creates a first password sends no notice. The three pages ship as bare pages that were not designed first; the Principal finds them generic and wants them redesigned with the ux-designer to fit the rest of the product, as a follow-up.
**Alternatives considered:**
- Strike any of the four — the route it closes reopens and is recorded as accepted.
- Hold newly generated backup codes for 24 hours while the old ones keep working — about $10 more (the architect's guess) and a change to the library's verify path; put to the Principal in the second auth loop.
**Approved by:** the Principal (2026-11-21), each of the four in turn, on the architect's, seceng's and the lead's recommendation.

### 2026-11-22 — Sign-in mail is sent from `mail.polycarpic.com`, and the apex is locked
**Decision:** Sign-in and security mail is sent from the subdomain `mail.polycarpic.com` through Resend (EU region); `polycarpic.com` itself publishes "sends no mail, receives no mail" records (SPF `-all`, null MX, DMARC `p=reject`).
**Why:** Mail DNS records and Resend keys stay confined to one name, forged mail from the main name is rejected, and the main name's reputation stays separate from automated mail. The Principal uses no `@polycarpic.com` address and plans none.
**Alternatives considered:**
- Send from the apex `polycarpic.com`: a shorter address, but not separable later and the apex could not be locked.
**Approved by:** Mosko (subdomain choice). The DMARC policy is the lead's proposal, pending seceng's confirmation in POLY-97.

### 2026-11-22 — Two operator prerequisites deferred until before real data
**Decision:** The first staging deploy goes ahead without a payment method on Backblaze (so no editable storage cap or alert, and the free-tier download limit applies) and without Healthchecks.io (so no outside "box went quiet" alert). Both must be in place before real household data is stored.
**Why:** Staging holds test data only, where a stalled restore or a silent outage costs nothing; the Principal chose not to add a card or another account yet.
**Alternatives considered:**
- Set both up now, as INFRA §7.0 lists them: no gap, at the cost of a card on file and one more account before anything runs.
**Approved by:** Mosko

### 2026-11-22 — No password manager; the operator secures secrets by their own method
**Decision:** A password manager is not a condition before real household data. The operator stores account recovery codes, the backup private key and the other operator secrets by a method of their own, which the project does not describe or check.
**Why:** The Principal declined the condition seceng proposed ("decline. I'll secure data by another method"). Recorded as accepted risk R-30 in SECURITY; INFRA says "your secret store".
**Alternatives considered:**
- Make it a third condition before real data (seceng's position, the lead's recommendation), satisfied by the macOS Passwords app.
**Approved by:** Mosko

### 2026-11-22 — `polyops` has password-free sudo; the SSH key is loaded for one hour at a time
**Decision:** The one operator account on a box runs `sudo` without a password. The operator's SSH key is loaded with `ssh-add -t 1h`, never stored in the Keychain.
**Why:** A sudo password stops only someone holding the key file and its passphrase but not the laptop session, and costs one more stored secret; the hour limit bounds what an unattended, unlocked Mac can reach. seceng concurred on condition of provision-check H15 (only `polyops` can log in, one sudoers line, no other account with a key). Accepted risk R-29.
**Alternatives considered:**
- A sudo password for `polyops`.
- The key's passphrase kept in the macOS Keychain (the lead's first advice, superseded).
**Approved by:** Mosko

### 2026-11-22 — DMARC aggregate reports stay off for now
**Decision:** The `_dmarc` record is pinned as `v=DMARC1; p=reject; sp=reject; adkim=s; aspf=r`, with no `rua` address. Forensic reports (`ruf`) are refused in any case, because they can carry sign-in links.
**Why:** The Principal chose to leave Cloudflare's DMARC Management off ("leave them off for now"). Forgeries are still rejected; what is lost is sight of forgery attempts and of our own mail failing its checks. Accepted risk R-31. Reversible by a one-line re-pin.
**Alternatives considered:**
- Turn on Cloudflare's free DMARC Management for a `rua` address (the architect's and seceng's recommendation).
**Approved by:** Mosko

### 2026-11-22 — POLY-97's real run: harden the real box, then delete it; the lead runs the Hetzner half
**Decision:** POLY-97's acceptance run created a real server, hardened and checked it in the same loop, and deleted the server, volume and firewall afterwards, with the API token removed the same day. The team-lead ran the Hetzner commands with the token already on the laptop; no teammate touched a credential. The live runs of the Backblaze and DNS operator tools were deferred to POLY-104.
**Why:** The dry run fakes disk encryption, package installs and services, the parts most likely to differ on a real box, so hardening it now finds those faults while the authors are on the code. Deleting it leaves nothing unwatched or billable and lets POLY-104 walk the runbook from an empty project. The Backblaze and DNS runs are not POLY-97 criteria and repeat nothing already set up by hand.
**Alternatives considered:**
- Leave hardening to POLY-104.
- Keep the server until the staging deploy (about 10 EUR a month, and a live token or a new one).
- The Principal runs every step by hand, as the ruling first had it.
- Run the Backblaze and DNS tools live in this loop (the architect's sequence).
**Approved by:** Mosko

### 2026-11-22 — `polycarpic-ops cli user reset-mfa` stays refused until its own review
**Decision:** POLY-98's `cli` pass-through accepts `user invite` only. `user reset-mfa` is refused by name, although `poly_operator` already holds EXECUTE on `app.reset_second_step` (POLY-89), so enabling it would widen no grant. It is enabled in a follow-up with seceng's review of the identity-check procedure, before prod is opened to a second person.
**Why:** A reset is the recovery path for a locked-out person and the takeover path for someone who holds only a password and can talk the operator round; its protection is the identity check, which has not been reviewed. Nothing is deployed and no user has a second step to lose, so refusing it costs nothing now. The refusal is not a technical barrier (the operator is root on the box); it keeps the command off the reviewed path until it is reviewed. The architect and seceng both recommended this.
**Alternatives considered:**
- Enable it in POLY-98, with seceng's review of the reset added to that loop.
**Approved by:** Mosko

### 2026-11-22 — One Resend key, written to both mail-sending services
**Decision:** `resend_api_key` is one key held in two files, one in `auth`'s secret directory and one in `worker`'s. provision-check H6, which fails any two secret files with equal content, is relaxed only for copies of the same secret name in the same project where compose declares each mount (POLY-98 ruling R4, seceng K6). Equal content under two names, or across prod and staging, still fails.
**Why:** Either key could send as `mail.polycarpic.com`, so two keys would not shrink what a thief can do; they would only let one service keep sending during a rotation, at the cost of a second secret kept by hand. A leak calls for stopping mail from both anyway. The architect and seceng both recommended this.
**Alternatives considered:**
- Two Resend keys, one per service, with H6 strict and a `--service` flag on `set-secret`.
**Approved by:** Mosko

### 2026-11-23 — `restore.sh --premigration --from-box`: the bucket cross-check stays optional
**Decision:** The laptop-side from-box restore is checked against root's recorded hash always, and against the bucket only when the read key is given; without it the restore prints `WARN` and continues (POLY-99 ruling R7, D1 option (a), as built). The always-required cross-check is moved to the box-side route back into prod (POLY-158), where it has no override.
**Why:** Root's record, which neither the backup container nor the uploader can write, already stops every attacker below root. The bucket cross-check adds protection only against root on the box (or `polyops`), who already holds the live database and every secret and can tamper before the upload, which the cross-check does not catch. The restore lands in a throwaway scratch on the laptop with no network. The point where a forged file would become real data is the copy back into prod, so the strict check belongs there. The architect and seceng had recommended requiring it here with a loud override; the lead changed its recommendation after re-reading seceng's attacker table.
**Alternatives considered:**
- Refuse without the read key unless `--skip-bucket-check` is given (the architect's and seceng's recommendation).
**Approved by:** Mosko

### 2026-11-23 — Decrypted pre-migration data may be streamed into a temporary scratch cluster on the box
**Decision:** For a bad-migration rollback, the laptop decrypts the pre-migration backup and streams it over ssh into a throwaway scratch cluster on the box (POLY-99 ruling D2 option (a); built in POLY-158). No plaintext file is written on the box. Conditions: the scratch is a separate cluster with no network; its files are in tmpfs while the data fits; "destroyed" means the container and its dedicated data directory are removed and the tool lists none left; `polycarpic-ops status` shows RED for one older than 24 hours; copy-back is data only as a non-superuser; the bucket cross-check is always required on this path.
**Why:** The rule of 2026-11-08 (no plaintext dump on the box) exists so that someone who captures the server finds no readable backup history. A temporary cluster holds nearly what the live database already holds, on the same encrypted volume, for the hours of the repair; left in place it would become what the rule forbids, hence the destruction and status conditions. A forged backup's code would run in a sealed container beside the live data rather than on the laptop, and reaches it only by also escaping the container; a forgery gets that far only if the backup program was already compromised or the attacker holds root. Laptop-only would need a second audited copy-back tool and puts the 60-minute recovery target at risk. The architect and seceng both recommended this.
**Alternatives considered:**
- Laptop only: nothing decrypted reaches the box, and a separate audited tool copies corrected rows back.
**Approved by:** Mosko

### 2026-11-23 — A daily off-box list-only bucket check is filed now and gates the first real household data
**Decision:** A scheduled GitHub job lists the backup bucket once a day with a key that holds `listFiles` only and pings the alert service (POLY-159). It is its own issue, not part of POLY-103, and must be in place before the first real household data. GitHub holding this key is an accepted exception to TB-12 under seceng's conditions: an environment secret used by one read-only workflow, no third-party action, and output of counts and pass or fail only.
**Why:** A compromised uploader, the internet-facing container, can report `verified` while sending nothing; root then deletes the spool copy and the alerts stay green until the monthly drill, so up to a month of backups could be missing. The key reads no content and cannot write or delete; stolen, it reveals when backups run, their sizes and the cluster's system id. The architect and seceng both recommended this.
**Alternatives considered:**
- Defer to POLY-103's alerting design.
**Approved by:** Mosko

### 2026-11-23 — The box's GitHub token reads public repositories only
**Decision:** `github_read_token` is a fine-grained token limited to public repositories, read-only, with no permissions (POLY-100 ruling §D1 option (b)). Classic tokens are refused by `set-secret`. Before the first staging deploy (POLY-104) it must be shown to download the staging digest artifact and to run `gh attestation verify`; if it cannot, the choice returns to the Principal and is never widened quietly.
**Why:** The box needs a token only because GitHub refuses the attestation check and the artifact download to anonymous callers and caps them at 60 requests an hour; everything it reads is public. The token sits in a root-only file, so its own reach is what matters if root on the box or the laptop is compromised. This scope reads nothing a stranger cannot, now or if the repository is later made private; a thief can only exhaust the hourly allowance and stall deploys. The architect and seceng both recommended it.
**Alternatives considered:**
- INFRA's earlier spec: this repository, `contents:read` and `packages:read`, which would read private code if the repository went private and may force a classic token for packages (unmeasured).
**Approved by:** Mosko

### 2026-11-23 — Staging never deploys the shared Caddy edge (strict)
**Decision:** Caddy's image, Caddyfile and `edge.yml` come only from a signed prod release, on every host, with no exception for a staging-only host (POLY-100 ruling §D2, strict). The Principal first chose the exception and reversed it the same day. The CI lint allowlists Caddyfile directives per block and in order (A12, S20), and each prod deploy after the first checks health through Caddy (A13). Before prod exists, Caddy is first brought up alone from a signed `edge-<n>` tag by an operator command, `edge-deploy <tag>` (the Principal chose "edge alone" over "prod first"): the `edge-<n>` and `v1.*` namespaces cannot stand in for each other, an edge tag starts only Caddy, the command refuses once prod has a release, and prod's first deploy takes Caddy over only from the same or a later commit (seceng S22-S25). Staging can be deployed first, since it needs no Caddy to start; the tag-signing key and `RELEASE_SIGNERS` are needed before staging is served, that is before `edge-deploy edge-1`.
**Why:** One Caddy decrypts all prod traffic. Staging deploys every `main` build with no signature, so staging-owned Caddy puts unsigned code on ports 80 and 443. The exception was meant to save one setup step before the first staging deploy; it needed five security conditions (S11, S15, S16, S17, A11), several of which failed open in the built code, and it still left a DNS check that is a glance at poll time, for one name, with no way to revoke a certificate already issued, and a destructive wipe never run live. The lead's first description of the exception to the Principal overstated the safety net: health catches a Caddy that will not start, not one that starts and is configured wrongly; nothing on the box stops that under any option. seceng and the lead changed their recommendation to strict.
**Alternatives considered:**
- The exception: staging owns Caddy on a host with no prod, guarded by DNS checks and a wipe at prod's first deploy.
- Caddy follows staging always, which bypasses the signed-tag gate.
- Prod first: prod accepts a pre-GA tag and is installed before staging, which needs prod's database and secrets on the box early, leaves prod's first install unrehearsed and widens what prod will run (`v1.0.0` is the GA tag, so either shape needs a signed pre-GA tag).
**Approved by:** Mosko

### 2026-11-23 — The box's compose guard policy ships only by `install.sh`
**Decision:** The compose guard and its allowlist (`infra/deploy/compose-allow.json`) are installed tooling, never read from a release (POLY-100 ruling §D3 option (a)). A release that needs a wider policy is refused and quarantined until the operator runs `infra/ops/install.sh` from a reviewed checkout; the next poll then re-checks it in full with nothing to clear. By the Principal's requirement, the refusal's alert, log and status carry the exact commands, review first and install second, built only from installed and verified values.
**Why:** Staging has no human gate after a merge and shares the box with prod, so a release judging itself would let any `main` merge widen the policy and mount host paths in the same change. The cost is one laptop command on releases that change mounts, services, networks or pinned settings. The architect and seceng both recommended it.
**Alternatives considered:**
- The release carries its own policy, checked by the installed code.
**Approved by:** Mosko

### 2026-11-24 — One real end-to-end deploy test in CI, on a narrow trigger, with its rollback case
**Decision:** POLY-100 adds T-real: one real `first-deploy staging` as the last step of CI's `image` job, as real root, with the real operator tool, Docker, Compose and the job's own images; only GitHub is faked. It includes the rollback case (a release whose web never answers is rolled back and quarantined). It runs only on changes that can break a deploy (the Dockerfile, `infra/`, the config package's settings contract, the migrations and the app's startup code), not on every `apps/` or `packages/` change.
**Why:** Three times in this loop the deploy passed every test and a green CI run and could not have deployed on a real box, each for a different cause (the bundle a real image ships, a Compose option that does not exist, release directories the render user cannot read). Each was found by seceng reading the code, a review round at a time, because every test checked a piece against a stand-in that agreed with the code. The architect and seceng both recommended the test. The narrow trigger is the Principal's condition: ordinary feature PRs must not pay for it. Estimated cost, unmeasured: about 250 lines and 2.5 to 4 minutes of the image job on the PRs that run it. It does not cover the timers, real GitHub or a prod deploy, and does not replace POLY-104.
**Alternatives considered:**
- Fix the review findings only and rely on a further review and the first staging deploy.
- Run it on every `apps/` or `packages/` change, as first ruled.
- Without the rollback case, saving about two minutes on those PRs.
- A follow-up issue, which would merge the deploy code with no test that it can deploy.
**Approved by:** Mosko

### 2026-11-24 — POLY-100's third build review is limited; lesser findings go to one follow-up issue
**Decision:** seceng's third review of POLY-100's build covers only what changed since its second review, plus the end-to-end deploy test. It holds the PR only for a fault that lets an unverified release run, bypasses the compose guard, loses or exposes data, or leaves a bad release running. Every other finding is recorded on POLY-160 (Deploy follow-ups), which must be done before the first staging deploy (POLY-104).
**Why:** The first review found sixteen faults and the second eight more, some introduced by fixing the first; nothing bounded a third, and the loop had passed twice its estimated cost. Nothing is deployed anywhere, so a lesser fault merged now sits in code, not on a running box, and POLY-104 cannot start until the follow-up is done. The Principal: "lets limit and move on. tackle the rest in another issue."
**Alternatives considered:**
- Keep fixing every finding before the merge, with no bound on rounds.
**Approved by:** Mosko

### 2026-11-24 — The Compose plugin is pinned to one exact version; two gates before real data
**Decision:** The box runs exactly one version of the Docker Compose plugin (5.7.1), held, installed by `provision.sh`; CI uses the same version (POLY-100 ruling G10, S40). Only that plugin is held: the Docker engine and container runtime stay free to update. Two conditions must be met before any real household data is on a box, both on POLY-160: an automatic PR when a new Compose version is released, which the end-to-end deploy test then proves; and confirmation, measured on a real box, that automatic security updates cover Docker's own repository for the engine and runtime.
**Why:** The compose guard depends on Compose's exact output, and on 2026-11-24 two Compose versions were found to render the same files differently, one of them refusing every release; unpinned, a box would run a version nobody tested, changing whenever Docker publishes one. The cost is that a security fix to the Compose plugin waits for a PR and the operator's install step. Compose reads a release's own files only as an unprivileged user with no network; as root it reads only the file the guard already judged. The Principal raised the exposure, said the implications were not fully clear to them, and chose this option to keep the work moving; it can be revisited, and seceng has not yet assessed the alternative below in writing.
**Alternatives considered:**
- Pin the minor version only and let patch releases install automatically; a patch that changes Compose's output would stop deploys with an alert and no quarantine (not assessed by seceng).
- No pin (today's `provision.sh`): the newest Compose, whatever it is.
**Approved by:** Mosko

### 2026-11-24 — A minimal health listener now; the real web server split out of POLY-88
**Decision:** POLY-100 adds a minimal public listener to the `web` service (option A): `GET /api/v1/health` on 3000 from the existing health handler, and a fixed 404 for everything else, under seceng's conditions (exact method and path; no body, cookie or echoed header; no URL logged; header, time and connection limits; the status page stays on loopback; a test forbids any other route; the real server replaces it and never runs beside it). The production web server and image build are split out of POLY-88 into POLY-161, which the first staging deploy (POLY-104) now waits on.
**Why:** The end-to-end deploy test reached the health window and showed the release image serves no web app at all, so every deploy would end rollback-unhealthy and POLY-104 could never reach healthy. Without a health answer the test could prove only the unhealthy path; the healthy path, rollback and quarantine would merge unproven on real Docker, where the test has found faults every stand-in missed. The listener exposes one bit (database and schema fine, or not), at most one database check per five seconds. Under this option "healthy" does not mean a page is served, hence the split. The architect and seceng both recommended it.
**Alternatives considered:**
- Merge without it and prove only the unhealthy path (option B).
- A stand-in image for the test, or pointing the health rule at the internal status page (neither recommended).
**Approved by:** Mosko

### 2026-11-24 — POLY-100's scope is closed; the end-to-end deploy test is finished in POLY-162
**Decision:** No more scope enters POLY-100. It lands what is built and tested: the deploy, the fixes for both security reviews, and the three fixes the end-to-end test found (G10 the pinned Compose version, G11 the fixed working directory and no `.env`, G12 the first-deploy role check). Moved to POLY-162: the health listener (G15, ruled, not built), creating the database (G13) and the service commands (G14), both built without tests, and getting the end-to-end test (T-real) to pass. In POLY-100 T-real's files stay and its CI step is switched off; POLY-162 switches it on. POLY-104 waits on POLY-162, POLY-160 and POLY-161. This replaces, for POLY-100, the decisions of the same day that T-real and the health listener land in it.
**Why:** The loop had passed three times its estimated cost and kept growing as the end-to-end test found faults outside the deploy code (no health answer in the image, no database created, the worker's command). The Principal: "no more scope creep on this issue. it's already gone too far." What is accepted: the deploy code merges without ever having completed a real deploy, and it is known that today it cannot; nothing is deployed anywhere, and nothing can be until POLY-162 is done.
**Alternatives considered:**
- Keep going in POLY-100 until T-real passes.
**Approved by:** Mosko

### 2026-11-24 — seceng's blocking finding H1 is accepted into POLY-160; POLY-100 merges with it open
**Decision:** POLY-100's PR goes ahead although seceng's limited third review failed it on one finding in a class the Principal had set to hold the PR. H1: after an interrupted deploy, a Compose-version mismatch or a missing token makes the next run refuse before it restores, so the new release, which passed verification and the compose guard but was never shown healthy, keeps running (alert red); Ctrl-C in a hand run clears the `interrupted` mark, and `edge-deploy` has no poll to recover. H1 is a gate on POLY-160, which the first staging deploy (POLY-104) waits on. seceng's verdict is PASS WITH FOLLOW-UPS on that basis; the architect's verdict names the class as accepted, not met, and ARCH says so.
**Why:** It takes two faults together, on a box with a release running, and no box has one; nothing can be deployed until POLY-160 is done. Fixing it in POLY-100 would have cost a further round on an issue the Principal had closed to new work. The architect and seceng leaned to fixing it in the PR as small; the lead first recommended accepting it, then leaned to the fix; the Principal chose to accept it.
**Alternatives considered:**
- Fix H1 in POLY-100 (recovery first, the mark kept), about an hour and one more CI run.
**Approved by:** Mosko

### 2026-11-24 — POLY-162: the end-to-end deploy test runs in its own CI job; loop decisions taken by the lead
**Decision:** The end-to-end deploy test (T-real) runs in a CI job of its own, `deploy-real` (15-minute limit, builds its own images, the conditions of POLY-100's ruling unchanged: read-only permissions, no token, an undo that always runs). Its kept log is uploaded only after a sweep step that always runs and succeeds; a hit fails the run and publishes nothing (seceng's ruling B9, `process/cairn/reviews/POLY-162/build-review.md`). The Principal delegated the loop's decisions to the lead for this feature and asked for them in the closing summary; the others taken were: no new ruling stage (the design was ruled and security-reviewed in POLY-100); the architect's ten checklist items and seceng's five fixes were fixed in the loop except the weak assertions on the stand-in health listener, which go to POLY-161 with the file; five secret-scanner fingerprints for test fixtures were reviewed by seceng and added to `.gitleaksignore`; the environment-variable gap in the compose guard (seceng U1) goes to POLY-160 as a gate before the first prod deploy.
**Why:** With the test as the last step of `image`, the slowest `image` job measured (737 s) plus the test's step (295 s on CI) is 1,032 s, over the 1,020 s cap ruled in POLY-100, and most of the test is fixed waiting time. Measured after the move: `deploy-real` 419 s and 436 s of 900, `image` 602 s and 585 s of 1,200 (runs 45507656076, 45509710782). A change to the workflow, the trigger list or the ops tooling alone now starts `deploy-real` and no longer starts `image`.
**Alternatives considered:**
- Keep the test in `image` and wait for more CI timings before moving it.
- Defer the checklist items to POLY-160 and merge on the first green run.
**Approved by:** team-lead, under the Principal's delegation of 2026-11-24 ("If there are decisions to be made, I trust your judgement"); open to reversal.

### 2026-11-25 — POLY-161: the release image serves the web app; four exposure and risk items accepted; loop decisions taken by the lead
**Decision:** The Principal delegated POLY-161's decisions to the lead on 2026-11-25 ("authorization to go with your recommendation for any decision point") and asked for them in the closing summary; every item here is open to reversal. Records: `process/cairn/reviews/POLY-161/ruling.md`, `ruling-review.md` (P1 to P4), `build-review.md`, `verdict.md`.
- **P1, exposure.** On prod anyone on the internet reaches the sign-in, sign-up, reset, second-step and cancel pages, the static files and health; on staging only the allowlist with basic auth. Accepted: it is the issue's purpose.
- **P2, loss of service.** Anyone who reaches prod can fill web's 512 connections or the database pool, by fast requests or by slow connections (measured: a slow reader held a socket 160 s against web's 60 s timeout); health goes red and a deploy in its window rolls back. No disclosure. Accepted for this loop, which deploys nothing; **prod is not opened to the internet before POLY-163** (edge limits at Caddy: rate, a stricter bucket for handle cookies, read and write timeouts, a per-address connection cap).
- **P3, build tools shape shipped code.** Vite and the Svelte compiler run at build and write the code that handles sessions. Accepted: a built Svelte app cannot ship otherwise. The build stage has no network, and that may not be dropped without a new decision by the Principal; the bundle's package list is compared with a committed list.
- **P4, the zone check (C-76).** Start is refused only when two public resolvers both answer NXDOMAIN; a forger on the box's network path can keep web down at its next start and gain nothing else; each start tells two DNS operators the domain and the box's address. Accepted.
- **Also decided:** the open redirect in `safeNext` is fixed in this loop as a blocker; a real sign-in and a signed-in page join the end-to-end deploy test; `main.ts` imports the build through one alias under one exact exemption in the layer guard, with no lint exemption; the `db` CI job also runs on web source changes; the 60-second cap on web's unit tests stays and real-timer tests moved to the db tier; the missing pool error listener (a database restart takes web, auth and the worker down until compose restarts them) goes to POLY-160 as a gate before the first staging deploy.
**Why:** The issue exists to serve the app, so P1 is its purpose. P2 was offered as "accept for the milestone" by both reviewers; a dedicated issue that prod waits on costs this loop nothing and removes the reliance on memory. P3 has no alternative. For P4, one wrong or filtering resolver stopping every start is the greater harm.
**Alternatives considered:**
- A rate limiter inside this loop (a compiled-in Caddy module, its own security review).
- One resolver for the zone check, so a single answer refuses a start.
- Fixing the pool error listener here, which widens the loop to the shared database package and a backend builder.
**Approved by:** team-lead, under the Principal's delegation of 2026-11-25; open to reversal.

### 2026-11-25 — POLY-M1 is regrouped: it ends at staging; POLY-M6 Production readiness; two earlier decisions amended
**Decision:** POLY-M1 keeps only the issues its definition of done needs (11 open at the regroup, from 27): POLY-160 (staging gates), 101, 104, 105, 106, 88, 90, 91, 129, 133, 134. A new milestone, POLY-M6 Production readiness, holds every condition on opening prod and on real household data (POLY-163, 157, 158, 159, 103, 156, 155, 135, 165); it ends prod-ready and deploys nothing, because prod accepts only a `v1.*` tag and no real data is loaded before the restore drill (2026-11-06). The first prod deploy is POLY-164, in POLY-1.0, blocked by all of POLY-M6 and by POLY-106. Moved: POLY-93 (cap table), 144, 154 and 139 to POLY-1.0; POLY-94 to POLY-1.1; POLY-92 to POLY-1.2; POLY-131 and 143 to POLY-D. **Two recorded decisions are amended.** (1) 2026-11-24, "every other finding is recorded on POLY-160, which must be done before the first staging deploy": POLY-160 now holds only what can hurt staging (H1, the pool error listener, H2, H4, H5, the two path fixes, INFRA §4.4 to §4.6); its prod and real-data gates are POLY-165 in POLY-M6, which blocks POLY-164. (2) 2026-11-19, the per-entity second-step lock "built later, in the database" and placed in POLY-91: it is still designed in POLY-91's ruling as one mechanism with the held raise, and is built in POLY-166 (POLY-M2), which blocks POLY-110 and POLY-144; POLY-150's redirect stays until then. **Filing rule:** a follow-up is filed in the milestone whose gate it serves, never in the milestone of the loop that found it; a milestone takes a new issue only if its definition of done cannot be met without it. **Targets:** staging healthy 2026-11-29; POLY-104 closed about 2026-12-02; POLY-M1 closed 2026-12-05; POLY-M6 ready 2026-12-13. They are estimates, recorded in the milestone files.
**Why:** POLY-M1 was planned with about 29 features and had gained 33, nearly all follow-ups filed where they were found; 16 of its 27 open issues served a gate later than staging. The Principal asked for an audit and completion targets. Staging holds test data behind an allowlist, and prod cannot be reached before POLY-1.0, so the deferred items wait behind a gate that cannot be passed without them.
**Alternatives considered:**
- Keep Production readiness inside POLY-M1 (close about 2026-12-13 with POLY-M2 waiting behind it).
- Leave POLY-M1 as it was and only add targets (about 2026-12-16 at the measured pace, with the scope still growing).
- Open prod before GA on a pre-GA tag (the architect's note; not proposed).
**Approved by:** Mosko (the regroup, 2026-11-25: "go ahead with option 1"; the POLY-160 split: "split is approved"; the lock: "approved"). The architect and the product-manager reviewed the moves.


### 2026-11-25 — POLY-160: a release never shown healthy is stopped; one residue accepted for staging; loop decisions taken by the lead
**Decision:** The Principal delegated POLY-160's decisions and its merge to the lead on 2026-11-25 ("you are authorized to go with your recommendations to close out the Issue and merge upon completion") and asked for them in the closing summary; every item here is open to reversal. Records: `process/cairn/reviews/POLY-160/` (`ruling.md`, `ruling-review.md`, `build-review.md`, `gate.md`, `red-run.md`, `verdict.md`).
- **Stopped, not left running.** When an interrupted deploy cannot be put back (the restore of the old release fails, or there is no old release because it was a first deploy), the never-healthy release's `web`, `auth` and `worker` are stopped; Postgres stays up. On edge the candidate's Caddy is stopped the same way. The project is then down, RED, until a good deploy or the operator acts.
- **A way out of a failed recovery.** After a recovery that could not restore, a new candidate with a different digest may still deploy through every usual check, so a project with no `previous` (staging's second deploy) is not stuck.
- **Accepted for staging: a hand-run deploy cut by power, a kill or a dropped session.** `first-deploy` and `edge-deploy` have no timer behind them, so after such a cut the never-healthy release keeps running, also after a reboot, until the operator runs the command again. `status` shows RED. Ctrl-C, a dropped session (SIGHUP) and SIGTERM try the stop on their way out; what is accepted is what no handler can reach, a hard kill or a power cut. No one outside the box can cause it: it takes an interruption while the operator is at the keyboard. **Not accepted for prod:** whether a boot-time recovery covers these two commands is decided on POLY-165, before the first prod deploy.
- **Also decided (ruling §L):** a refusal after `up` that the box caused holds the release, lifted when another ops bundle is installed and never touching another digest (the alternative is `up` and rollback every five minutes); a `check-config` that times out (120 s) is retried without a ban; `status` gains a RED line for an interrupted hand-run deploy; the Postgres restart test runs inside the end-to-end deploy test, the only place auth and the worker run for real; that test is measured against its own job's 15 minutes. On prod the unlimited `check-config` retry would make a backup set every poll: that is on POLY-165.
- **Taken from the reviews:** all 13 changes of seceng's ruling review, the 2 of its delta read, the full-disk rule (a restore never starts saved files whose environment differs from the box's now) and all 7 of its build review, three of them product faults (a junk mark retrying the cut release; an interrupt after a first deploy's commit stopping the healthy release; `docker stop --time`, deprecated). The final alert shows the worst state: `not-stopped`, else `current-quarantined`, else `rollback-unhealthy`.
- **Left for POLY-165, before the first prod deploy, on seceng's ruling that none blocks staging:** the alert name on Ctrl-C when a stop could not be shown; ten named tests and seven mutants of code that reads right, on paths that fail closed or that only root reaches. Three first-box checks are on POLY-104.
**Why:** The Principal's gate on H1 is that a release never shown healthy must not stay running; down is the fail-closed side and needs no accepted risk. Staging holds test data behind an allowlist, and the two hand-run commands are run with the operator watching, so the residue is accepted there and put before the Principal for prod.
**Alternatives considered:**
- Leave the never-healthy release running with a red alert when the restore fails (an accepted risk; seceng asked for an approver).
- A boot-time recovery unit for `first-deploy` and `edge-deploy` in this loop (a new systemd unit with its own ruling and tests, ahead of a staging box that does not exist yet).
- Keep the mark blocking every deploy until `rollback`, which has nothing to roll back to on staging's second deploy.
**Approved by:** team-lead, under the Principal's delegation of 2026-11-25; open to reversal.

### 2026-11-25 — POLY-101: the auth row is named and proved, not rebuilt; a based manual run is red; one older residue put to the Principal
**Decision:** The Principal gave POLY-101 the same delegation as POLY-160 on 2026-11-25 ("start poly 101, same authorization as 160"); every item here is open to reversal. Records: `process/cairn/reviews/POLY-101/` (`ruling.md`, `ruling-review.md`, `red-run.md`, `gate.md`, `build-review.md`, `verdict.md`).
- **No new job.** The route-policy and routing-pool tests already ran in `db`, under the required `app` check, for every path a BetterAuth bump can take. The loop adds a named, unconditional lint step for the adapter rule and `infra/ci/auth-row.mjs`, which is red when a named test was skipped, missing, marked expected-to-fail or below its measured floor.
- **A manual run with a `base` range is red at `app`.** It could otherwise skip most jobs and report a passing `app` on a head sha. No documented use of that run mode was found.
- **Taken from seceng:** all 12 conditions on the ruling, its 3 changes, and build follow-ups F1 to F3 in this loop (they were small and closed gaps in the proof). seceng reproduced five of qa's reds itself.
- **Not built, stated as residue (ruling condition 11, with build follow-up F4):** a pull request runs its own workflow, scripts and tests, so one commit can change the code and disarm the gate; a bracket or alias form of the expected-to-fail mark is the same class. Reach: anyone who can push a branch and merge, with no review required, which today is the Principal and any session holding his token. Stronger option: required code-owner review on `.github/`, `infra/ci/`, `tests/ci/` and the three row files; cost: a second GitHub identity, since an author cannot approve their own pull request. Not accepted as closed: it is older than this loop, covers every gate, and is the Principal's call; filed on POLY-135.
- **Not proved:** a real newer BetterAuth was not installed; a real bump trips other pins too and could not isolate this row. The standing proof is the control with a synthetic plugin on the pinned version.
**Alternatives considered:**
- A separate `auth` job with its own filter key (more to keep in step with the `db` areas, and nothing it would run that `db` and `lint` do not).
- Detect "BetterAuth changed" by parsing manifests (misses transitive packages; path matching does not).
- Leave F1 to F3 as follow-ups (three small tests; cheaper now than a second loop).
**Approved by:** team-lead, under the Principal's delegation of 2026-11-25; open to reversal.

### 2026-11-26 — POLY-104: first staging box; decisions taken on the real deploy
**Decision:** The Principal delegated POLY-104 on 2026-11-25 ("approved to go with your rec's. drive to completion and merge"); every item here is open to reversal. Records: `process/cairn/reviews/POLY-104/` (`staging-deploy.md`, `red-run.md`, `security-review.md`).
- **Host key accepted as first seen, staging box only.** The runbook's console comparison could not be done (no boot-log scrollback), and the alternative offered needed a root password reset. Reach: an attacker already on the network path at the first connection could have stood in for the box. A working method is required before the prod box (OQ-INFRA-12, POLY-165).
- **Staging is IPv4-only, with no AAAA record.** The code binds one IPv4 address; an AAAA would break Let's Encrypt HTTP-01 and IPv6 clients. The acceptance line reads "22, 80, 443 on IPv4; 22 only on IPv6". IPv6 service needs its own ruling (OQ-INFRA-13).
- **Caddy ships from a signed `edge-<n>` tag, not from a first prod release.** Prod is not due before v1.0 and staging cannot be served without Caddy.
- **The release-signing key is separate, passphrase-protected and never loaded in the agent.** The Principal signs each tag by hand, so no session on the machine can sign a release.
- **`credential_keyring` on staging is a hand-made random placeholder.** The runbook's `init-keyring` was never built; staging never reads the file. The real command must exist before prod.
- **`gh` is installed from the release tarball with pinned sha256 values for the tarball and the binary** (seceng ruling). An apt repository would let whoever holds its signing key put any version on the box as root.
- **Caddy is built with no file capability** (seceng ruling), instead of adding NET_BIND_SERVICE back in `edge.yml`. The hardening stays as strict; the guard still accepts no capability on the one internet-facing service.
- **Two PRs for one issue.** The edge is released only from `main`, so the Caddy fix has to merge before the front door can be deployed and scanned. PR 1 carries the fixes and leaves the issue open; PR 2 carries the box record after `edge-2` and closes it.
- **Fixed in this loop rather than deferred:** the drill's fail-open check, install.sh's exit code and checkout, staging secret groups, the symlink refusals, provision-check's staging database row.
- **Not done here:** CI's deploy test still builds its own secrets layout and fakes `gh`, so the box ran the first real attestation check; the public CAA answer is wider than the pinned set while Cloudflare's Universal SSL is on (OQ-INFRA-14).
**Alternatives considered:**
- Rebuild the box to redo the host-key check (cost: a second provisioning run for a staging box holding no real data).
- Give staging an AAAA and bind IPv6 now (a design change with its own guard and firewall rules).
- `cap_add: [NET_BIND_SERVICE]` (loosens the policy for every later edge release).
- Hold everything for a single PR (impossible: the fix cannot reach the box from a branch).
**Approved by:** the Principal for the host-key acceptance ("accept it", 2026-11-25); team-lead for the rest, under the Principal's delegation of 2026-11-25; open to reversal.

### 2026-11-26 — POLY-104: the front door on the real box; what PR 2 decided
**Decision:** Taken under the Principal's delegation of 2026-11-25; every item is open to reversal. Records: `process/cairn/reviews/POLY-104/` (`staging-deploy.md`, `security-review.md`, `verdict.md`).
- **The IPv6 port scan was run from a temporary Hetzner server, not from a home or mobile line.** Two runs from a phone hotspot lost IPv6 part-way and were thrown out as invalid. The Principal approved the server and made a token for it ("go with the server", 2026-11-26); the server, its throwaway SSH key and the token were deleted after. The scanner sat inside Hetzner's network; the record says so.
- **The Ctrl-C test of `edge-deploy` was sent by a script through a real terminal session**, not by hand: the lead's SSH session is not interactive. One interrupt, then the rerun recovered.
- **Nothing found on `edge-2` was fixed in this loop.** Each needs a new signed edge release or is a design question: the HTTP/3 advert on Caddy's container port, no command that applies a changed staging allow address to a running Caddy, no Caddy log line for an upstream failure, the worker's "schema behind" message for an unreachable database. All are on POLY-165.
- **Left to the Principal, on POLY-165:** the unverified host key before prod shares the box; IPv4-only or IPv6 for prod's web ports; whether a deploy may recreate Postgres each time (seceng: no security objection); where the first-run backup measurements run, since only prod has a backup service and POLY-105 gates the first prod deploy; the public CAA answer; recovery for a lost release key.
- **One acceptance line closes part-deferred.** OQ-INFRA-8 is answered for the staging steps only and OQ-INFRA-9 not at all (staging has no heartbeat); INFRA names the issue that carries each rest.
**Alternatives considered:**
- A third hotspot run in chunks (75 minutes or more of tethering, no UDP scan).
- A further `edge-3` in this loop for the HTTP/3 line (another build, signature and deploy for an advert of a closed port).
- Hold the issue open until OQ-INFRA-8 is answered in full (it cannot be before prod, the home box and the Vercel topology exist).
**Approved by:** the Principal for the scan server and its token; team-lead for the rest, under the Principal's delegation of 2026-11-25; open to reversal.

### 2026-11-27 — Before prod: the Principal's six decisions from the staging deploy
**Decision:** The six questions POLY-104 left to the Principal, each put with its mechanism, the attacker's reach, the options and the lead's recommendation. The work is on POLY-165 unless named otherwise.
- **Host key (F1): the box is rebuilt before prod, with the host key checked at first boot,** before the first connection. Checking the present key afterwards was not chosen as the answer: an attacker who had root on the first day could have replaced the key, so the box cannot vouch for itself. A method for the first-boot check is built first, and puts no private key where containers can read it (C-71).
- **IPv6 (F7): prod is IPv4-only, and the Cloud Firewall admits nothing over IPv6,** ports 80, 443 and 22. The home line has no IPv6, so SSH over IPv6 serves no one we know. seceng confirms the port 22 part in the POLY-165 loop, as it was not in the POLY-104 ruling.
- **Postgres at deploy (F25b): accepted.** Every deploy recreates Postgres, prod included; INFRA §4.6 states it. The fresh image is how Debian fixes reach the database (C-83).
- **Backup measurements (F17): the order becomes first prod deploy with no real data, then POLY-105, then the restore drill (POLY-116), then real household data.** POLY-105 no longer blocks POLY-106 and is blocked by POLY-164. devops says whether the checks that need only the bucket (the lock, the key's capabilities, the refused deletes) can run before the prod deploy.
- **CAA (F14): Universal SSL is turned off in Cloudflare** (the Principal, 2026-11-27). Measured after: the public answer from three resolvers and the zone's name server is the three pinned records. `dns-check.py` reading the public answer stays owed. Narrowing to Let's Encrypt alone with the account address follows after the rebuild, since the ACME account lives on the box.
- **Lost release-signing key: a written re-enrolment procedure, rehearsed once,** at the rebuild. One signing key remains. The procedure also serves a stolen key, and states whether a release signed by a retired key can still be rolled back to.
**Why:** Prod shares the box and will hold household financial data. Each choice is the smaller surface or the complete answer where the cost was time and not money, and the box is still empty.
**Alternatives considered:**
- Host key: verify the present key through the Hetzner console only; accept for prod.
- IPv6: keep port 22 open over IPv6; serve prod over IPv6 (container networking, address rules and limits by block, a second outside scan).
- Postgres: keep the running image when its inputs are unchanged (pipeline work, and fixes arrive later).
- Backup: give staging a backup service for the measurement (a build loop, a second bucket and keys; prod's own first run is still measured).
- CAA: leave Universal SSL on (not accepted by seceng).
- Signing key: a second enrolled key offline, or on a hardware token.
**Approved by:** the Principal, 2026-11-27.

### 2026-11-27 — POLY-167: the build's red scan fixed by upgrading at build, and the pull request now scans the tools image
**Decision:** The tools image applies Debian updates in its final stage and its base moves to the registry's current digest; pull-request CI builds and scans it with the same script as the `main` build; two static tests keep every shipped Dockerfile under the apt rules and keep the two workflows' scan sets equal. The Renovate check that has never been green is not fixed here: it is a before-prod criterion on POLY-165.
**Why:** The `main` build failed on CVE-2025-6020 in the tools image after a docs merge. The current official digest still carried the old libpam, so a pin bump alone stayed red; only the tools image was never scanned before a merge, so the failure could only appear on `main`. The CVE is not reachable in this image (seceng-167); the gate stays as it is.
**Alternatives considered:**
- Bump the digest only (measured red).
- Add the tools image to `renovate.json` now (the check is red every week, so it adds no signal until it is fixed).
- Waive the finding as unreachable (the gate would then rest on a claim about today's entrypoint).
**Approved by:** seceng-167 for the ruling (R1 to R4b); team-lead for the scope, including adding the pull-request scan and rewording two acceptance lines, under the Principal's instruction of 2026-11-27 to fix the build.

### 2026-11-27 — POLY-90: a sign-in with no invitation token claims viewer rows only (SECURITY R-23 tightened)
**Decision:** A claim that arrives without the invitation token (the provider callback, the magic-link verify) seats viewer rows only; a manager or owner invitation needs the token on every path. It is a condition on POLY-129, which is the first issue that lets an owner issue manager or owner invitations, and seceng rewrites R-23's mitigation to say so. Not decided here: existing-user acceptance (token plus consent), which stays a POLY-129 condition as already filed, and anything about R-22 beyond what POLY-90's ruling carries.
**Why:** R-23 names an attacker who controls the invited address at the identity provider. Its written mitigation (a manager or owner invitation seats only after a second step is enrolled) does not stop that attacker, who enrols a second step of their own and is seated as owner (seceng-90, `process/cairn/reviews/POLY-90/seceng-conditions.md` §7 @ 2fffea15). Nothing is exposed today: the only issuer is the operator CLI, viewer-only.
**Alternatives considered:**
- Leave R-23 as written (the mitigation does not meet the threat it names).
- Require the token for every role (a viewer who signs in with Google would have to come through the emailed link too; the viewer row gives read access only).
**Cost:** an invited manager or owner signs up through the emailed link, by password, or by a provider once the callback carries the token.
**Approved by:** team-lead under the Principal's delegation for POLY-90 (2026-11-27), on seceng-90's recommendation; reported in the loop's closing summary.

### 2026-11-27 — POLY-90: the lead's answers to the ruling's three items
**Decision:** (L1) The token rule for manager and owner invitations is the entry above; it stays a condition on POLY-129, the issue that first lets an owner issue those invitations. POLY-129's own ruling may move the build of it to a POLY-1.0 issue that blocks the first prod deploy (POLY-164) only if POLY-129 ships no owner-issued manager or owner invitation without it. (L2) The founder invariant, the self-Person rule and the set-once rule on `issued_via` carry no superuser exemption. (L3) The tombstone criterion on POLY-90 is re-worded to "The founder invariant refuses a tombstone-shaped removal while the user founds a multi-owner entity (R8)"; the explicit early refusal in the account-deletion path is a condition on POLY-115. Not decided here: anything in the request flow (POLY-112) or the held raise (POLY-91).
**Why:** (L1) the architect proposed filing the rule against prod only, since staging has no outside users; the exposure opens with the feature, so the condition sits with the feature. (L2) a rule that holds for every role is one nobody has to remember to re-arm; the cost is a restore that loads entity and membership in one transaction or with triggers disabled (noted to POLY-116) and fixtures that never seat a founder-less state. (L3) no code deletes an account yet, so a "tombstone check" has nothing to attach to; the architect and seceng-90 reached this independently.
**Approved by:** team-lead under the Principal's delegation for POLY-90 (2026-11-27), on the architect's recommendations (ruling `process/cairn/reviews/POLY-90/ruling.md` @ bef08baf, "For the lead"); reported in the loop's closing summary.

### 2026-11-28 — Every new claim of an invitation needs its token (replaces the viewer-only rule of 2026-11-27)
**Decision:** No invitation is attached to an account without its token, on any path and for any role: sign-up by password, the Google and GitHub callbacks, and the magic-link verify. The token is needed once, when the invitation is claimed; after that the person signs in by any method. A first sign-up may still use a provider: the emailed link carries the token and the flow carries it through the redirect. A sign-in for an invited address that arrives with no token creates nothing and shows the invite-only message, with a way to enter the code by hand. This replaces the first POLY-90 entry of 2026-11-27 (a token-less claim seats viewer rows only). It is a condition on POLY-88 (the provider paths, not yet built) and on POLY-129 (owner-issued invitations and existing-user acceptance), and it covers the magic-link path that exists today. Not decided here: the residue that anyone who reads the invited mailbox or is forwarded the link holds the token (SECURITY R-22, unchanged).
**Why:** The sign-up definers take the token as optional today (`$1 IS NULL OR i.token_hash = $1`), so an invitation is claimed by email match alone and whoever controls the address at the identity provider can claim it (SECURITY R-23). The viewer-only rule left that open for viewers, and in this product a viewer reads a household's finances. One rule for every role is simpler to build and test than two, and POLY-88 can carry the token from its first build.
**Alternatives considered:**
- The viewer-only rule of 2026-11-27 (leaves read access to whoever controls the address; two rules).
- Leave the token optional (R-23's mitigation does not meet the threat it names).
**Cost:** carrying the token through the provider redirect and the magic-link flow; an invitee who goes straight to the sign-in page has to find the email or enter the code.
**Approved by:** the Principal, 2026-11-28 (their proposal, in session).

### 2026-11-28 — POLY-88: no provider tokens are stored; a link or unlink is mailed to the account
**Decision:** (O10) The sign-in service stores no Google or GitHub access token, refresh token or ID token; acceptance criterion 4 on POLY-88 is re-worded from "stored encrypted" to "not persisted", and the ruling amends it in place. (O7) Linking a provider to an account, and unlinking one, each send a notice to the account's address, as method, backup-code and password changes already do. Not decided here: anything that would call a provider's API after sign-in (none exists), and unlinking rules beyond what the ruling carries.
**Why:** (O10) nothing in the product calls Google or GitHub after the sign-in completes, so a stored token is only something to steal; storing none removes the key handling that encryption would need and costs the user nothing. (O7) a linked provider keeps working after a password reset, so the owner of the account has to hear about a link they did not make. Both are seceng-88's recommendations (`process/cairn/reviews/POLY-88/seceng-conditions.md` @ d9615158, "For the lead").
**Alternatives considered:**
- Store the tokens encrypted, as the criterion was written (a key to manage and rotate for data nothing reads).
- No notice on link and unlink (a silent second way into the account).
**Approved by:** team-lead under the Principal's delegation for POLY-88 (2026-11-28), on seceng-88's recommendations; reported in the loop's closing summary.

### 2026-11-28 — POLY-88: four calls on the sign-in and sign-up pages
**Decision:** (1) `/sign-in` and `/sign-up` are built to DESIGN in this loop (the split Login layout, the invitation-first Sign up, flow 5.15's states); the placeholder pages go. (2) Password sign-up keeps its Name field and DESIGN gains it; a provider sign-up takes the name the provider gives. (3) The held-invitation line reads "Valid invite · from your invitation link" with no names in this loop, and no endpoint turns a token into an inviter and an entity; that endpoint is a condition on POLY-129, where an invitation first names an entity, with seceng at its ruling. (4) Password length: DESIGN says 12 and the page enforces 8; seceng-88 rules the number and whether the server enforces it in this loop, and the ruling carries the answer. Not decided here: Settings link and unlink screens, which follow the architect's scope answer.
**Why:** (1) the provider buttons need a real page, and a page built before its design is the fault this project already paid for once (POLY-137). (2) the product addresses people by name in mail and in the shell; removing the field moves the question elsewhere. (3) the only invitations that exist today come from the operator CLI and name no entity, so the endpoint would return nothing useful and would be a new unauthenticated route to review. (4) the number is a security control, so its owner sets it.
**Approved by:** team-lead under the Principal's delegation for POLY-88 (2026-11-28), on ux-designer-88's findings (`design @ 919d4370`); reported in the loop's closing summary.

### 2026-11-28 — POLY-88: the lead's answers to the ruling's items, and three decisions the ruling must still carry
**Decision:** (L1) Provider client ids and secrets are four mounted files set with `polycarpic-ops set-secret`, with `none` as the off value, as ruling R9 has it; no new env file. (L2) Replaced by the ruling's addendum A1: the Settings link and unlink rows are built in this loop. (L3) Checking a typed or linked invitation code before the account step moves to POLY-129. (L4) Every callback refusal that depends on the address shows the one invite-only message, "an account exists and this provider is not linked" included. Still binding on the ruling, which at 0d73d8dd does not carry them: no provider token is stored (O10; R7 and verdict item 4 say "encrypted" and change), a link and an unlink are each mailed (O7), and the password minimum is 12 with a maximum of 128, enforced by the sign-in service on sign-up, reset and change (O17). Not decided here: the deploy's handling of a release that mounts a missing secret file (the ruling's follow-up 1).
**Why:** (L1) secrets already reach the box this way, so there is one path to review and a restart, not a redeploy, picks up a change; the cost is box work in the build and a step for the operator after the merge: the installed deploy guard holds new releases until `provision.sh --stage host` and `install.sh` are rerun on the box (ruling R13 step 3), and staging keeps its current release meanwhile. (L3) an invitation names no entity until POLY-129. (L4) one answer cannot be used to learn which addresses have accounts.
**Approved by:** team-lead under the Principal's delegation for POLY-88 (2026-11-28), on architect-88's recommendations (ruling @ 0d73d8dd, "For the lead") and seceng-88's (O7, O10, O17); reported in the loop's closing summary.

### 2026-11-28 — POLY-88: a live invitation code with the wrong provider address gets its own page (amends L4 of the entry above)
**Decision:** A provider callback that brings a live invitation token but an address that differs from the invited one, or is unverified, shows a "use the invited address" page; every other address-dependent refusal keeps the one invite-only message. The page is chosen by `app.invitation_live`, which answers only whether a token is live, is callable by the sign-in service alone and is reached only after a full provider round trip (ruling R4 @ f353842c; seceng-88's conditions in `process/cairn/reviews/POLY-88/security-review.md` @ 637797a6). This replaces L4 of the previous entry for that one case. No risk is accepted by it.
**Why:** whoever holds a live token can already sign up as the invitee by password (SECURITY R-22), so the page tells them nothing they could not already use, and it gives no address. Being signed in to the wrong Google or GitHub account is the common honest mistake, and the shared message would leave that person with no cause. Without a live token nothing changes: the page cannot be used to learn whether an address was invited.
**Alternatives considered:**
- One message for every refusal (no new database function; the person with the wrong account is told nothing).
**Approved by:** team-lead under the Principal's delegation for POLY-88 (2026-11-28); seceng-88 approved the function with conditions.

### 2026-11-28 — POLY-88: the form is fixed after crossed rulings, and one premise corrected
**Decision:** The ruling for POLY-88 is `process/cairn/reviews/POLY-88/ruling.md` @ f4874182 (the re-issue f353842c plus its one addendum A2, which carries seceng-88's five items @ 7b373d70). The "use the invited address" page and `app.invitation_live` stay, as the previous entry decided; the A2 text of bd5bc2d4, which dropped them, is withdrawn. DESIGN follows that ruling's R4 and R11 (refusals land on Sign up; provider errors return to the page the flow started on), which is the screen set of 539a1c97; the screens of 75983ca6 and bc0ef9b7 followed withdrawn text.
**Correction to the previous entry's "Why":** a live token alone does not claim by password, because the definer also needs the invited email (seceng-88 @ 7b373d70). The page therefore tells a token's holder one thing they did not know, that the token is still live, and never the address. seceng-88 ruled that harmless: a token cannot be guessed, the check is reached only through a full provider round trip at 5 a minute per address, and liveness without the address claims nothing.
**Why:** three rulings and two design alignments crossed within minutes; one form had to be named. seceng-88 approved both forms and called the single-message form the stricter fallback; this form helps the invitee who chose the wrong provider account.
**Approved by:** team-lead under the Principal's delegation for POLY-88 (2026-11-28); reported in the loop's closing summary.

### 2026-11-29 — Password minimum is 10, with a bundled common-password list
**Decision:** The minimum password length drops from 12 to 10 (maximum stays 128) on sign-up, reset and change, and every password set is checked on the box against a bundled list of common passwords and refused on a match. The online breached-password check (BetterAuth's `haveIBeenPwned` plugin) is not added now and is revisited later as an addition to the list, not a replacement.
**Why:** seceng's analysis (`process/cairn/reviews/POLY-88/password-length-analysis.md` @ 0ccb9a9d) found 10 against 12 changes little: a random 10-character password costs millions of dollars to crack against our scrypt hash at about $39 per billion guesses. What falls cheaply is the common password, about 1 in 11 human-chosen ones within a million guesses, at either length; the list is the control for that, and NIST SP 800-63B-4 and OWASP ASVS 6.2.4 both require one. The analysis also records that condition O17 of the POLY-88 ruling ("8 is within reach, 12 is not") overstated the case and gave no numbers.
**Alternatives considered:**
- 12 as built (longer to type, the same gap on common passwords).
- 10 with the online check only (catches far more breached passwords; sends a 5-character hash prefix to an outside service and refuses password sets when that service is down).
- 10 with a second step and 15 without, NIST's shape (a role-aware rule on three paths; a new seam). The related question, viewers without a second step sitting below NIST's 15, is still open and goes to the Principal separately.
**Noted for the later revisit:** the Principal points out every deployment is internet-connected by definition, `*.local` ones included, since the product downloads transactions from Plaid or bank APIs. An outside call is therefore always possible; what remains to weigh is the outage behaviour and what leaves the box.
**Approved by:** Principal (2026-11-28 Pacific).
**Supersedes:** the 12-character minimum of POLY-88 condition O17 (`process/cairn/reviews/POLY-88/seceng-conditions.md`).

### 2026-11-29 — Every account needs a second step; a passkey can be the whole sign-in; idle sign-out after one day
**Decision:** Four things, decided together by the Principal. (1) Every account that holds a role on someone else's entity must set up a second step, viewers included; the own-unshared-Person exemption stays. It is built in the gate-only form: `app.second_step_needed()` covers `viewer`, so the web gate, the last-method refusal and the "required" flag follow together. The database-held form (the role is not seated until enrolment) waits for a second client. (2) The sign-in page gets a "Sign in with a passkey" button, the same for every passkey type (Face ID, fingerprint, device PIN, USB key); a passkey sign-in asks for no password. (3) Signing in on a device that has no passkey offers to set one up as part of that sign-in, so nobody has to find it in Settings; the existing proofs for adding a method stay as ruled. (4) A session ends after one day without use, down from seven; the 30-day absolute limit stays. A sign-in through Google or GitHub is still followed by our own second step, as built.
**Why:** the viewer the Principal has in mind is an elderly parent who cannot use an authenticator app but has an iPhone with Face ID. A viewer reads a household's finances, and a viewer's password was the only lock on that. seceng's two costings (hand-offs of 2026-11-29, summarised here) found: the gate change is one predicate; a synced passkey keeps out both a password thief and a mailbox thief, and NIST SP 800-63B-4 allows it up to AAL2, which also makes a 10-character password meet NIST for every account; an emailed code or link does not count as a second step (§3.1.3) and adds nothing against a mailbox thief, because password reset goes by email and creates a password even on a provider-only account. One day idle shortens the life of a stolen session cookie, and costs little once a passkey sign-in is one glance.
**Alternatives considered:**
- Accept the viewer gap as a recorded risk (no build; a stolen viewer password reads everything shared with that viewer).
- Nudge viewers toward a second step (leaves the gap for whoever skips it, and looks handled).
- An emailed code as a viewer's second step, or no password at all (mailbox holder gets in; medium to large build).
- Printed one-time codes (a real second factor; a large build through the most guarded code).
- Trust Google's or GitHub's own two-step and skip ours after a provider sign-in (common practice; we cannot check that the provider asked, and the mailbox hole returns).
- A longer session for passkey sign-ins (the Principal first asked for this, then chose one day idle with a passkey sign-in instead).
**Known limit:** in the gate-only form a viewer without a second step is stopped by `web`, not by the database. `web` is the only reader today. A native or MCP client must check `app.second_step_required()` or get the database-held form first.
**Approved by:** Principal (2026-11-29).
**Supersedes:** "optional for viewers" in SECURITY C-03 and §4.1; the 7-day idle limit in SECURITY §4.1.

### 2026-11-29 — Auth alerts deferred to POLY-103; the remaining "kept busy" risk accepted
**Decision:** POLY-170 ships the cap on concurrent password hashes without an alert. The two alerts seceng asked for, one on a restart or out-of-memory kill of the sign-in service and one on sustained "busy" refusals, are built in POLY-103, which blocks the first production deploy (POLY-164 already lists it). The Principal accepts the residual risk recorded as SECURITY R-36.
**Why:** no alert path exists on the box today (no timer, no sender; INFRA §6.5 described a design). Building one is a slice of POLY-103 that needs a Healthchecks account from the Principal and an install on the box, and would alert nobody until both exist. The cause of the crash is removed in this loop and proven by a standing CI check (no OOM kill, at least 32 MiB spare, and a memory band that fails if the cap is raised or removed), and `polycarpic-ops status` shows RED on a restart or kill. seceng recommended deferral on those conditions (H23, `process/cairn/reviews/POLY-170/seceng-conditions.md` §J).
**Risk accepted, in seceng's words:** until POLY-103, if staging's sign-in is crashed or kept busy, nobody is emailed; you find out only when you use it or run the status check. Nothing leaks or changes, and prod is not exposed, because it cannot ship before the alerts do. Beyond that: someone who controls many internet addresses (a few hundred, estimate) can still keep sign-in busy, so real users see "busy, try again" while it lasts; stopping that fully needs filtering in front of the server, which we do not have (H16).
**Alternatives considered:**
- Build both alerts in POLY-170 (one more review round, estimated $30–60; code that fires nowhere until the account and the box install exist).
- Email from the box through the existing mail provider (refused by seceng: a second reader of the mail key and a new sending path as root).
**Also decided by measurement in this loop (team-lead, under the Principal's grant; seceng rulings a001a9d2, e7e38070):** staging's auth memory limit goes from 192 MB to 256 MB, the same as production, from a measured peak of 197.2 MiB with two healthcheck processes overlapping. That release waits on staging until the operator runs `install.sh`, with the operator present and no rollback for that first deploy (INFRA §8.15; recovery step untested).
**Approved by:** Principal (2026-11-29).

### 2026-11-30 — After an operator reset, the first enrolment needs a code read out on the call; built in POLY-169
**Decision:** the operator reset of a second step (POLY-171) ships with the identity-check procedure in INFRA §7.5 and no further control. The stronger control is built in POLY-169: the reset prints a one-time enrolment code on the operator's terminal, the operator reads it to the person on the verified call, and the first enrolment after a reset needs that code as well as the mailed one.
**Why:** a reset removes every method and session, and password reset, the magic link and the enrolment code all go by email, so from the reset until the person enrols the account is only as safe as its mailbox (seceng, `process/cairn/reviews/POLY-171/seceng-conditions.md` §1 and §3 P1). Someone who holds the mailbox and talks the operator into a reset gets the whole account and can enrol their own passkey; the warning mail goes to the mailbox they hold. POLY-169 makes a second step required for every account, so more people have a method to lose, and it already reworks the enrolment path and the set-up page under seceng's ruling.
**Alternatives considered:**
- Its own issue in POLY-M6, due before prod opens to a second person (seceng's recommendation, the architect concurring; estimated $60–120, unmeasured, as its own loop).
- The procedure alone (no cost; relies on the only operator knowing every user personally).
**Not costed:** the team-lead recommended POLY-169 on the grounds that the code shares that loop's review of the enrolment path; the architect confirms at POLY-169's ruling whether it is cheaper there. It needs one new EXECUTE for the sign-in role, which POLY-171 excludes by its "no grant changes" criterion.
**Approved by:** Principal (2026-11-30).

### 2026-11-30 — The operator reset does not record how identity was checked
**Decision:** `polycarpic-ops cli user reset-mfa` takes the address only. The system records that an operator reset a person's second step, not how the operator verified them; the operator's own note (INFRA §7.5 step 7) is the record.
**Why:** there is one operator, so a stored word would repeat that operator's note. It gives an attacker nothing either way; it matters only after the fact, when telling a mistaken reset from a tricked one (seceng P2, `process/cairn/reviews/POLY-171/seceng-conditions.md` §3; the architect and the team-lead concur).
**Alternatives considered:**
- A required `--checked in-person|call` word stored in the audit payload (a new two-argument definer and its exact-call check; estimated $10–20, unmeasured).
**Revisit when:** a second person can run resets.
**Approved by:** Principal (2026-11-30).

### 2026-11-30 — R-37's narrower residual approved, for once the read-out code exists
**Decision:** when POLY-169 ships the read-out enrolment code, SECURITY R-37 reads: someone who passes the operator's identity check (a voice the operator mistakes, or a saved number that is no longer the person's) gets the code, and with the mailbox the account. The INFRA §7.5 check is the control for it. Someone who holds only the mailbox gets nothing after a reset.
**Why:** seceng's P1 (`process/cairn/reviews/POLY-169/seceng-conditions.md`, "For the Principal"; the architect concurs). Daily cost none: a reset gains one read-out of eight digits, and a missed 30 minutes means a second reset call.
**Alternatives considered:** none at reasonable cost while there is one operator; a second channel (a code handed over in person) does not exist for remote family.
**Approved by:** Principal (2026-11-30).

### 2026-11-30 — A viewer invitation stays pending until the invitee has a second step
**Decision:** in POLY-169, a viewer invitation is claimed at sign-up and not seated: the invitee holds no membership on the shared entity until they have a second step, and is seated in the transaction that enrols their first method, as manager and owner invitations already are. The gate ruled for viewers (every page sends a seated viewer with no second step to set-up) stays as the backstop for a viewer already seated whose methods an operator reset removes. POLY-169's first acceptance criterion is reworded to match.
**Why:** the Principal asked why a viewer should be seated and then locked out, their own account included, and whether the fallback should be "acceptance pending". seceng and the architect each found it sound and stronger (`seceng-169` and `architect-169`, hand-offs of 2026-11-30, summarised here): an unenrolled invitee holds no row, so the database returns nothing shared to any reader, where the gate alone left that to web's redirect (SECURITY C-03's gate-only limit, which now covers only the reset window); a stolen password before enrolment reaches only the invitee's own account; a person who will not enrol keeps their own account and the invitation waits.
**Opened, accepted:** a claimed viewer invitation does not expire (claimed manager and owner invitations already behave so; an owner can revoke it). The invitee is not shown the entity's name before they are seated.
**Alternatives considered:**
- As first ruled: seated at sign-up, gated on every page; a person who will not enrol is stuck until an owner removes them (no extra cost).
- An Accept and Decline screen after enrolling (a further $30–50, unmeasured; signing up with the invitation's link is already the person's consent, and an owner's revoke covers "no").
- A reset also returns a viewer's seat to pending (not costed; a reset would then silently remove access, and the gate already holds that window).
**Cost:** the architect estimates +$15–30 for the whole loop, seceng +$25–45 in teammate cost; both unmeasured.
**Supersedes:** the Principal's same-day acceptance that a gated viewer who will not enrol has no way out; that case no longer arises for a new invitee.
**Approved by:** Principal (2026-11-30).

### 2026-11-30 — The product says "multi-factor authentication", not "second step"
**Decision:** every user-facing string names the feature "multi-factor authentication": screens, dialogs, buttons, Settings, emails, and the wording in DESIGN and PRD. Two rules: it is spelled out, and "MFA" never stands alone before a newcomer (a Settings label may read "Multi-factor authentication (MFA)"); wherever a person first meets it, the plain gloss stays beside it ("a quick check that it's really you, usually Face ID or your fingerprint"). Internal names do not change: routes such as `/settings/second-step`, database functions, test and file names. The change is made in POLY-169.
**Why:** the Principal found "second step" wonky and asked whether the standard term is multi-factor authentication. It is the standards term (NIST; SECURITY C-03 and the operator's `reset-mfa` already use it), and it stays true for a passkey, which the 2026-11-29 decision made the whole sign-in: a passkey is two factors in one action, so for that person there is no second step. No earlier decision chose "second step"; it was a plain-language habit of the early design.
**Alternatives considered:**
- "Second authentication step" (the Principal's first suggestion; more illuminating than "second step", still untrue for a passkey).
- "Two-factor authentication" or "two-step verification" (the consumer terms at Apple, Google and Microsoft).
- The new term only where a person first meets it, the short form after; or on one button only.
**Cost:** the team-lead's guess is $15–25 on top of POLY-169, unmeasured; the architect scopes the built strings.
**Approved by:** Principal (2026-11-30).

### 2026-11-30 — The signed-out note gives no reason
**Decision:** the note on Sign in after a session has ended reads: "**You were signed out.** Sign in again to carry on. If your password no longer works, use Forgot your password, then tell the person who runs Polycarpic." It replaces the text approved earlier the same day, which gave the one-day and 30-day limits as the reason.
**Why:** seceng's finding in the early read of POLY-169's screens: web cannot tell an expired session from a revoked one (a password change elsewhere, sign out everywhere, an operator reset), so the earlier note gave a false reason after a revoke and reassured someone whose password an attacker had just changed. The chosen text is true for every cause, tells the person what to do in the bad case, and stays calm for someone who sees it after any gap of more than a day (ux-169's draft (a)).
**Alternatives considered:** one note naming every cause (true, long, and still reads as routine in the attack case); a note per cause (the sign-in service would have to tell web why a session ended).
**Approved by:** Principal (2026-11-30).

### 2026-11-30 — The invitation experience is designed in POLY-129 before any build
**Decision:** POLY-169 builds only the mechanism for a pending viewer invitation. The whole experience (sending, the email, a new person, an existing user with and without multi-factor authentication, accept and decline, the owner's pending view) is drawn by the ux-designer and reviewed by the Principal in POLY-129 before anything is built there.
**Why:** the Principal asked what accepting an invitation is and how it looks to a user who already has multi-factor authentication. Neither is designed: no route lets an existing account claim an invitation, signing up with the link is the only consent, and no screen names the entity before seating.
**Approved by:** Principal (2026-11-30).

### 2026-11-30 — The waiting page may name the entity and the inviter; built in POLY-129
**Decision:** the "An invitation is waiting for you" page and the dashboard banner show the entity's name and the inviter's display name before the invitee is seated. It is built in POLY-129 with the rest of the invitation experience, not in POLY-169, whose page shows a count only.
**Why:** the Principal found that the page asks a person to set up multi-factor authentication to open an invitation it will not describe. seceng agrees it "reads like phishing and stops the person checking with the inviter", and recommends allowing the names.
**Risk accepted, in seceng's terms:** someone with a stolen password, before the person enrols, reads those two names. The same session already reads the person's own books; someone who holds the mailbox has both names from the invitation email; nothing else of the entity is reachable. The mechanism is a narrow definer returning only the two names for the user's own claimed, pending invitations (capped, plain text), recorded on POLY-129.
**Why not now:** nobody can reach the page until POLY-129 lets an owner send an entity invitation, the page's wording is redesigned there under the design-first requirement, and POLY-169 is already large.
**Approved by:** Principal (2026-11-30).

### 2026-11-30 — The CI and test-time loop runs after POLY-M1 closes
**Decision:** POLY-143 (CI and test-time follow-ups), widened to include a redundancy audit of the test suites and tiering of what runs per pull request, is worked as its own loop straight after POLY-M1 closes and before POLY-M2's features.
**Why:** the Principal asked whether CI simply has too many tests and whether anyone had looked for redundancy, since the growth will become prohibitive. Nobody had. On 2026-11-30 the browser step timed out at its 8-minute limit (151 tests; 115 took 6.0 min) and was raised to 10, the most the `tests/ci` guard allows; three faults already listed on POLY-143 each cost a CI run or a clean-up that day.
**Alternatives considered:** the loop straight after POLY-169, ahead of POLY-91 and POLY-129 (the team-lead's recommendation: the remaining POLY-M1 loops add browser tests and may reach the 10-minute cap first).
**Consequence accepted:** if a POLY-M1 loop reaches the cap before then, the team-lead brings either a ruling on the guard or one narrow fix pulled forward (the rate-limit waits), not the whole loop.
**Approved by:** Principal (2026-11-30).

### 2026-11-30 — Experiment code is never committed; `spikes/` is removed without rewriting history
**Decision:** spike and other experiment code is never committed or pushed. It lives in the main checkout's `temp/spikes/<ID>/`, is shared with teammates by absolute path, and `/sweep-temp` places its findings in a tracked record and discards the code. `spikes/` (POLY-76 and POLY-148) is deleted from the tree in POLY-172, straight after POLY-169 merges, and from every local copy. `main`'s history is not rewritten: the files stay reachable in old commits.
**Why:** the Principal found `spikes/` on `main` of a public repository: "test experiments should never end up in github… Why isn't this under temp/ where the sweeps would have caught it?" Tracking spike code was the team-lead's choice, made so teammates in separate worktrees could share it and a checker could reproduce the run; it was never a recorded decision, and neither need required a commit. History stays because `main` is protected against force-pushes, a rewrite would invalidate the signed tags `edge-1` to `edge-3` and the build records the box verifies against, and a secret scan of the directory found no leak.
**Alternatives considered:** rewriting `main` to erase the files (refused by the Principal); keeping the directory as the evidence behind two architecture decisions (their findings are already in DECISIONS, ARCH and `process/cairn/reviews/POLY-148/spike.md`).
**Also decided:** `prototype/` is removed in the same change. It was deliberate (kickoff; 2026-09-27), and its own README says to delete it once the real app's first screens ship, which they have; DESIGN's styled screens and thumbnails are the durable record. Accepted: screens not yet built (ledger, reports, tax, allocation) are static DESIGN pages until they ship.
**Approved by:** Principal (2026-11-30).

### 2026-11-30 — A raise for a member with no multi-factor authentication is refused, not held (POLY-91 rescoped)
**Decision:** POLY-91 no longer builds the held raise (four `pending_*` columns, a hold trigger, promotion at enrolment, an owner's cancel). A raise to manager or owner for a member with no multi-factor authentication is refused on the direct path (42501 `second_step_required`), and on the approval path the request is declined with a notice to the raiser and the member. The raiser raises again after the member enrols. The two invitation fixes from POLY-89 (N4 and the narrowed seating policy) stay in POLY-91. ARCH §3.1c, SECURITY A-25 and DESIGN's waiting flow are rewritten to match.
**Why:** the held raise was designed when a viewer could sit on a shared entity without multi-factor authentication. Since POLY-169 nobody is seated without it, so the only member who can lack it is one an operator has just reset, and that person reaches nothing but the set-up page until they enrol. An operator reset leaves the member's existing role in place and it resumes at enrolment, so a refusal is consistent with it. The full mechanism would add security-sensitive code to save an owner one repeated action in a rare window. The security outcome is the same: nobody without multi-factor authentication holds manager or owner rights on a shared entity.
**Alternatives considered:** the held raise as written (guessed $120 to $180); the two invitation fixes alone, leaving the design in ARCH unbuilt.
**Also noted:** the per-entity lock (POLY-166, POLY-M2) is unchanged and is no longer designed as one mechanism with a held raise; POLY-91's ruling says what POLY-166 can rely on.
**Approved by:** Principal (2026-11-30).

### 2026-11-30 — More access is always an offer the person accepts; the invitation experience (POLY-129 design review)
**Decision:** a person only ever gains access to an entity by accepting an offer. An invitation to a new member and a raise of an existing member are the same thing: the owner sends an offer of a role, and the person presses Accept on the invitation page, which shows the entity, who made the offer, the role and what it allows. With multi-factor authentication on, Accept takes effect at once; without it, set-up opens after Accept and the role takes effect when it is done. The owner's screen has no direct raise, so no "raise refused" message and no "Invite as manager instead" button. Lowering a role and removing a member stay the owner's direct actions. The database's refusal of a direct raise without multi-factor authentication (migration 0028) stays as the backstop.
**Also decided in the same review:**
- The flow in `process/cairn/reviews/POLY-129/flow-proposal.md` (@ b9789d1d) is approved, with seceng's and ux's recommendations: an owner is not told whether an address has an account; the role and what it allows are shown before set-up; an invitation is bound to the invited address; a new account also presses Accept before set-up; no declining without an account.
- The inviter and the entity are not named before the person has signed in or signed up as the invited address: "That information is already sent in the email invite." No public lookup from a link to names is built.
- An entity invitation expires after 7 days for now; letting the inviter choose is for later.
- Anyone who may invite may invite an address with no account, within seceng's caps plus a low cap on how many new accounts one user's invitations can create, set as an instance setting (0 allowed). An invitation with no entity from the UI, and per-user allocations, belong to POLY-173 (instance administration).
**Why:** the Principal asked twice what "accepting" means, and found that an invited member consents while a raised member does not. One rule gives "accepting" one meaning everywhere; a higher role carries duties (an owner counts for approvals and a sole owner cannot leave) that a person should agree to. No new mechanism is needed: migration 0028 already applies a claimed invitation to a higher role for someone who holds a seat.
**Alternatives considered:** raises to owner need acceptance and raises to manager are automatic; raises stay automatic with a notice (as built), with "Invite as manager instead" on a refused raise.
**Approved by:** Principal (2026-11-30).


### 2026-12-01 — Accept happens in the app behind "Confirm it's you"; POLY-129 split in two (POLY-129 design review, continued)
**Decision:** a signed-in person accepts an invitation or a role offer with an Accept button in the app, and Accept opens "Confirm it's you" (password, or a fresh sign-in, plus a code or backup code; or a passkey alone). The emailed link needs the same check and only opens the invitation page. This replaces seceng's proposal (D7) that Accept work only from the emailed link. Seceng's conditions for it are Addendum 4 of `process/cairn/reviews/POLY-129/design-conditions.md` (@ be64959a); the flow is `flow-proposal.md` v4 (@ 8578e20d).
**Accepted with it:**
- The token rule now reads: a new account claims an invitation only with its token. An existing account accepts an invitation sent to its own address only by passing Confirm it's you, or, without multi-factor authentication, by completing its first set-up, which emails a code to that address.
- "Email me the link again" is dropped: a signed-in person sees their own unaccepted invitations and offers in the app, with Accept and Decline.
- A Confirm it's you check passed within the last five minutes counts.
**Also decided:**
- The cap on new accounts is checked when the account is created (D8). The invitee sees "This invitation can't create a new account right now. Ask the person who invited you."; the owner's row says "Couldn't join".
- The work ships as two PRs: POLY-129 (create entities, entity cards, members list, lowering a role and removing a member, the top-bar switcher) and POLY-174 (invite, accept, role offers). The design is drawn once for both and the Principal reviews the drawn screens before any build.
**Why:** the Principal on D7: "Someone holding the member's signed in session probably also has gmail opened in the next tab over!" A mailbox link does not prove more than the session does on a shared or stolen machine; a password or passkey check does.
**Alternatives considered:** Accept only from the emailed link (seceng's D7); one PR for the whole issue.
**Approved by:** Principal (2026-11-30, 2026-12-01).

### 2026-12-01 — "New entity" may create another Person; drawn screens approved (POLY-129 design review, closed)
**Decision:** the New entity dialog offers all five types, Person included, so a user can keep separate books for someone with no account (a child's custodial accounts, a relative's). The Principal also approved the drawn screens for both parts @ 9a704190 (DESIGN §5.17; seceng's check `process/cairn/reviews/POLY-129/design-review.md`, no open fails @ 30391572).
**Why:** it is a real family-office case, the database already allows it, and the alternative puts a child's money on someone else's books.
**Cost accepted:** a created Person belongs to its creator, and there is no hand-over when that person later signs up. Filed as POLY-175.
**Alternatives considered:** Person stays one per account, made at sign-up.
**Approved by:** Principal (2026-12-01).

### 2026-12-01 — An ordinary sign-in does not count as "Confirm it's you" at Accept (POLY-174)
**Decision:** someone who signs in and then presses Accept (or Lower, Remove, Send) is asked for Confirm it's you once: the code, a backup code or a passkey. Only a passed Confirm it's you or a first multi-factor authentication set-up in the last 5 minutes skips the prompt. This applies to a Google- or GitHub-only account returning from "sign in again" as well. It narrows the 2026-12-01 entry's "a check from the last 5 minutes counts", which the flow read as covering a sign-in a moment ago.
**Why:** the database records a fresh check in two places only, a passed Confirm it's you and first set-up; a sign-in records nothing, even one that passed the code or passkey (seceng, read from the migrations, not run). The flow's wording assumed otherwise. Asking once more needs nothing built and is the stricter choice the Principal was offered with [P3].
**Cost accepted:** one more prompt for a person who has just signed in to accept.
**Alternatives considered:** make a sign-in with the code or passkey count as the check. That changes the rule for every step-up action (export, purge, linking a provider) and needs its own security review; filed as a follow-up, not built here.
**Approved by:** team-lead under the Principal's delegation for POLY-174 (2026-12-01); listed in the loop's closing summary for the Principal to reverse.

### 2026-12-01 — The set-up code goes to the account's own address, verified or not (POLY-174)
**Decision:** the first multi-factor authentication set-up code may be sent to an account whose email is not marked verified. SECURITY §4.1's "only the current, verified address" becomes "only the account's own address, fixed at creation; never a pending new address". Nothing else about the send changes: the password is still required, sends are capped at 3 per 15 minutes, and the code is bound to the session, single-use and valid for 10 minutes. A passed first code does not mark the address verified.
**Why:** a password sign-up is never marked verified and no verification step exists, so under the old wording no password-created account could ever set up multi-factor authentication or join a shared entity (found by qa's browser walk; `process/cairn/reviews/POLY-174/seceng-ruling-review.md` § E1). The rule exists to keep a code from going to a pending new address, and an account without multi-factor authentication cannot change its address.
**Cost accepted:** someone holding a leaked invitation link can create the account and make Polycarpic send up to 3 codes per 15 minutes to the real person's mailbox. They cannot finish set-up without that mailbox.
**Alternatives considered:** a verification email at password sign-up, keeping the rule as written (more to build, proves the same mailbox one step earlier); marking the address verified at the first passed code (it would unlock provider linking for password accounts; filed for its own security review).
**Approved by:** Principal (2026-12-01).

### 2026-12-01 — The invitation mail caps can delay a real invitation by a day; accepted (POLY-174)
**Decision:** accepted as a known residual and recorded in SECURITY. An address receives at most 3 invitation emails a day from all senders, and the instance sends at most 50 a day; past either cap a send still answers "Invitation sent" and mails nothing. Someone who uses up a cap makes a legitimate invitation that day show Sent while no email goes out; the owner can send again the next day.
**Why:** the caps stop a person being flooded from our domain and protect the mail provider's daily allowance, and the same answer either way keeps a sender from learning who else invited an address. Using a cap up needs an account on the instance (registration is invite-only), multi-factor authentication, and a fresh check on every send; it grants no access.
**Cost accepted:** a day's delay to an invitation, repeatable for as long as the insider keeps it up. The instance-wide case (five accounts sending 10 each) is the lead's reading and has not been tested.
**Alternatives considered:** telling the owner the mail was not sent (reveals other senders); exempting a first invitation from the per-address cap (reopens the flood); queueing the mail for the next day (closes it, more to build; to be filed if it is ever seen in use).
**Approved by:** Principal (2026-12-01).

### 2026-12-02 — Rate limits held in memory reset on a restart; accepted (POLY-134)
**Decision:** accepted as a known residual and recorded in SECURITY as an Open Risk row. The limits on sign-in attempts and mail sends (SECURITY C-04) are counted in the memory of the one `auth` process, so a restart of that process (a deploy, a crash) sets every counter back to zero.
**Why:** the counters were put in memory by design: a counter written inside a database transaction that rolls back would erase itself. An attacker cannot cause a restart; what they gain is one fresh allowance of attempts after each restart that happens for other reasons.
**Cost accepted:** one extra allowance of guesses or sends per restart, for as long as there is one `auth` process.
**Alternatives considered:** counters in the database (a migration and its own security review, and the rollback problem above has to be solved first).
**Revisit when:** POLY-121 (Vercel and Neon) starts, where every instance has its own memory and each limit is multiplied by the number of instances.
**Approved by:** Principal (2026-12-02).

### 2026-12-02 — The accepted rate-limit risk covers the web process's offer limits too (POLY-134, widening the entry above)
**Decision:** the risk accepted earlier today ("Rate limits held in memory reset on a restart") covers both sets of in-memory limits, and is recorded as SECURITY R-39 in that form. Besides the sign-in service's limits (C-04, in the one `auth` process), it covers the offer routes' limits in the one `web` process: Send, Accept, Decline and the link lookup, 10 a minute per account and 30 per client address (`apps/web/src/lib/server/rate-limit.ts`).
**Why:** the finding this came from (POLY-174 security review, F5) was about the web process's limits; the first entry named only `auth` because the lead described it that way, and seceng held the risk row until the scope was put to the Principal. The web limits count one minute at a time, so a restart gives at most one more minute's allowance.
**Cost accepted:** as the entry above, plus at most one extra minute of offer requests per restart of `web`. The invitation mail caps (R-38) and the second-step lock (C-88) are held in the database and do not reset.
**Alternatives considered:** recording the `auth` limits only and filing the web limits for a separate decision.
**Revisit when:** POLY-121 (Vercel and Neon) starts, as above.
**Approved by:** Principal (2026-12-02: "both").

### 2026-12-02 — The answers around the held sign-in show whether an account has an authenticator app; accepted until POLY-155 (POLY-181)
**Decision:** accepted as an open risk and recorded as SECURITY R-40. After the first sign-in step, the redirect, the sign-in body, the hold cookie and the answer to a typed code differ between an account with an authenticator app and a passkey-only one. The fix is a named acceptance criterion of POLY-155, in POLY-M6, which blocks the first prod deploy (POLY-164).
**Why:** only a caller who has already passed the account's first step (its password, its mailbox, or its Google or GitHub login) sees the difference. It reveals one fact, whether a relayed authenticator code could work on the account, and grants no factor and no session. Staging holds one account, the Principal's. The fix belongs to the sign-in service and its own tests, review and redeploy, which POLY-181 (a UX batch) does not otherwise touch.
**Cost accepted:** an attacker past the first step can tell which accounts a code-phishing page could work on, until POLY-155 lands. The held page itself reads no such hint, which is tested.
**Alternatives considered:** removing only the `with` parameter from the redirect (refused by seceng: the body, the cookie and a typed code still answer the question, and SECURITY would read truer than the system); fixing it inside POLY-181 (roughly doubles the loop; the lead's guess, $50–90, not measured); its own loop before POLY-M1 closes (same work, one more merge cycle).
**Revisit when:** POLY-155 starts; R-40 closes with it.
**Approved by:** Principal (2026-12-02: "option 1").

### 2026-12-03 — `pnpm pre-pr` runs the dependency audit and the secret scan on the developer's machine (POLY-143)
**Decision:** the pre-PR check runs `pnpm audit --audit-level high` and the gitleaks scan of the branch locally, as CI does. The scan uses the installed `gitleaks` only at the version CI's step pins (read from `ci.yml`), with CI's arguments, `--redact`, and every `GITLEAKS_*` variable removed; a missing or different version fails the step by name and nothing is downloaded. The installed binary's checksum is not verified; CI's checksummed scan remains the control that blocks a merge.
**Why:** the audit sends the lockfile's package names and versions to the registry, and the repository is public, so it discloses nothing new. The scan was left to CI until CI run 47193564807 failed on a finding that a 0.2 s local scan would have caught.
**Alternatives considered:** leaving both to CI (each miss costs a 15-minute run); downloading the pinned scanner locally (a check that downloads and runs a binary is a larger risk than the one it removes); skipping the step when the version differs (a skip reports green without having scanned).
**Approved by:** the Principal (2026-12-03: "keep running it"; "yes, add the secret scan to pre-pr"), on seceng's review.

### 2026-12-04 — No build cache in CI's image jobs; the real-deploy job is left as it is (POLY-184)
**Decision:** no `ci.yml` job restores a buildx or layer cache, and `infra/ci/image.sh build` keeps `--no-cache --pull`. `build.yml` restores no cache and never calls `image.sh build`; `tests/ci/cache-refusal.test.ts` pins both. The `deploy-real` job is not shortened. The backup tests run as their own required `backup` job beside `image`, with every check kept.
**Why:** a cache saves about 100 s per image-building job. Against that it ends the cold build on every pull request, puts a cache that every pull request reads in `main`'s scope (dependency code in a `main`-ref job could write to it and make a PR's image checks pass falsely), and adds an action pin. About 266 s of `deploy-real`'s 600 s step is the health window the rollback ruling requires, and seceng refuses an override of it.
**Alternatives considered:** the cache with a key bound to the Dockerfile and lockfile hashes (the exposure is the shared scope, not the key); sharing one built image between jobs as an artifact (no wall-clock gain, since both jobs would wait for the build); splitting `deploy-real` across two runners (almost no gain, measured on POLY-143).
**Revisit when:** the image jobs' build steps pass about 5 minutes, or `deploy-real` blocks ordinary PRs rather than deploy-file changes only.
**Approved by:** team-lead under the Principal's delegation (2026-12-03: "proceed... and drive to merge completion", on the lead's note that only a removed or narrowed check would come back), on seceng's review (`process/cairn/reviews/POLY-184/security-conditions.md`, S15 to S23).

### 2026-12-04 — `/finish-feature` skips the tracker suite when `pnpm pre-pr` already ran it green on the same commit (POLY-184)
**Decision:** pre-pr writes a record in the checkout's git dir when the cairn Python suite passed on a clean tree and the earlier steps of the cairn job were fine. The skill skips its own run of that suite only when the record matches the full commit sha, the tree, the checkout and the exact command, and the working tree is clean. The JS suite, svelte-check and the dist check always run. CI's required `cairn` job is unchanged.
**Why:** the finish step ran the same 3-minute suite a second time on the same commit. The record cannot be satisfied by another commit, another worktree or a changed file; a hand-forged record gains nothing, because CI runs the suite again on the PR.
**Alternatives considered:** a record written only after a fully green run (it would never be written on a machine whose Compose is not the pinned version); skipping on the commit sha alone (a dirty tree would pass unchecked).
**Approved by:** the Principal (2026-12-03: "ok, agree with 1 & 2 above"), on seceng's review (S11 to S14, F6 to F8).

### 2026-12-06 — Accepted risks R-2 and R-41 reworded after the POLY-64 merge; R-2 is next revisited when POLY-77 seals the first real credential
**Decision:** SECURITY §11 R-2 now states the worker's reach as built: SQL as `poly_worker` without the keyring enters no job; code execution in `worker` opens every job grant and reaches the import tables and sealed credentials of every linked entity, and nothing else. Its "why accepted" line says that reach is the residual of a process that must open every credential to poll. R-2's revisit trigger is "When POLY-77 seals the first real credential, and no later than 2027-03-31". R-41's revisit trigger names POLY-192, which builds the custodial create screen.
**Why:** R-2 said the worker's reach was nil and would last "until POLY-64's scoping lands"; both stopped being true with the merge, and its trigger ("when POLY-64 lands") fired. Only the fake source's credentials exist today, so the risk becomes real when POLY-77 arrives. POLY-64 built no screen, so R-41's trigger pointed at the wrong issue.
**Alternatives considered:** revisiting R-2 at POLY-191 as well (one more review round with no new exposure).
**Approved by:** the Principal (2026-12-06: "1. accepted 2. accepted 3. agreed 4. accepted"), on seceng's proposed wording.

### 2026-12-07 — Until POLY-110, nothing outside the database holds the ledger chain's head; accepted (POLY-109)
**Decision:** POLY-109 builds the hash chain and its weekly verifier without an anchor outside the database. SECURITY R-1 and C-24's limits say in plain words that until POLY-110's export carries the head and an owner keeps an export, the chain detects an edit made without recomputing the hashes after it, and does not detect a full rewrite by a superuser or root on the box. The weekly mail of the verified head to each owner is not built; the ruling keeps it a separable item.
**Why:** on staging the operator and the only owner are the same person, so the mail would guard the Principal against themself; POLY-110 is the next issue; a recurring mail to every owner is a product choice better made with the export in view.
**Alternatives considered:** the weekly verifier mails each owner the entry number and the first 16 hex digits of the head hash (one mail per entity per week, a new template, about $10–20 of loop cost), which would give every owner a dated copy the operator cannot change.
**Approved by:** the Principal (2026-12-07: "lets go with your recs for this issue run"), on the options and recommendation put to them from seceng's open point O1 (`process/cairn/reviews/POLY-109/seceng-conditions.md`, §8 and O1).

### 2026-12-07 — A stopped ledger verifier shows RED in `polycarpic-ops status`; the alert that reaches the operator waits for POLY-103 (POLY-109)
**Decision:** POLY-109 records each entity's last complete verifier pass (written only by the `poly_verify` definer, only on a complete pass) and `polycarpic-ops status` shows RED when that pass is more than 8 days old or cannot be read. Nothing sends that state to anyone until POLY-103's host timers and Path B check land. SECURITY gains a new accepted-risk row for the gap (not an extension of R-1), closing when POLY-103 lands.
**Why:** ARCH §7.4's 8-day alert must come from something other than the worker, since a stopped job cannot report itself, and the host timers that would send it are POLY-103's. No evidence is lost while it waits: the chain is append-only, and an edit made while the verifier was stopped is caught by the next run, by the restore drill's DR12, or by a manual run. What is lost is time to notice.
**Alternatives considered:** building a host timer and a pushed alert in this loop (pulls POLY-103's mechanism into a ledger loop); leaving the staleness unrecorded until POLY-103 (nothing would show it at all).
**Approved by:** team-lead under the Principal's grant of 2026-12-07 ("lets go with your recs for this issue run"); the lead's reading that the grant covers this deferral was stated to the Principal the same day, and it is listed in the loop's closing summary for reversal. On seceng's proposal (`process/cairn/reviews/POLY-109/seceng-conditions.md` §9, H29).

### 2026-12-07 — The per-entity MFA lock covers every role and every read, shows a count only, and leaves a pending reset held (POLY-166)
**Decision:** The Principal delegated POLY-166's decisions to the lead on 2026-12-07; every item here is open to reversal. Records: `process/cairn/issues/POLY-166.md` (decisions 1 to 10), `process/cairn/reviews/POLY-166/ruling.md` with four addenda, `seceng-conditions.md`, `ruling-review.md`, `build-review.md`.
- The database refuses every role on a shared entity while the user has no MFA method, reads included: one predicate behind `app.has_role`, `app.visible_entities`, the user's own membership, audit and notification rows, and the invitation and offer functions. The issue said "manager and owner rights"; that alone would have let a reset member read shared books with a password once the redirect went.
- Web learns a count of locked entities and nothing else: no name, id, type or role. A locked entity's id answers exactly as an id the user never held.
- A locked owner still counts as an owner. Counts stay on the role rows.
- A shared own Person locks like any shared entity.
- A pending reset keeps today's full redirect to set-up, and the database locks that user's entities too, the own Person included. A reset stays pending until the user enrols again (migration 0027); that was not changed.
- The web part was cut to what a locked-only user needs: one locked row in the selector, a banner and one card on Entities, a set-up prompt when nothing is usable, and the redraw after set-up. The Sessions tab is hidden on the held set-up page.
**Why:** each choice is the one that needs no new accepted risk. Names would show a password-only session after a reset more than it sees today. Not counting a locked owner would let a co-owner have the other owner reset and then act alone. Opening the own Person during a pending reset would remove a protection before anything has proved the mailbox.
**Alternatives considered:**
- Names of locked entities, greyed per entity — the architect's and the designer's recommendation, and closer to the Principal's wish of 2026-11-19; needs an accepted-risk entry. Later cost: one definer column and the list rendering.
- "Pending" ends when the read-out code is confirmed, so that the own Person opens and the locked screens reach real users — a change to the reset rule and a new risk for the Principal to accept.
- The lock on manager and owner rights only, as the issue was worded — weaker than the redirect it replaces.
**Consequence to know:** the behaviour asked for on 2026-11-19 (own Person usable, shared entities greyed) reaches no real user today, because the only real path into a shared seat without MFA is a reset, and a reset is held until enrolment. What this loop adds is that the database now refuses such a user even if web's one check fails.
**Approved by:** team-lead under the Principal's delegation of 2026-12-07 ("you are authorized to go with your recommendations on decisions directed to me on this Issue"); listed in the loop's closing summary for reversal. On seceng's and the architect's assessments.

### 2026-12-08 — The Principal confirms the POLY-166 hold and the count; the 2026-11-19 intent is met by the offer flow (POLY-166)
**Decision:** Two points the lead decided under delegation on 2026-12-07 were put to the Principal at the loop's close and stand as built: a pending reset holds the whole account on the set-up page, the own Person included, and a reset member sees a count of locked entities and no names.
**Why:** The Principal's intent on 2026-11-19 was that a user with no MFA is not locked out of their own entity by being invited to someone else's, and that the acceptance can wait ("the invited entity should be pending with no lock out on the person entity"). The offer flow already does this: an Accept from a user with no MFA records consent and seats nobody until their first enrolment (`0031_offers.sql`, `app.seat_claimed_invitations`; `0028_role_raise_refusal.sql` for the older invitation path), so they hold no shared seat and their own Person is untouched. The Principal's words: "This might have been made irrelevant now that we ensured that there was an Accept/Decline process", and on names, "keep the count".
**Alternatives considered:** opening the own Person during a pending reset; names of locked entities. Each would have needed an accepted-risk entry; neither is taken.
**Approved by:** the Principal, 2026-12-08.

### 2026-12-09 — Loops are sized to risk, and CI is the gate
**Decision:** Each Implement→Validate loop runs at one of three tiers (Full, Standard, Light; `process/WORKFLOW.md` → Loop tiers), the whole suite runs in CI and the PR's last run on the head sha is the only run that must be green, a count or list in a test is read from its source, and builder and qa message each other directly in a Standard loop. One local run stays: a loop that adds a migration runs every `tests/db` file, and a loop that adds or changes pages runs the whole e2e suite, once, before the PR (the Principal, 2026-12-10: that run caught a stale fixture or an older spec on POLY-91, POLY-110, POLY-65 and POLY-210, each of which would have cost a CI round).
**Why:** POLY-110 took 4 h 25 min, $159, 112 commits and six teammates, most of it serial local container runs, six-way relays and hand-typed counts, while CI ran every suite in parallel in about 15 minutes. Eleven POLY-M2 issues and eight milestones remained.
**Alternatives considered:** keep the full treatment for every loop (the cost above); drop reviews on ordinary features altogether (a Standard loop keeps one reviewer, and seceng's review still follows the diff, not the tier).
**Approved by:** the Principal, 2026-12-09 (direction and the tier of each open POLY-M2 issue, recorded in `process/cairn/milestones/POLY-M2.md`).
**Supersedes:** the `gate=full` local gate of POLY-143 (the gate class now decides only whether one dispatched run precedes the PR).

### 2026-12-10 — The General Ledger is the base; the layer order becomes eight layers (POLY-210)
**Decision:** Everything is built on the General Ledger. Transaction import and custodial accounts are a convenience on top of it, never a requirement. The layer order is L0 Platform, L1 Identity, L2 Reference data, L3 Books (ledger, securities), L4 Sources (import and adapters), L5 Posting, L6 Insight, L7 Delivery (ARCH §2.1). A manager adds an account by hand in any class, and the database guard on accounts refuses only what would break the books.
**Why:** Some banks have no aggregator, and a loan, cash in a safe, a boat or a payable never has a feed. A ledger that depends on import for its accounts cannot hold them.
**Alternatives considered:** keeping import below the books (the order as built); widening the three-shape account guard of POLY-65 case by case (each new kind of account would need a ruling).
**Approved by:** the Principal, 2026-12-10.
**Supersedes:** kickoff §2.6, which placed import as the lowest non-infrastructure layer. The kickoff record is not edited. The change is a relabelling: no package's allowed imports change.

### 2026-12-10 — The Principal's decisions on accounts added by hand (POLY-210)
**Decision:** (1) Manual journal entries are their own loop, POLY-211, straight after POLY-210 and ahead of POLY-63. (2) An account nothing has ever used can be removed; an asset, liability or equity account can be made inactive only at a zero balance, an income or expense account at any time. (3) Move and renumber are filed (POLY-212). (4) No tax tags outside income and expense accounts; an account's tax status is a tax wrapper on the custodial account (POLY-207). (5) Cash on hand counts in Allocation's Cash, and a crypto wallet the owner holds counts under Alternative; neither is a custodial account. (6) A feed linked to a hand-added account starts at a date the manager picks (filed on POLY-77). (7) Names are unique among siblings only. (8) One "Add account" control everywhere asks "Is it held at a bank, brokerage or other financial institution?"; Yes opens the custodial dialog, No adds a plain account, under Credit cards too. (9) On the General Ledger page the word is "account"; Transactions keeps "category". (10) The custodial type is labelled "Crypto exchange".
**Why:** Each keeps the ledger general. The Credit cards refusal first ruled was withdrawn because it guarded a user's mistake and not the books. A wallet the owner holds is not held at an institution; an exchange is.
**Alternatives considered:** recorded with each question on `process/cairn/issues/POLY-210.md` and in the inventory's §9.
**Approved by:** the Principal, 2026-12-10.

### 2026-12-10 — Income and expenses reach equity on read; no closing entries are posted (POLY-210)
**Decision:** The balance sheet computes Retained earnings (everything before the calendar year) and Net income (the year to date) when it is drawn. No closing entry is posted (ARCH §3.2; ruling §7).
**Why:** A posted yearly close would add a system-made entry to every entity's hash chain and needs period locking, which is deferred. An income or expense account therefore never returns to zero, which is why such an account may be made inactive at any balance.
**Alternatives considered:** posted year-end closing entries.
**Approved by:** the architect's ruling, put to the Principal on 2026-12-10 after they asked about closing entries; they raised no objection. POLY-211 carries a criterion to bring it back to them if manual entries change the answer.

### 2026-12-12 — Journal entries by hand: the Principal's decisions and the lead's calls (POLY-211)
**Decision:** (1) The Principal: the dialog is titled "New journal entry", each line states its account's normal balance in its sentence ("Normal balance Cr · What you owe on Car loan goes down by $407.50."), and an inactive account is said in the line's text, with no badge. (2) The Principal: contra accounts are their own issue, POLY-215, to run before POLY-206; this loop reads the normal balance and the opening balance's sign from the stored `normal_side`, so both follow when POLY-215 lets the field differ from the class. (3) The lead, on the architect's recommendation: the Journal ID popover on imported rows and the reserved names "Retained earnings" and "Net income" go to POLY-206.
**Why:** (1) and (2) are the Principal's reading of the drawn screens on 2026-12-11. (3) each needs the General Ledger tab, which POLY-206 builds.
**Alternatives considered:** a Dr/Cr badge and an Inactive badge (drawn, then replaced by text at the Principal's word); a contra flag in this loop (a second schema change and a rewrite of the account shape guard beside a new write path).
**Approved by:** the Principal, 2026-12-11 ("agree with 1. and 2."), for (1) and (2); the lead for (3).
**Open with the Principal at the pull request:** ruling Q1 (entries with no marker get only the older line check; seceng and the architect recommend accepting it for this loop with the guard test, the database form on POLY-189), which is a risk acceptance and holds the merge; ruling Q3 (future-dated entries are refused); ruling Q5 (a request key so a retry never posts twice); a starting balance for a linked bank or card account; an explicit answer on computing year-end equity on read.

### 2026-12-12 — Hand entries: the unmarked-entry gap accepted for one loop; linked accounts open next; period close filed (POLY-211)
**Decision:** (1) The Principal accepts ruling Q1 of POLY-211 for that loop: an entry with no marker gets only the older line check; the control is the guard test `tests/layers/poly-211-unmarked-writers.test.ts`, and the accepted-risk entry is in SECURITY. (2) POLY-211's refusal of hand entries on linked accounts is too strict. POLY-216 opens them next, ahead of POLY-206: hand adjustments against a named reconciliation account, an opening balance before the feed, the duplicate warning, and the database form that refuses an unmarked entry. (3) Cash in Transit gets a "resolve transfer" action and no free hand lines. Opening Balance Equity and the realized-gain accounts stay closed; adjustments to gains go through a manual lot adjustment (noted on POLY-67). (4) POLY-217 is filed for period close: locking, stored period balances, and a per-entity fiscal year start, to be built before POLY-M5.
**Why:** (1) no route reaches the gap, and the hand-entry checks are reworked in POLY-216. (2) the Principal's three cases: plugging a holdings discrepancy, events the feed never shows (bond premium amortisation), and history before the aggregator's window. (3) each of those accounts mirrors a sub-record (transfers in flight, lots), and a bare line leaves a number the sub-record cannot explain. (4) without locking, a back-dated entry changes a past year's equity; a balance sheet reads the whole ledger.
**Alternatives considered:** building the database form before the merge; widening POLY-211 before the merge (reopens a ruling and twelve security conditions on a build that passed); leaving the gap as the way in for linked accounts (unlabelled and unchecked entries); posted closing entries (not chosen; computing equity on read stands, the Principal having had it explained on 2026-12-12).
**Approved by:** the Principal, 2026-12-12 ("merge it as built"; "a resolve transfer is the better option"; "go with your rec of filing one issue" for period close). The order of POLY-216 ahead of POLY-206 is the lead's recommendation, not yet confirmed.

### 2026-12-14 — qa-engineer, backend-lead and frontend-lead run on opus at medium effort
**Decision:** `.claude/agents/qa-engineer.md`, `backend-lead.md` and `frontend-lead.md` are retuned to `opus`, `effort: medium` (from `sonnet` at `high`, `medium` and `medium`); the assignments table in `WORKFLOW.md` → Tuning Agents per project now lists what all ten agent files hold.
**Why:** The Principal's direction: the three teammates that carry every Implement→Validate loop move to the stronger model, with effort held at medium. The table had also fallen out of step with the files for `seceng` and `ux-designer`, and did not list `mcp-broker`.
**Alternatives considered:** Leave them on `sonnet` (the template default); keep `qa-engineer` at `effort: high` on opus.
**Approved by:** richmosko

### 2026-12-14 — Correcting imported entries: the Principal's decisions (POLY-219)
**Decision:** (1) The database itself moves every bank link and draft of a corrected entry to its replacement; the route does not (ruling X5). (2) A grouped entry is corrected whole, never ungrouped (Q4); a category change on Posted is one action with a confirm (D1); the bank's line is locked and its amount, account and memo never come from the request; the explanations in the Correct entry dialogs sit behind an (i) popover, in hand dialogs too (D12). (3) The refusal for a closed bank account is removed (Q1 withdrawn): nothing in the app closes a bank account. (4) The popover for a matched transfer stays in the build although no transfer can be made until POLY-71. (5) Every toast in the app gets a close control and an 8 s timeout, and a refusal does not time out. (6) Splitting and combining posted entries is a new issue, POLY-222, in POLY-M2, split first; a wrong transfer match is a criterion on POLY-71 that points at it.
**Why:** (1) the stronger of two forms put to the Principal: a link left on a reversed entry is then impossible by construction and not by the caller's care. (3) the decision had rested on a false premise that an account could be reactivated; the line guard already refuses the case with 409. (4) a built screen stays when a planned issue will reach it. (5) one shared component had the fault at five sites, found on the Principal's walk. (6) one mechanism serves split, combine and a wrong match; split is needed today because grouped entries exist.
**Alternatives considered:** the route moving the links itself; returning a wrongly matched transfer to For review (breaks the rule that a posted bank transaction never returns to review); one replacement entry holding both transfer legs (cheaper, but no separate entries); a correction-only toast.
**Approved by:** the Principal, 2026-12-13 and 2026-12-14 ("approve the stronger option"; "as drawn and recommended selections for all"; the walk findings; "your rec sounds good"). The app-wide scope of (5) and the 8 s are the lead's and the designer's calls, put to the Principal without objection.

### 2026-12-14 — Ungrouping posted entries: the Principal's decisions (POLY-222)
**Decision:** (1) Regrouping ships as two loops: POLY-222 splits a posted entry that holds several bank transactions into separate entries; combining several entries into one is POLY-223. (2) The action is named "Ungroup" (dialog "Ungroup entry", badge "Ungrouped", trail "Ungrouped by"). (3) The manager chooses which bank transactions go together: the request names the grouping and nothing else about a bank line, and the database refuses a grouping that leaves a bank line behind, crosses entities or mismatches amounts (seceng's P6). (4) The dialog opens with every bank line in its own entry (D3); each new entry takes one category, and dividing it further is Correct entry afterwards (D4). (5) An entry whose bank line does not match its bank transaction exactly shows Ungroup disabled with the reason up front, not a refusal after the attempt (D8). (6) A matched transfer can be ungrouped, each leg going to Suspense. (7) Every new entry in the Ungroup dialog starts in Suspense, whatever the original's category; the manager may choose a category there or post and use Correct entry.
**Why:** (1) combining needs a second version of the ledger chain, a larger change than splitting, so each ships and is reviewed alone. (3) widens the POLY-219 decision that the database moves every link itself: in a split only the manager knows the grouping, so the database checks the choice in place of making it. (5) a control that cannot work says so before it is pressed. (6) the Principal's own proposal on the POLY-219 walk: it corrects a wrong match while the ledger still balances and the reconciled balance stays right. (7) one default for every ungroup: a quick generic ungroup, then Correct entry for the category.
**Alternatives considered:** one loop for split and combine; the name "Split" (already means dividing one transaction across categories); the dialog opening with every line still in one entry; categories divided inside the dialog; refusing an unmatched entry only on submit; returning a wrongly matched transfer to For review.
**Approved by:** the Principal, 2026-12-14 ("two loops"; "go with all recommendations", on the drawing at `7c08b8e9` and seceng's P6). (7) is the Principal's on the walk of the built page, 2026-12-14 ("Can we make this the default selection when the ungroup pop-up is called?"); it replaces the drawn pre-fill of the original's category (D5) and removes the inactive-category state (D7).

### 2026-12-14 — Viewers see tax treatment in an entry's trail
**Decision:** The trail of a corrected or ungrouped entry shows the category's tax treatment to viewers, as it does to managers. Built on POLY-218.
**Why:** Viewers already see the treatment under each row's category on the Posted page; the trail hid it only because the read sent viewers less data, not by decision.
**Alternatives considered:** leaving the trail as built (inconsistent with the rest of the page).
**Approved by:** the Principal, 2026-12-14 ("viewer question: show it"). The Why wording is the lead's.

### 2026-12-14 — Sandbox for teammate shells: tracked as POLY-224, off until its fixes land
**Decision:** The OS sandbox for shell commands is the chosen way to stop a teammate's shell writing outside its worktree. It stays off until POLY-224 fixes what it breaks: teammate git identity, `pnpm install`, `gh`, SSH and teardown.
**Why:** A one-session trial showed it confines a teammate's shell as wanted, and that with those five broken each would need a retry outside the sandbox, which wears the wall down by habit.
**Alternatives considered:** leaving it on with per-command retries outside it; a hook that reads each shell command (best-effort, kept as the fallback).
**Approved by:** the Principal, 2026-12-14 (asked "Shall I go ahead with option A as a trial", answered "1. yes"; on the recommendation to turn it off and file the fixes, "let's go with your rec"). The Why wording is the lead's.

### 2026-12-15 — The open milestones are re-cut into smaller ones
**Decision:** The 61 open issues of POLY-M2 through POLY-1.0 are re-cut from 6 milestones into 19, each of 2 to 6 issues with one theme, a definition of done the lead can check, its parallel lanes, and the Principal's decisions it needs before a run. Existing ids keep a slice, so the design docs' references still resolve; new siblings take a letter (POLY-M2a, M2b, M2c, M3a, M4a, M6a, M6b), and the POLY-1.0 stories become POLY-M7 to POLY-M12, leaving POLY-1.0 the GA gates. POLY-1.1, 1.2, 1.3 and POLY-D are unchanged. Delivery autonomy stays `stop-at-merge`; the Principal grants `self-merge-within-milestone` one named milestone at a time.
**Why:** POLY-M1 and POLY-M2 each ran for weeks with a gate at every merge. A milestone small enough to be understood whole, with its decisions taken up front, is the unit the Principal can hand over to run unattended. Parallel lanes are limited by database migrations and shared guards, so each milestone names which issues run in turn.
**Alternatives considered:** keeping the 6 milestones and granting self-merge on them as they stand (too large and too mixed to grant whole); renumbering every milestone in run order (breaks the ids the design docs cite).
**Approved by:** the Principal, 2026-12-14 ("yes please. And while you are at it, please do the same trimming/scoping exercise for the other already defined Milestones"), on the lead's six-milestone cut of POLY-M2 and POLY-M3. The cut of POLY-M4 through POLY-1.0 is the lead's, put to the Principal in this PR.

### 2026-12-15 — Self-merge granted for POLY-M2
**Decision:** The lead drives POLY-M2 (POLY-223 at the Full tier, POLY-63 at the Standard tier) to its close and merges each PR once its verdict and CI are green, with the two loops run side by side. The standing setting stays `stop-at-merge`; the grant ends when POLY-M2 closes.
**Why:** The first run of the smaller milestones cut the same day, on the two issues that close POLY-M2's definition of done.
**Alternatives considered:** a grant per loop, as before.
**Approved by:** the Principal, 2026-12-14 ("grant self-merge for POLY-M2 at those tiers"). The stops are the lead's and were put to the Principal in the plan: a new or accepted security risk, a loop past twice its estimate, a scope cut after a second review round, a main build that stays red.

### 2026-12-15 — Combine posted entries: how it works
**Decision:** A manager combines two or more posted imported entries of one date into one entry (POLY-223). Each original is reversed, every bank transaction moves to the combined entry, and a link table (`journal_entry_original`, many to one) records where it came from. New ledger rows carry chain version 2, whose hashed form adds the count and ids of the originals; version 1 rows stay valid, and a row claiming version 1 after the cut-over is refused. The dialog carries the line editor; Ungroup is unchanged. A combine may net to $0.00, holds at most 200 bank transactions, and may include a hand entry of the same date. The trail lists each earlier entry once, at its smallest depth. The restore drill picks its verifier and its trigger list by the restored database's own migration count. The action is named "Combine".
**Why:** One purchase often arrives as several bank lines; the ledger should hold it as one entry without losing which lines it came from, and without weakening the hash chain or the drill on older backups.
**Alternatives considered:** editing the originals in place (breaks append-only); a second chain for combined entries (two verifiers for one ledger); one fixed drill trigger list (every backup taken before migration 0058 would fail the drill); a trail that repeats an entry per path (grows as 2^k on a combine and ungroup chain).
**Approved by:** the lead under the POLY-M2 grant, on the architect's ruling and Addenda 1 to 3 with seceng's conditions SC1 to SC14 (`process/cairn/reviews/POLY-223/`); the Principal confirmed the line editor in Combine and the name on 2026-12-15 ("that works", "That's fine for now").

### 2026-12-15 — The selection bar on Posted is docked at the bottom
**Decision:** The bar that carries "Combine into 1 entry" and its help line sits in a dock after the list, sticky at the bottom of the screen at every width (DESIGN 0.52.0).
**Why:** Drawn above the list, the bar pushed every row down on the first tick and scrolled out of view; the lead hit both in the browser walk of the built screen.
**Alternatives considered:** reserving the bar's space above the list (fixes the shift, not the scrolling); a follow-up after merge (ships the feature's main action in a known-bad place).
**Approved by:** the lead under the POLY-M2 grant, on ux-designer's ruling (must-fix, `design-check.md`).

### 2026-12-15 — POLY-M2a: inputs issue first, tiers set, search and sparklines moved out
**Decision:** POLY-M2a starts with POLY-232, a drafting issue: the product-manager drafts candidate category lists for the Trust and Corporation chart templates and the ux-designer drafts options for the contra toggle's wording, and the Principal picks from each. POLY-209 and POLY-215 wait on it. Tiers: POLY-215 and POLY-212 Full, POLY-209 Standard, POLY-218 Light. POLY-225 (header search) and POLY-226 (dashboard sparklines and last-fed) move to a new milestone, POLY-M2d, which runs after POLY-M2a and before POLY-M2b.
**Why:** The two inputs are domain and wording calls that are the Principal's, and choosing from drafted options is quicker than writing them. With the three issues added from POLY-63 the milestone held 8; the two moved out are not about the chart of accounts, and search alone is a Full loop.
**Alternatives considered:** the Principal writing the lists and the wording unaided; leaving all 8 issues in POLY-M2a; moving search to POLY-M3, where ARCH places it.
**Approved by:** the Principal, 2026-12-15 ("have the PM draft some options for me to choose from. Make that an Issue to run first on M2a"; "have the UX designer draft some options. File it as another task on same Issue"; "accept your tiers"; "yes... split them out before M2b please"). Reading "before M2b" as the new milestone's place in the run order is the lead's; the architect's and product-manager's review of the move was not run.

### 2026-12-16 — One report per turn: a teammate's closing text is its report to the lead
**Decision:** A teammate's closing text is its report to the lead (at most 8 lines and 1,200 characters); `SendMessage` to the lead is for news that cannot wait for the end of the turn, and teammates settle details with each other. A `loop-helper` agent (`sonnet`, `medium`) takes the lead's routine reading and record keeping. It replaces the 500-character closing rule of 2026-12-14.
**Why:** The lead re-reads its whole conversation at each step, on the most expensive model. A direct message followed by an idle notification is two interruptions for one report, and an idle notification carries the closing text whole (POLY-236 trial).
**Alternatives considered:** a hook on the lead's side that drops duplicate idle notices: tried, it does not run on teammate traffic; the old 500-character cap, which keeps both deliveries.
**Approved by:** the Principal, 2026-12-16 ("approve, build all three changes in POLY-236").
**Supersedes:** 2026-12-14 — A teammate's closing text is one line; 2026-12-14 — A teammate's closing text: a hard cap of 500 characters.

### 2026-12-18 — POLY-253: the provider-account map limit is 60 a minute
**Decision:** The `map` rate limit is 60 per user per minute (180 per address), the same as `account`. The connect window keeps one request per provider account on Save.
**Why:** Save sends one map request per provider account, so at the default of 10 a login that shares 11 or more accounts could never be saved in one press (found by qa-engineer on the built window). The 10 was the default for every action, never set for this route. A link is guarded by the role check, the linked-connection check and step-up on every request; the limit only brakes a confirmed owner on their own entity.
**Alternatives considered:** one batch route per Save with the limit left at 10: a new write path to build and review, against the loop's plan, for little added protection.
**Approved by:** the Principal, 2026-12-18 ("yes, raise the link limit to 60").

### 2026-12-18 — POLY-204: imports follow a per-entity schedule; limits are per provider
**Decision:** The worker checks every 60 seconds which connections are due. A connection is due when its entity's schedule says so (Every 6 hours by default, Every 12 hours, Daily, Off), when a Sync now request is open, or when a first import is pending, whatever the schedule. Each provider declares its own allowance; Sync now and first imports stop while 4 runs a day remain, reserved for scheduled imports. Every member reads the schedule; managers and owners change it. A provider account is not tracked until the user chooses it.
**Why:** With live feeds the allowance belongs to the provider, so one shared floor would be wrong for each of them, and a user-caused run must not use up the room scheduled imports need. Mapping a feed is the user's explicit act, so its first import runs under Off. A viewer needs the value to know why nothing arrives.
**Alternatives considered:** a second job for Sync now (new grants for no gain); the schedule hidden from viewers (the ruling's first form); Sync now allowed up to the full allowance (one manager could stop a day of imports: seceng SC5); committing the batch row before the provider call now (deferred to POLY-77 as a blocking condition, since only in-process fakes exist).
**Approved by:** the lead under the Principal's grant for this loop ("You are authorized to make decisions... just give me an executive review summary before merge", 2026-12-18); the schedule's four choices by the Principal, 2026-12-17.

### 2026-12-19 — POLY-196: untrusted import bytes are parsed in a container with no network, and the worker trusts nothing it says
**Decision:** Provider responses and import files are parsed by a `parser` service that has no network (`network_mode: none`), no secret, no database socket, a read-only root, a non-root user, 160m of memory with no swap and 32 tasks. The worker reaches it over a unix socket on a shared directory; a fresh child handles each request and marks itself the kernel's first out-of-memory victim. The answer is a stream of frames, and the worker enforces every size, row and time limit itself, validates every row after a matched end frame, and writes nothing before it. Any refused row fails the whole batch with a stored code and count. The compose lint and the box guard accept `network_mode` only as `none`, only for services in one `noNetwork` list.
**Why:** A parser reads bytes an outside party controls, so a fault in it must reach nothing: no credentials, no database, no network, and no state carried from one entity's import to the next. A streamed answer keeps memory flat as input grows (101.8 MiB peak at the 8 MiB cap, measured); the first build held whole bodies and was killed inside its own caps. A single owner for the child's lifecycle replaced bookkeeping that had exited the service three ways.
**Alternatives considered:** a network alias with no route (weaker than no network at all; the guard rule was narrowed instead); a child per request with no long-lived server (slower, and the leftover check needs an owner); validating rows as they arrive (no gain: all-or-nothing holds either way); counting a repeated id within one answer as a duplicate (none of the test feeds repeats one; rechecked for OFX in POLY-77); a 128m limit (4 MiB short of the 32 MiB spare rule); exempting the health check from the leftover scan by name (a hiding place; ancestry is used).
**Approved by:** the lead under the Principal's grant for this loop ("approve, dispatch the team with the same grant", 2026-12-18); the isolation method (option e3) by the Principal, 2026-11-13 (POLY-145).


### 2026-12-19 — POLY-221: an account added from a linked bank account is created and linked in one request
**Decision:** The connect window's "Add a new account" sends one request that creates the custodial account and maps it, matched on the provider account under a per-entity advisory lock; a repeat with equal fields answers the existing mapping, and a repeat with a different feed start is refused as `already_linked` and writes nothing.
**Why:** A lost answer followed by a second Save made a second account. Matching on the provider account also holds for two tabs and two members, the normal case with live feeds, and needs no migration and no stored key.
**Alternatives considered:** An idempotency key on the create (covers one window's retries only, needs a table and a sweep); answering 200 on a changed feed start (drops the change silently); answering `feed_open` (its card text is false here).
**Approved by:** team-lead under the Principal's grant of 2026-12-19; seceng review pass

### 2026-12-19 — POLY-256: chromium e2e runs as four shards, and a change to the e2e job's own inputs runs it
**Decision:** The chromium e2e suite runs as four shards (was two), with the leg guard's cap and its warn and fail lines unchanged. The change filter switches the e2e legs on for a change to `ci.yml`, `infra/ci/leg-budget.mjs`, `infra/ci/slot-waits.mjs`, `infra/ci/budgets.json` or `apps/web/playwright.config.ts`. The tests/db battery gets a rebalance of its three shards first, then a fourth shard, when it passes 850 s locally or 12.0 minutes on any CI shard.
**Why:** Shard 2 ran at 92% of the line that fails the job. Three shards measured 4.3, 5.3 and 5.4 minutes against a 5.6-minute target while steps vary by a minute between runs; four measured at most 4.9 over three runs, and leave room for the browser tests still to come. The PR that changed the e2e matrix did not run it, because the filter left `ci.yml` out of the e2e key.
**Alternatives considered:** Rebalancing two shards (an even split is 6.5 minutes each); three shards (no margin); raising the guard's lines (hides growth); keying e2e on all of `infra/ci/` and `.github/workflows/` (runs e2e on every tracker PR).
**Approved by:** team-lead under the Principal's grant of 2026-12-19

### 2026-12-20 — POLY-243: the chart has five top levels, with Expenses over the three tax groups
**Decision:** Every chart has five top levels: Assets, Liabilities, Equity, Income and Expenses. Expenses takes 5000 and holds only the three tax groups; the investment group is 5010, and 6000, 7000 and every category keep their numbers. The 3000 level stays "Equity" on every template. Person, Trust, base and bare templates name the groups "Investment expenses", "Deductible expenses" and "Non-deductible expenses"; Corporation keeps "Operating expenses", "Deductible contributions" and "Non-deductible expenses". Guards read the tax group on an account's path. Migration 0067 reshapes templates and every entity in one transaction, switches two named guards off around two statements and proves them back on before commit, and writes one `chart.reshaped` audit event per entity. It refuses to run over out-of-block numbers or a purged entity that still holds accounts.
**Why:** The Principal asked for the five standard account classes at the top. Numbering Expenses keeps "number order is tree order" at twelve sort sites. One name for Equity now leaves per-type names (POLY-257) as a single later rename. The short names fit phone pickers and carry no tax meaning, since treatment comes from the tax tag. A window inside the migration's own transaction leaves nothing standing; a migrator-only branch in the guards would stay open to later code.
**Alternatives considered:** Expenses outside the number order; renumbering the whole expense block; "Equity (Capital)" everywhere; the short names on Corporation too; a lasting migrator exception in the guards; a reverse migration written now.
**Approved by:** the Principal, 2026-12-19 (decisions 1A, 2A, 3B; the migration plan; rollback after deploy accepted with a staging run first and a fresh backup before production)

### 2026-12-20 — POLY-262: one tree picker without account numbers; debits first on posted views
**Decision:** The account picker is one tree used everywhere: five top levels always drawn alike, any parent opens and closes, one indent step per level (24px desktop, 16px phone; the chart keeps 42px and 12px), long names cut with an ellipsis, and no account number in the list or the closed field (a search by number shows the number on its match). In the line grids the desktop list runs from the Account field to the Credit column's right edge. A top level with nothing to choose opens to one muted line. The tree is built from ids: two reads gain `parentId`, and the in-between parents go to managers only. Read-only views of a posted entry list debits first, credits below and indented; forms and previews keep entered order; stored lines, hashes and exports do not change.
**Why:** The Principal reported three looks for the top levels, names wrapping in a small list, and a first level with no indent. Names carry the picker on a phone, where a number column costs about 80px a row. Building the tree from path names breaks on a name holding the separator or two equal paths, and gives a parent no id to choose it by.
**Alternatives considered:** Numbers kept in the list (layout A); parents rebuilt from path names with no read change; an empty top level hidden; picker steps equal to the chart's; debits first on forms too.
**Approved by:** the Principal, 2026-12-20 (the drawing, layout B, the wider list); team-lead under the Principal's grant of 2026-12-20 for the rest

### 2026-12-20 — The issues left without a milestone after POLY-M2c go to POLY-M2b and POLY-D
**Decision:** POLY-255 (box memory caps), POLY-251 (sign-in pool), POLY-257, POLY-259 and POLY-263 (chart follow-ups) join POLY-M2b, whose definition of done gains a line for each. POLY-252, POLY-254 and POLY-264 join POLY-D (Workflow Tooling).
**Why:** POLY-M2b is the next product milestone. The chart follow-ups share code and run as one loop that waits on nothing in it; the sign-in fix sits beside the MFA follow-ups; the memory caps should be measured before POLY-193 adds work to the box. The other three are tooling and test faults, which POLY-D already holds.
**Alternatives considered:** all eight in POLY-M2b; a new small milestone for the chart follow-ups; POLY-255 in POLY-D.
**Approved by:** the Principal, 2026-12-20

### 2026-12-21 — POLY-224: the shell sandbox is on; four limits accepted, three closed by further work
**Decision:** Claude Code's shell sandbox is switched on for every session in this repository (the Principal's commit, PR #277). Colima's shared folders are narrowed to exclude the home folder. `strictAllowlist` is set in the Principal's user settings. The shared pnpm store is replaced by a store per checkout (POLY-267). Accepted as SECURITY C-99 words them, once the sandbox-on probe passes: the GitHub token is readable by a sandboxed command; the localhost board and docs servers act for any local caller; code a teammate commits under hooks runs outside the sandbox once the lead pulls it; a teammate's shell can write the main checkout before it enters and after it leaves its worktree. Not accepted: a teammate's write to the metrics worktree's git config, which the probe must show refused.
**Why:** Four times a teammate wrote to the main checkout from the shell after its file tool refused. The sandbox stops that careless route. It is not a security boundary, so each route it leaves open was put to the Principal with its mechanism and the stronger option.
**Alternatives considered:** A `PreToolUse` hook refusing writes outside the worktree (best effort only); excluding `gh` or `ssh` from the sandbox (either runs any command unsandboxed); leaving Colima's default mounts (any container could write anywhere under home); accepting the writable shared store.
**Approved by:** the Principal, 2026-12-21

### 2026-12-22 — POLY-224: the sandbox's host list stays in the Principal's user settings, all four hosts
**Decision:** `strictAllowlist` stays on, and the four hosts a sandboxed shell may reach (`github.com`, `api.github.com`, `registry.npmjs.org`, `staging.polycarpic.com`) stay in the Principal's user settings (option A in `process/cairn/reviews/POLY-224/strict-allowlist.md`; Addendum 14 of the ruling). The project's own list stays in `.claude/settings.json`, where it has no effect while `strictAllowlist` is on.
**Why:** With `strictAllowlist` on, Claude Code ignores a repository's host list, so only a list in user or managed settings counts. That keeps the property that no commit and no automated approval can add a host. User settings reach every project on this Mac, so any other sandboxed project can reach the same four hosts. The Principal kept staging on the list because the lead's unattended staging check after a deploy is a common flow, and staging's added reach is small: the basic-auth prompt, which any unsandboxed program here already reaches.
**Alternatives considered:** Removing staging from the user list (seceng's recommendation: each staging web check becomes a command the Principal pastes); turning `strictAllowlist` off (the classifier could approve any host per command, and a commit could add one); a polycarpic-only settings file passed at launch (a launch without the flag silently loses the lock; unmeasured).
**Approved by:** the Principal, 2026-12-22

### 2026-12-22 — POLY-224: GitHub's CI log hosts join the user host list, by exact name
**Decision:** The Principal's user host list also holds `results-receiver.actions.githubusercontent.com:443` and GitHub's 140 `productionresultssa<N>.blob.core.windows.net:443` hosts (Addendum 15 of the ruling; applied 2026-12-24, 145 hosts in all). The probe's L13 admits exactly those forms. The Python suites also print `::error` annotations in CI, readable without a log.
**Why:** With the sandbox on, the lead could no longer read a CI log, which is how a red build gets diagnosed. Exact names on port 443 give that back without opening Azure storage at large.
**Alternatives considered:** A wildcard `*.blob.core.windows.net` (any storage account anyone creates becomes reachable); annotations alone (they cover the Python suites only); the Principal pasting logs (not workable from a phone).
**Approved by:** the Principal, 2026-12-22

### 2026-12-24 — POLY-224: doc PDFs render in CI; phone approvals are trialled now and built later
**Decision:** The doc PDFs are rendered by `.github/workflows/pdf.yml` (push on a render input, or dispatch; read token only) and fetched by `scripts/pdf-fetch.sh`, so the export needs no command outside the sandbox. The approval-prompt trial ran in this loop (`process/cairn/reviews/POLY-224/phone-approvals-trial.md`, Addendum 18). The wrapper that would let a few named commands leave the sandbox on the Principal's approval is POLY-271, in or after POLY-269's loop.
**Why:** The Principal often drives the session from a phone over Remote Control, where a `!` line does not run, and headless Chrome cannot start inside the sandbox on this Mac. Once the PDF export is in CI, the wrapper would carry only a rare pull, so it does not justify its review cost in this loop. The trial showed the gate holds: an `ask` rule prompts on every run in auto mode, a No stops the command, and the prompt can be answered from the phone.
**Alternatives considered:** Raw commands on the sandbox's exclusion list (seceng ruled them out; each can run anything); building the wrapper now (most of its use disappears with the PDF move); CI committing the PDFs itself (needs a write token in CI).
**Approved by:** the Principal, 2026-12-24

### 2026-12-25 — POLY-224: the user-wide host list is accepted
**Decision:** The Principal accepts that the sandbox's host list, being in user settings, applies to every sandboxed project on this Mac and can be changed by any unsandboxed process running as him. The acceptance covers the GitHub token: a sandboxed command in any such project can read it and send it out through `github.com`, and the npm registry is a similar outlet. `strictAllowlist` stays on.
**Why:** In the Principal's words: "It's imperfect but it does it's job of 'sandboxing' to prevent something accidental from happening. Something purposefully malicious is probably out of scope for this tooling." Turning `strictAllowlist` off would not remove the dependence on user settings and would add ways to widen the list.
**Alternatives considered:** Turning `strictAllowlist` off (user settings still merge in; a local file and auto mode could add hosts); managed settings, which need an admin password to change (follow-up, unverified); running the probe at every session start to catch drift (follow-up).
**Approved by:** the Principal, 2026-12-25

### 2026-12-25 — The shell sandbox is switched off
**Decision:** Claude Code's shell sandbox is off for this repository, as it was before 2026-12-21. The Principal switched it off with a local settings file on 2026-12-25; POLY-274 removes the `sandbox` block from `.claude/settings.json` and makes SECURITY, WORKFLOW, the skills and the tests describe that state. Kept from POLY-224: doc PDFs rendered in CI and `scripts/pdf-fetch.sh`, the `::error` annotations for the Python suites, the test gates that skip only inside a sandboxed shell, `install.sh`'s temp-folder guard, the worktree identity hook, and Colima's narrowed shared folders. POLY-271 and POLY-273 are closed as not needed.
**Why:** In the Principal's words: "I'm doing waaaaay too many things by hand for this project to execute well", and "I don't care about the security anymore. We need the same capability as before we went through the sandboxes. Whatever needs to happen to undo it, we undo it." With the sandbox on, a pull of any commit touching `.claude/skills`, worktree removal, a metrics commit, SSH to staging and the box install each needed a command from him at the Mac, and he often drives the session from a phone, where none of them can be run. He had set its purpose the same day as preventing accidents, not stopping a purposeful attacker.
**Alternatives considered:** A named list of commands allowed out of the sandbox, the risky ones behind an approval tap answerable from the phone (the lead's recommendation; every new hands-on step would still need a settings change); seceng's single wrapper command (covered only the pull); turning `strictAllowlist` off (it governs network hosts only and unblocks none of these steps).
**Approved by:** the Principal, 2026-12-25

### 2026-12-25 — POLY-276: review, merge and script rules for the skills-flow pilot
**Decision:** Three rules hold for the POLY-S pilot (POLY-280), where one session works one issue with no teammates. (1) Review: a change that touches a high-risk path gets a read-only reviewer in a fresh context, given the diff and the acceptance criteria and not the author's reasoning. Every other change is reviewed by its own session against the criteria, with CI and the planted-fault script as the check. The high-risk paths are auth, tenancy and RLS, ledger posting and money, secrets, imports, migrations, and box operations (`infra/ops`, deploy). (2) Merge: a pull request that touches none of those paths merges once CI is green on its head, and the lead tells the Principal afterwards. A pull request that touches one waits for the Principal's word, after the reviewer has passed it. Risk acceptances and every action on the box stay the Principal's in both cases. Nothing merges red. (3) Scripts: the first time a checklist rule is broken it goes into that skill's Gotchas; the second time it becomes a script or CI check before that issue closes, and a rule no check can catch stays as prose and is marked so. Loops run with the agent roster keep today's rules until the pilot's decision.
**Why:** The Principal chose each on 2026-12-25 from three options, for speed of development. The baseline (`process/cairn/reviews/POLY-275/baseline.md`) shows Light loops at 9 to 23 commits and 2 to 8 CI runs, and the wait for a merge often longer than the work (POLY-269 ready at 63 minutes, merged at 793). The reviewer is kept on high-risk paths because in POLY-269, on such a path, a second context found two surviving faults that passing tests had hidden.
**Alternatives considered:** A reviewer on every pull request (safer; adds a review round to every Light change). No reviewer, CI and scripts only (fastest; the POLY-269 faults would have shipped). The Principal's word on every merge (no change in control; the wait stays). Merge on green for everything (not recommended for money, auth or box changes). A script on the first miss (a check for mistakes that would never recur). Case by case (the likeliest way for prose to grow back).
**Approved by:** the Principal, 2026-12-25

### 2026-12-26 — POLY-255: the box stays at 8 GB and the caps are cut to fit
**Decision:** The one box stays on the 8 GB plan (7,751 MiB as the box reports it). The container memory caps are cut so that every cap at once, plus 768 MiB for the host, leaves 263 MiB spare: prod postgres 2 GB (was 3), prod web and worker 512 MB (were 768), staging postgres 512 MB (was 1 GB), staging web and worker 256 MB (were 384), staging migrate 256 MB (was 512); `shared_buffers` 512 MB on prod and 128 MB on staging. The production cuts and every one-shot cap rest on no measurement under load; the Principal accepts that a production container may be killed for memory under real load before they are measured. `tests/infra/memory-budget.test.ts` keeps the sum inside the budget.
**Why:** The caps summed to 9,280 MiB against 7,751, with the host using about 720 more (`process/cairn/reviews/POLY-255/box-read.md`). In the Principal's words: "B... if it comes down to it, we can focus later on streamlining some of this."
**Alternatives considered:** Rebuilding the box at 16 GB (the lead's recommendation: every cap fits with about 6 GB spare and nothing unmeasured is cut; a higher monthly cost). Changing nothing until real imports give a load to measure (the budget stays overcommitted on paper).
**Approved by:** the Principal, 2026-12-26

### 2026-12-26 — POLY-259: the chart's treatment list reads its template through a function, with no exception to the page-read rule
**Decision:** The chart page finds the treatments that fit an entity through `app.template_treatments(type, template)` (migration 0068), a `poly_journal` definer that `poly_app` alone executes. The page statement names no table it cannot filter by its entity, and the C-97 guard takes no new exception. The page check now also names every `app.` function a listed page statement calls.
**Why:** The lookup has to go through `entity_type`, whose policy for `poly_app` reads the caller's visible entities, and C-97 forbids a page read whose time can depend on other households' rows. The Principal chose option A of three ("A"). The function was built to take the type and the template, with no member check, because that needs no new privilege: it reads system data alone, and a function taking the entity would have needed a standing read of `entity` for `poly_journal`.
**Alternatives considered:** B, read `entity_type` in the page and add three exceptions to the guard (no migration; weakens the rule for the one sensitive table). C, store the template on every entity (removes the type lookup; still one exception, and a blank template would stop meaning "the type's default"). A as first worded, a function taking the entity with a member check (a new standing read of `entity` for the ledger-writing role).
**Approved by:** the Principal, 2026-12-26 (option A; the two-argument shape is put to them with the merge question)

### 2026-12-26 — POLY-291: high-risk changes are reviewed on Fable, whatever the session's model
**Decision:** In a single-session loop, the reviewer of a change the risk script calls `high` is started with `model: "fable"`. In a Full-tier roster loop, `architect` and `seceng` are started the same way. A `reviewed` change, and Standard and Light loops, name no model.
**Why:** The Principal's request: a session run on Opus should still get the more capable model for the review of a high-risk change. Before this the pilot's reviewer inherited the session's model, and the roster's two reviewers ran on Opus (their agent files) even from a Fable session.
**Alternatives considered:** Pinning `architect` and `seceng` to Fable in their agent files (one line each; every Standard and Light loop would pay for it too). Fable for every reviewer, `reviewed` included (dearer; the `reviewed` class is screens and tests behind guards already tested). A different model family for the reviewer, for different blind spots (left for the pilot write-up).
**Approved by:** the Principal, 2026-12-26 ("ok, sounds good")

### 2026-12-27 — Convert fully to the single-session skills flow (POLY-280)
**Decision:** Every loop runs with `/work-issue` in one session with fresh read-only reviewers sized by the risk script; the agent roster is retired by POLY-281 to POLY-286, and stays available until POLY-283 lands. Two conditions come first: the whole database suite runs before a pull request, by a script (POLY-292), and a change the risk script calls high on the auth, tenancy, ledger or migrations surface gets a second fresh reviewer on Fable briefed only from a security skill and SECURITY (POLY-293). The order is held by the tracker: POLY-281, POLY-282, POLY-283 and POLY-286 are blocked by both. Until POLY-293 lands, such a change also gets a read by the `seceng` agent, started on Fable, before the Principal's merge word.
**Why:** The pilot (`process/cairn/reviews/POLY-280/pilot.md`) ran small security and box fixes at about a tenth of the Full median cost, filed no sub-issue, and its reviewer found the faults the tests would have missed. The Principal: "I'm convinced this is a better methodology... pilot run for full loop or not. Let's do B."
**Alternatives considered:**
- Convert in part, keeping the roster for Full-size loops until one is piloted (the lead's recommendation): not chosen.
- Stop and keep the roster for everything.
**Accepted without evidence:** no Full-size loop, design-first page or multi-specialist work ran in the pilot; no second role read a pilot change; nobody looked at a screen; every session ran on Fable; the domain skills do not exist yet; and no fault after merge is known only because the oldest pilot merge is under a day old and two of the changes are not confirmed on staging.
**Approved by:** Richard Mosko
**Supersedes:** the roster's phase and tier rules, as each conversion issue lands; the merge rules of 2026-12-25 (POLY-276) stand.

