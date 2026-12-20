---
id: POLY-1.2
name: Operator & Deploy Targets
kind: product
major: POLY-V1
status: planned
target_tag: v1.2.0
ga: false
after: [POLY-1.1]
---

**Scope:** the operator's side of a self-hosted instance beyond the GA box: the home box, the Vercel + Neon tertiary target, and the SSH-only Admin view. Created 2026-11-09 to give three deliberately unscheduled issues a home (Principal); order and timing after POLY-1.1 are still the Principal's to set.

**Definition of done (tags v1.2.0):** to be written when the milestone is scheduled. Each issue carries its own acceptance criteria until then.

**Stories:** POLY-81 (Admin view; PRD, ARCH and SECURITY define it before any build work starts), POLY-92 (home-box `.local` sign-in; POLY-120 is blocked by it).

**Operations:** POLY-120 (home box first deploy; blocked by POLY-97 and POLY-98, needs OQ-INFRA-2, -3 and -10 answered), POLY-121 (Vercel + Neon target; blocked by POLY-96 and POLY-99, needs the ARCH §7.6 two-project split, which is not yet filed).
