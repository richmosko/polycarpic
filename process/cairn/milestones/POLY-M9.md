---
id: POLY-M9
name: Sharing & Membership
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
after: [POLY-M7]
---

**Cut from POLY-1.0 on 2026-12-15** (`process/DECISIONS.md`). Runs after POLY-M7.

**Layers:** L7 shared-access experience (docs/ARCH §2.1, §11).

**Definition of done:** a household member with a viewer grant sees exactly what their memberships allow. A member can lower their own role or leave an entity; a Person entity made for someone else can be handed over to them; a signed-in user can invite a new person to the instance from the app.

**Issues:** POLY-70 (viewer-role experience), POLY-176 (leave an entity), POLY-175 (hand over a Person entity), POLY-144 (in-app instance invite).

**Lanes:** two. POLY-176 and POLY-175 both change membership rows and run in turn; POLY-70 and POLY-144 run beside them.

**Before the run (the Principal):** POLY-175 and POLY-176 are stories the product-manager still has to write into the PRD.
