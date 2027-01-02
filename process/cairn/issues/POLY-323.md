---
id: POLY-323
title: Notice email and preferences
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2027-01-02
updated: 2027-01-02
---

Split from POLY-193 on 2027-01-02 by the Principal's choice ("A": in-app notices now, email as its own issue in this milestone). A broken provider link or a failed import reaches owners and managers in the app (POLY-193); nobody is in the app when a feed breaks overnight, so the same notices go out by email when the recipient's preference allows it. There is no notification-preference setting today and the Preferences item in the avatar menu is disabled. Also to consider here, from POLY-220: a notice to every owner when a manager moves a custodial account's feed start or ends a feed.

## Acceptance criteria

- [ ] The Preferences screen is designed first, and the Principal has seen it.
- [ ] A user can turn notice email on or off; the setting is theirs alone and is stored per user.
- [ ] A link-health or failed-import notice is emailed to its recipient only when their preference allows it, queued in the same transaction as the notice.
- [ ] The email tells the next step and carries no account number, balance or credential.
- [ ] The feed-start notice from POLY-220 is built or ruled out, with the reason on this issue.
