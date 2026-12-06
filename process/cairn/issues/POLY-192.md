---
id: POLY-192
title: Custodial account create control
status: backlog
milestone: POLY-M2
parent: null
blocked_by: [POLY-108]
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-06
updated: 2026-12-06
---

A manager or above creates a custodial account (name, institution, kind) from the Custodial Accounts page; the POST API exists from POLY-108 and this adds the control. At this issue's ruling, re-evaluate SECURITY R-41 (full account numbers typed into the name or institution fields; seceng's recommendation was to refuse runs of 7 or more digits) and bring the question to the Principal. Split from POLY-64 on 2026-12-06.

## Acceptance criteria

- [ ] A manager or above creates a custodial account from the page; a viewer sees no create control.
- [ ] The new account can be the target of a provider_account mapping.
- [ ] The R-41 decision is recorded (refuse, warn or accept) by the Principal; if refusing, the message says why in plain words.
- [ ] Empty, error and validation states are designed first (ux-designer).
