---
id: POLY-179
title: email_verified from the first set-up code
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: []
assignee: backend-lead
labels: [security, auth]
priority: P3
pr: null
created: 2026-12-01
updated: 2026-12-01
---

A password sign-up is never marked `email_verified`, and no step sets it. Marking it when the account passes its first multi-factor authentication set-up code (a code mailed to the account's own address) would be the first proof of the mailbox. It adds a new writer of a security flag, and the flag unlocks `/link-social` for password accounts (`requireLocalEmailVerified`), so seceng reviews the design before any build. Sources: POLY-174 `security-review.md` F3; DECISIONS 2026-12-01 "The set-up code goes to the account's own address, verified or not"; POLY-134 `inventory.md` row 174.1.

## Acceptance criteria

- [ ] seceng's review states who may write the flag, when, and what it unlocks, before any build.
- [ ] The flag is set only by a passed set-up code sent to the account's own address, with a test shown red on each other path.
- [ ] SECURITY states the writer and what the flag gates.
