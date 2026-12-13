# POLY-220 brief (team-lead)

Issue: `process/cairn/issues/POLY-220.md`. Tier: Full. Branch: `feature/poly-220-custodial-no-feed`.
Starting sketch (not a ruling): `process/cairn/reviews/POLY-216/architect-points.md` §6. It predates two things the issue now asks for: the feed end (criterion 4) and a deliberate move of the feed start (the Principal's criterion of 2026-12-13).

## The Principal's position, 2026-12-13
- The invariant is: no hand entry and bank transaction cover the same dates on one account. "The feed start never moves" is too strong.
- Entering itemised history before the feed start by hand is a legitimate want, with the opening balance corrected to match.
- An unlink or relink must not move the feed start as a side effect. A manager may move it on purpose.
- SECURITY R-47 (the relink floor) is accepted only until this loop; it closes here.

## Order of work
1. architect: inventory against the tree (every guard, function and read that computes the feed start or locks a custodial account; met / changes / new), pushed before the ruling.
2. ux-designer draws while the architect inventories. Open points either of you cannot settle go in `open-points.md` in this folder, one list; the lead picks each once, or carries it to the Principal.
3. architect rules against the finished design; seceng writes conditions against the pushed ruling sha, and rules every guard exemption.
4. qa and builders are spawned after the ruling review.

## Decisions that are the Principal's (bring to the lead, with mechanism and a recommendation; do not rule them)
- Who may move a feed start, in which direction, and the audit record it leaves.
- Whether the link, the unlink or the move needs step-up.
- How a feed's end date is set.
- Any risk acceptance, and closing R-47.

## Rules for every teammate
- No history or status wording in a design doc; state present facts.
- A coined term appears beside its standard industry term.
- Design: every state at phone width, and each seed-less (empty) state by name.
- Count a ruling's numbers against the tree. Read the latest GRANT and REVOKE before citing a grant.
- Messages to the lead: 8 lines at most; longer content goes in this folder, then "read <file> @ <sha>".
- Send the lead the sha that ends your stage. One container suite at a time, only on the lead's word "yours".
