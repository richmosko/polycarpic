---
id: POLY-182
title: Public home and linked pages
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: []
assignee: frontend-lead
labels: [frontend, security, design]
priority: P2
pr: null
created: 2026-12-01
updated: 2026-12-01
---

From the Principal's staging review on 2026-12-01. `/` redirects a signed-out visitor to Sign in; DESIGN already draws a public landing page (`docs/DESIGN/styled-screens/home.html`) that was never built. Sign in and Sign up name Terms of Service, Privacy Policy and "Set up your own instance" as plain text because those pages do not exist (DESIGN 5.14: never a dead link). Design first; the Principal supplies or approves the Terms and Privacy text.

## Acceptance criteria

- [ ] A signed-out visit to `/` shows the public home page as DESIGN draws it, with Get started and Sign in; a signed-in visit still goes to the dashboard of the hinted or landing entity.
- [ ] The Polycarpic lockup on Sign in, Sign up and the other signed-out pages links to `/`.
- [ ] Terms of Service and Privacy Policy pages exist, with text the Principal approved, and Sign in and Sign up link to them.
- [ ] "Set up your own instance" links to a public set-up page (or the published self-hosting guide), on Sign in and on both places Sign up shows it.
- [ ] SECURITY's exact set of signed-out routes (TB-2, seven today) is widened by ruling, with seceng's review: the new pages read no session, no database row and no instance detail, and are covered by the same Host, header and rate rules.
- [ ] An instance that is not the public one (a self-hosted box) has a stated behaviour for the home, Terms and Privacy pages.
