# POLY-170 — seceng review of the gate-1 ruling (`ruling.md` @ 296bb285)

**Verdict: approved.** H1–H25 are all folded in (the ruling's fold table checks out item by item). No defect; nothing blocks qa-170 or backend-170.

Checked against the code, beyond the fold table:
- **The anchor row in H3 is `/second-step/send-code`** (`anchor.ts:50`), which is marked `hashes: true`. Its verify runs before the mail cap and the challenge (`anchor.ts:62–72`), so a busy answer spends neither the per-address mail count nor a challenge. The no-mailer 503 (`mailer_unavailable`) comes before the verify. Under load, step 1 can answer `AUTH_BUSY` first, and the code-first page rule in R3 handles both.
- **`x-poly-busy` never leaves the process:** H9's byte-compare against step 1's Response, which has no such header, proves it. No further test is needed.

Notes, accepted, with no change to the ruling:
- **N1.** A step-2 busy answer has already used one of the caller's BetterAuth rate-limit counts. That count is in memory and is not rolled back. So an honest user who gets 5 busy answers in a minute gets a 429 for the rest of that minute. A step-1 refusal comes before BetterAuth and uses no count. Nothing is stored and nothing is revealed. H10 ("writes nothing") means persisted state, and that is how I read it at build review.
- **N2.** Ticket admission comes before the rate limit, so a request over the limit holds a ticket briefly before its 429. The per-address share (2) bounds this, and the hold lasts a few milliseconds. Accepted.
- **N3.** The auth pool's other routes still wait for a connection with no deadline (R2). That was already true, and C-91 does not rely on it. It is not in this loop.

At build review I check the items in conditions §G, with R4.1–R4.5 as the test list, and that `docs/SECURITY/index.html` (T-106, C-91, R-36, §9) matches what was built.

**Log fields (`packages/config/log.schema.json`): approved.** Four keys are added: `queue_full`, `deadline`, `per_address` and `peak_waiting`. Each is `{"type": "integer", "minimum": 0, "maximum": 1000000}`, never a string or a number. `additionalProperties` stays false. Only the `auth.busy` line writes them, and nothing derived from an address, path, email or password goes in.
