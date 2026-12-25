---
id: POLY-271
title: Outside wrapper: phone-approved commands
status: cancelled
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
labels: []
priority: P2
pr: null
created: 2026-12-24
updated: 2026-12-24
---

From POLY-224 stage 2 (seceng, `process/cairn/reviews/POLY-224/phone-approvals.md`, Addendum 17). The Principal often drives the session from a phone over Remote Control, where a `!` line does not run. The trial in `phone-approvals-trial.md` showed that an `ask` rule paired with `sandbox.excludedCommands` prompts every time in auto mode, for the lead and for a teammate, and that the prompt can be answered from the phone. This issue builds the one wrapper seceng ruled in; it runs in or after POLY-269's loop.

## Acceptance criteria

- [ ] `scripts/sandbox/outside.py` is installed at `/Users/mosko/.local/libexec/polycarpic/outside` with the verbs seceng rules in; no raw command is on the exclusion list.
- [ ] `pull` fast-forwards the main checkout by fixed path with hooks off, only when on `main` and clean.
- [ ] The box install is a verb only once POLY-269 has landed; a staging status read is a verb only with a restricted key that seceng rules on.
- [ ] The settings lines (one `ask` rule, one `deny` on the install folder, the exclusion list) are the Principal's commit; the probe and the settings-block test pin the list.
- [ ] The three trial steps cut on 2026-12-24 are run: a prompt left open for six minutes, a No from the phone, a teammate's prompt answered from the phone; and the wrapped-command spelling (trial step 5b, where `timeout` does not exist on macOS) is rerun with a wrapper that does.
- [ ] The Principal signs off the limit that whoever holds the claude.ai sign-in can approve these verbs; seceng reviews the exact sha.

## Comments

### @team-lead — 2026-12-24

Closed as not needed: the shell sandbox is switched off (DECISIONS 2026-12-25, POLY-274), and this issue existed only because of it. POLY-273's timing-test and `::stop-commands::` items are on POLY-266.
