# POLY-129 Part 1 — seceng conditions on the build ruling (ruling.md @ dff26c4f)

Conditions for the build, before any code. `[red]` = a test shown failing first. Read at the branch tip; nothing measured.

## The direct-raise backstop (R7.3): API-only is acceptable until POLY-174

- **Ruling: acceptable.** The gap is not new. On `main` today the database already lets a sole owner raise an enrolled member
  as `poly_app` (POLY-91 refuses only the unenrolled raise). Part 1 adds no way to reach it: the PATCH body allows only viewer or
  manager, and `lowerMember`'s WHERE refuses any change that is not a lowering.
- **What an attacker could do in the gap:** nothing through the app. Raising someone directly needs SQL as `poly_app` with an
  owner's marker, which means running code inside the web server; whoever can do that can already read and change everything
  that owner can, so the backstop would not stop them. A stolen owner session reaches only the API, which refuses the raise.
- **What the stronger option costs:** a trigger in 0029 refusing a `poly_app` raise not tied to an invitation accepted in the
  same transaction. It changes the raise fixtures in about five `tests/db` files (`tenancy`, `second-step-gates`, `founder`,
  `owner-transition`, `role-raise-refusal`), several of which reach two owners by a direct raise, and those need the offer path
  that Part 1 does not build. Estimate $15–30 and a second ruling round (unmeasured). Not worth it in Part 1.
- **S1 `[red]`** The API cannot raise: PATCH `{role:'manager'}` on a viewer and on a manager answers 404 `not_found` with the row
  unchanged; `{role:'owner'}` answers 400; PATCH on your own row answers 404. Each with the positive case (a lowering applies).
- **S2** POLY-174 carries the database refusal as an acceptance criterion with its own `[red]` test (a `poly_app` UPDATE raising
  a role is refused with a fixed SQLSTATE and message; a seat or raise by `poly_govern` for an accepted invitation passes). The
  lead adds it to POLY-174 at filing; Part 1 does not merge without that line on the issue.

## `app.my_entity_members()` (R7.1; C1)

- **Who sees which rows: passes C1.** It returns seated members only, never an invitation or an offer, so nothing pending reaches a
  manager or viewer. Owners and managers see every member of that entity; a viewer sees only their own row; a pending invitee has
  no membership and sees nothing. This matches `membership_select` and the drawn screens.
- **S3** The visibility test is the same predicate RLS uses, not a copy: `m.user_id = app.current_user_id() OR
  app.has_role(m.entity_id, 'manager')`, so a later tightening of `has_role` (the per-entity lock) carries through. Test: a
  viewer, a manager, an owner, a non-member, a purged entity and no marker, each against the rows RLS returns to `poly_app` for the
  same marker; the two sets are equal.
- **S4** It returns display name, role, founder flag and `user_id`, and never an email address, a sign-in method or a
  second-step state. A test pins the column list.
- **S5** The name strip also removes the bidi controls U+202A–U+202E and U+2066–U+2069 (`[[:cntrl:]]` does not), so a name
  cannot reverse the text after it on the members list. Test: a name with U+202E comes back without it.
- **S6** Owner `poly_authz`, EXECUTE for `poly_app` only, no new grant: agreed. Catalog pin and the gate-check row as R6 states.

## The /api/v1 posture (R7.2)

- **S7** Agreed as ruled: cookie session, JSON only (415), `{code}`-only errors, 401/403 as JSON, `no-store`, and 404 alike for a
  non-member and a nonexistent entity. Addition: a changing request with **no** `Origin` header is refused 403 like a foreign one.
  There are no API tokens, so every legitimate caller is a browser that sends it. `[red]`: a forged form post, a foreign Origin,
  a missing Origin and `text/plain` are each refused, with a same-origin JSON request passing.
- **S8** A malformed id answers 404, the same as an unknown one.

## The name-taken check (R7.4)

- **Agreed: not an oracle.** It reads only entities the caller is a member of. **S9** Test: a name used by another user's entity
  creates normally.

## A created Person (R7.5; `PERSON_CREATABLE`, decided 19a90566)

- **Ruling: acceptable.** A created Person has `self_user_id` NULL, so it is an ordinary shared entity. The exemption from
  multi-factor authentication (`app.own_person_exempt`) and the landing page key on `self_user_id`, never on the type, so the
  sign-up Person stays the only exempt one.
- **S10 `[red]`** An unenrolled user creating a Person is refused 403 `second_step_required` with nothing written; an enrolled one
  gets a Person with `self_user_id` NULL, founder and owner.
- **S11** `createEntity` never sends `self_user_id`, and the Zod schema has no such field (strict). Pin test: a second entity with
  `self_user_id` = the caller is refused by `entity_self_user_id_unique`.
- **S12** Holding a created Person counts as "a role on an entity other than their own unshared Person" for the last-method guard,
  so its owner cannot remove their last method. A pin test, not `[red]`: the code already keys on `self_user_id`.

## Addendum 1: the cross-spawn audit failure (GHSA-ghv9-86vm-4v8m)

**Ruling: (a), an override to the fixed release `7.1.2`. Not a risk acceptance.** (b) would accept a known critical while a fix
exists, and `auditConfig.ignoreGhsas` is pinned by `tests/ci/audit-exemption.test.ts` to exactly one advisory.

- **Production reach: none.** The lockfile has one copy, `cross-spawn@7.0.6`, needed only by `eslint`. `pnpm why cross-spawn -r
  --prod` returns nothing, and it is not in `apps/web/bundle-packages.txt`, so it is in neither the production install nor the web
  bundle. The flaw is Windows-only; CI and the box are Linux and the Principal works on macOS.
- **What was checked on the two-day-old release (read from the registry, 2026-12-01):**
  - Publisher: `satazor`, the same account that published 7.0.6 and every earlier release; one maintainer.
  - Provenance: no attestation on 7.1.2, and none on 7.0.6 or 7.1.0 either, so its absence is not a change.
  - Release pattern: 6.0.7–6.0.10, 7.1.0–7.1.2 and 8.0.0 within about ten hours on 2026-11-28/29, as a maintainer backporting one
    fix to three lines would.
  - Diff 7.0.6 → 7.1.2 (both tarballs unpacked in a scratch directory and diffed, nothing run): 6 files, +178/−65, in `lib/parse.js`,
    `lib/util/escape.js`, `readShebang.js`, `resolveCommand.js`, the README and `package.json`. Runtime dependencies unchanged
    (`which`, `path-key`, `shebang-command`). No new `require`, network, `eval`, environment read or file write. The only new
    script is `prepare: husky`, which runs for a git install, never for a registry tarball.
- **Conditions:**
  - **X1** The override names the vulnerable range and an exact version: `'cross-spawn@>=7.0.0 <7.1.0': 7.1.2` under `overrides` in
    `pnpm-workspace.yaml`. No caret, no 8.x (a major bump under eslint is not ours to test here).
  - **X2** The lockfile diff changes only `cross-spawn` (and its importers' version references), and its integrity is
    `sha512-8BPK2r+sKWC8sDinRwLwrFMq2lXTBBwzYYEB9LiCznfMurOi4FOvQflq3XOLGG+HPdMSVpe+k/s96+AtDEOgPg==`, as the registry gives it.
  - **X3** `pnpm audit --audit-level high` passes with `ignoreGhsas` unchanged, and the lint step still runs green.
  - **X4** The override goes once eslint's own dependency range resolves to 7.1 or later; whoever next bumps eslint removes it.
    The lead puts that line on the next dependency-update issue.
