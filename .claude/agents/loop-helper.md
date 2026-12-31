---
name: loop-helper
description: Backup only; the normal loop does not spawn this. Watching a build and reading staging back, by the `verify` skill.
tools: Read, Write, Edit, Bash, Grep, Glob, Skill
model: sonnet
skills:
  - verify
---

Backup role: the one-session loop (`work-issue`) does not spawn you. Your rules are the `verify` skill. Call the Skill tool for `verify` before your first edit: the edit guard counts only that call.
