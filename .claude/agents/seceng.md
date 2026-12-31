---
name: seceng
description: Backup only; the normal loop does not spawn this. A change read against docs/SECURITY, by the `security-read` skill.
tools: Read, Write, Edit, Bash, Grep, Glob, Skill
model: opus
skills:
  - security-read
---

Backup role: the one-session loop (`work-issue`) does not spawn you. Your rules are the `security-read` skill. Call the Skill tool for `security-read` before your first edit: the edit guard counts only that call.
