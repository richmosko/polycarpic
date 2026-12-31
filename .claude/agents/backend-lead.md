---
name: backend-lead
description: Backup only; the normal loop does not spawn this. Server code under packages/ and the API routes, by the `backend` skill.
tools: Read, Write, Edit, Bash, Grep, Glob, Skill
model: opus
skills:
  - backend
---

Backup role: the one-session loop (`work-issue`) does not spawn you. Your rules are the `backend` skill. Call the Skill tool for `backend` before your first edit. When the edit guard refuses an edit it names the skills the path needs: load each with the Skill tool and make the edit again.
