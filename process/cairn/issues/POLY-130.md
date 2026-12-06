---
id: POLY-130
title: Secrets seam: seal, open, opener
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-82]
assignee: backend-lead
paths: [packages/secrets/**]
estimate.cost_usd: "70.00"
labels: [security]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/198
created: 2026-11-08
updated: 2026-12-05
---

packages/secrets per SECURITY §6.3 and C-30: HPKE (X25519 / HKDF-SHA256 / AES-256-GCM), built with SecEng sign-off (ARCH §2.2). seal() is on the index, and web uses it. open() and the opener factory are on the `./open` subpath, which apps/worker alone may import (ARCH §2.1 layer map). The opener the worker hands to `ingest` is bound to one connection's AAD, so an adapter bug cannot open another connection's credential (SECURITY A-39). Key rotation (§6.4) is not in this issue. Gap filed 2026-11-09 from seceng's review of ARCH v1.12: no issue built the package.

## Acceptance criteria

- [x] seal() and open() round-trip. A swapped AAD (connection, entity, provider, key_id, alg_version), tampered ciphertext or an unknown key_id each fails closed (C-30). — packages/secrets/src/opener.test.ts: "round trip (criterion 1)" and "S13.2: key_id and alg_version are bound by the AAD" (swapped connection, entity, provider, key_id, alg_version; tampered ciphertext and enc in "S8: one OpenFailed for every way of not opening"; unknown key_id in "S4.2: SealedInvalid, in order, before any crypto")
- [x] `secrets/open` exports a factory that returns an `Opener` bound to one connection. An opener built for connection A refuses connection B's sealed blob (SECURITY A-39). — packages/secrets/src/opener.test.ts: "S13.3 / S13.4 / A-39: an opener for connection A refuses connection B blob"
- [x] `Opener` is exported from the `@poly/secrets` index as a type only. A type test shows the index exports neither `open` nor a runtime opener. — packages/secrets/tests/types/surface.test.ts: "the surface file compiles with zero diagnostics" (and packages/secrets/src/surface.test.ts: "the index exports exactly BindingInvalid, PlaintextInvalid, PublicKeyInvalid, seal")
- [x] A module-graph check shows the `@poly/secrets` index graph includes neither the open module nor the keyring reader. A fixture that imports the open module from the index fails the check (SECURITY A-39). — packages/secrets/tests/module-graph.test.ts: "the index graph reaches neither open.ts, keyring.ts nor any fs specifier" and "fault trees fail the assertion (S9.4, R7.14, R7.17, self-reference)"
- [x] The keyring is read only from the mounted keyring file. With no file, open() and the opener factory fail closed with a named error, and seal() still works from the public keys. — packages/secrets/src/keyring.test.ts: "S6.5: absence is a named error at createOpener"; packages/secrets/src/import-effects.test.ts: "importing ./open has no file effect (S6.5, S13.5)"; packages/secrets/src/seal.test.ts: "seal needs no keyring file"

- [x] SecEng confirms or replaces the HPKE library (`@hpke/core` + `@hpke/dhkem-x25519`, the architect's pick in the POLY-82 ruling) in this issue's design, and SECURITY §6.3 records the decision. Moved from POLY-131 (2026-12-04). The lint already bans `hpke-js` and `@hpke/*` outside `packages/secrets`, so the ban changes only if the pick does. — packages/secrets/src/structure.test.ts: "dependencies are exactly {"@hpke/core": "1.10.1"}" (decision: process/cairn/reviews/POLY-130/security-conditions.md S1, SECURITY §6.3)

## Comments

### @team-lead — 2026-11-24

From the M1 regroup (2026-11-25, architect's review): this issue needs the HPKE library sign-off that sits as a line on POLY-131 (layer lint follow-ups), which moved to POLY-D. Take that sign-off here, at this issue's ruling; do not wait for POLY-131.

### @team-lead — 2026-12-04

Feature started. Branch: `feature/poly-130-secrets-seam`. The Principal asked to drive this to completion (2026-12-05). Order: architect's inventory, seceng's conditions (including the HPKE library decision), architect's ruling, qa's red tests, backend build.

### @team-lead — 2026-12-05

Principal's decisions, 2026-12-05 (seceng's conditions S14):
- R-A (one maintainer publishes the HPKE library): accepted with the exact pin, frozen lockfile, the 3-day release wait, provenance, and a seceng diff review on every bump. Not vendored.
- R-B (plaintext credentials cannot be wiped from Node memory): accepted for this issue; the hardening (core dumps off for worker, refuse inspector and heap-snapshot flags at worker start) is filed as a follow-up on POLY-165.
Lead's picks: seal() takes the public key and key_id from its caller; the CREDENTIAL_KEYRING_FILE registry row is removed here so packages/secrets is the keyring's only reader; init-keyring stays POLY-165 F13; ImportAdapter's cred to Opener is POLY-64's.

### @team-lead — 2026-12-05

Correction to the lead's pick above: the CREDENTIAL_KEYRING_FILE registry row is not removed. seceng ruled it stays with `services: []`, so config refuses it in every service and the plain-variable refusal in development is kept. Removing it would have loosened that check.

### @team-lead — 2026-12-05

Principal, 2026-12-06: approved two sentences added to R-43 after the build review (the keyring file's whole text, every private key included, is held in one unwipeable string while it is parsed; the imported keys hold the same values in worker's memory while an opener lives). No code change, per seceng's build review. The POLY-165 hardening follow-up stands.

### @team-lead — 2026-12-05

PR opened: https://github.com/richmosko/polycarpic/pull/198. Gate green on 47fa79a1 (gate.md); seceng and architect build reviews go. Awaiting CI and the Principal's word to merge.

### @team-lead — 2026-12-05

Validate passed; merging via PR #198 on the Principal's word. Closing.
