---
id: POLY-173
title: Instance administration
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: []
assignee: product-manager
labels: [story, infra, security]
priority: P2
pr: null
created: 2026-11-30
updated: 2026-11-30
---

Raised by the Principal on 2026-11-30, during POLY-129's design review. The person who creates a Polycarpic instance is its de-facto administrator: they hold the SSH keys, supply every other key and token, and pay for the infrastructure. They need a way to see and change that instance's settings without SSH and shell scripts, and a person deploying an instance other than the Principal cannot check anything in to `github.com/richmosko/polycarpic`. The Principal: "option 3 is something that I think we will need to address sometime soon."

Settings the Principal named (their list, "etc. etc. etc."):
- maximum total users
- maximum total Plaid Items
- how many invitations each user is allocated (could be 0)
- the box's deploy topology
- whether there is a staging instance
- which modules are installed (tax, forecasting, and so on)
- the allowed IP list for admin, staging and similar access
- the host and instance name (not necessarily "Polycarpic")

Also from that review: sending an invitation with no entity attached from the UI, the equivalent of the operator's `cli user invite`. Today no operator or administrator concept exists in the web app; the only instance invitation is issued on the box and printed to the terminal.

This starts as Research, not a build: the product-manager interviews the Principal and writes the PRD section; seceng and the architect are in from the start, because the settings fall in two different places with very different risk (the team-lead's first read, not a decision):
- **App-level settings** (user and Plaid caps, invitations per user, installed modules, instance name): held in the database, changed by an administrator role in the web app.
- **Box-level settings** (deploy topology, staging on or off, IP allowlists, host name): held on the box and applied by the ops tool. Letting the public web app change these would mean a compromise of the web app could re-point or open up the infrastructure, so they likely need a different surface (the ops tool reading one settings file, or an admin page reachable only on the box or the allowlisted network), not the public app.

## Acceptance criteria

- [ ] The PRD defines the instance administrator: who it is, how the first one is made, and how the role is passed on or recovered.
- [ ] Every setting above is placed as app-level or box-level, with where it is stored, who may change it and how a change takes effect, decided with seceng and the architect.
- [ ] The Principal has approved the split and the order in which the pieces are built; build issues are filed from it.

## Comments

