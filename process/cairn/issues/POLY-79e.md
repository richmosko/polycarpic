---
id: POLY-79e
title: Tooling: servers and Mermaid
status: done
milestone: POLY-D
parent: POLY-79
blocked_by: []
assignee: devops-engineer
paths: [scripts/serve-docs.py, scripts/cairn/cairnlib/server.py, docs/_assets/**, docs/DESIGN/styled-screens/**, scripts/vendor-mermaid.sh, .gitignore, .gitleaksignore, process/cairn/issues/POLY-79e.md]
stage: execute
estimate.cost_usd: "18.00"
estimate.gate_cycles: 3
actual.cost_usd: "3.8143"
actual.tokens: 29426195
actual.gate_cycles: 4
actual.wall_clock: 23
ratio: "0.21"
labels: [tooling, bloat]
priority: P2
pr: null
created: 2026-12-02
updated: 2026-12-02
---

Request checks on both local servers (built first), then the pinned Mermaid bundle, the docs-server script rule and strict mode.

## Acceptance criteria

- [ ] Both servers refuse a POST with a foreign Origin or Host, or a non-JSON content type; a same-origin POST still works.
- [ ] One CI dispatch run records why the Mermaid line-break test skips, before the script rule lands.
- [ ] The docs load a committed Mermaid pinned to one version, hash-checked on download, through the current loader.
- [ ] The docs server sends script-src and connect-src 'self'; diagrams render in ARCH and SECURITY.
- [ ] Mermaid runs in strict mode, or the reason it cannot is recorded for the Principal.