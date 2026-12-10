# POLY-192 — security build review (seceng) at 0d909356

Against `security-conditions.md` §2 and R-41 outcome B. Read only, plus one unit run (`pnpm exec vitest run src/lib/custodial/create.test.ts` in `apps/web`: 1 failed, 21 passed). No container suite run.

**Blocking: 2** (B1, B2).

| # | Condition | Result | Code | Proof |
|---|---|---|---|---|
| 1 | Viewer: no control; API refuses | Met | `+page.server.ts:17-18` role from the switcher entry, server-side; `+page.svelte:33` `{#if data.canManage}`; dialog mounted only from that button (`+page.svelte:45`) | `page.create.ssr.test.ts:24,31` (no button, no `<form>`, no dialog text in viewer markup); `custodial-create.spec.ts:254` (viewer 404 `{"code":"not_found"}`, list unchanged); `tests/db/custodial-api.test.ts:102,222` (no row, no custodial log event) |
| — | `entity` in the load | Met | `+page.server.ts:15`: `{id, name}` of the current entity only; both already in the viewer's switcher | `tests/db/custodial-api.test.ts:251` (exact keys, `entity` equals `{id, name}`) |
| 2 | No step-up change | Met | no diff to `packages/tenancy/permission-matrix.json` | `tests/db/custodial-create-form.test.ts:91` |
| 3 | One write path; values never logged | Met | dialog POSTs to the existing route only (`NewAccountDialog.svelte:63`); no `console` in `lib/custodial/*` or `lib/entities/api.ts` | `custodial-create-form.test.ts:98` (one caller); `custodial-api.test.ts:222` (name, institution, mask absent from log lines, success and refusal) |
| 4 | Last-4: exactly 4, refused never cut | Met | no `maxlength` (`NewAccountDialog.svelte:119-120`); page rule `create.ts:20,67` = schema; empty left out (`create.ts:78`) | `custodial-create.spec.ts:85,96`; `custodial-create-form.test.ts:51-61`; `create.test.ts:41,46` (page and schema agree) |
| 5 | No account data in a URL | Met | `method="post"` + `preventDefault` (`NewAccountDialog.svelte:86,47`); inputs carry no `name`, so a no-JS submit sends no value; URL holds only the entity id | `custodial-create.spec.ts:117` (canaries absent from every request URL and the page URL) |
| 6 | Double submit makes one account | Met for Add account | `busy` checked and set before the await (`NewAccountDialog.svelte:48,62`), button disabled (`:135`) | `custodial-create.spec.ts:105` (dblclick → one POST, one row); `:201` |
| 7 | Errors reveal nothing | Met | fixed page text, server body never printed (`NewAccountDialog.svelte:73,91-92`) | `custodial-create-form.test.ts:73` (four 404s byte-identical), `:82` (400 is exactly `{"code":"invalid"}`); `custodial-create.spec.ts:129,139` |
| R-41 B | Warn at 7+ digits, save only on confirm; API accepts | **Not met** | rule `create.ts:18` (`\p{Nd}{7,}`), check `NewAccountDialog.svelte:54-61`; server unchanged | `custodial-create-form.test.ts:33` (server 201 incl. full-width) is good; the page proofs are red (B1) and a double click skips the confirm (B2) |

## Blocking

- **B1. The warning's tests are red at this sha.** `create.test.ts:76`, `custodial-create.spec.ts:178` and `:195` call `CREATE_COPY.warn.title`; `create.ts:46-49` defines `warnTitle`/`warnBody` (b7227019). Unit run: 1 failed. The e2e warn cases throw before asserting, so the "325 green" was not this tree. Fix: tests call `CREATE_COPY.warnTitle` (one name, the build's). Then re-run the unit file and the spec.
- **B2. A double click on Add account saves past the warning.** The first click of a dblclick sets `warned` (`NewAccountDialog.svelte:57`) and the button becomes Save anyway in place; the second click, under the same pointer, finds `warned.length > 0` and sends (`:54,62`). R-41's control reads "saved only after the person confirms", and a reflex double click is not a confirmation. Fix: record when the box appeared and ignore a confirming press within 600 ms of it (or until the box has rendered and received focus, plus that delay). Test: dblclick Add account with `Checking 1234567` → the box shows, zero POSTs, zero rows; then a later single Save anyway click → one POST [red if: the dblclick sends].

## Not blocking

- N1. `NewAccountDialog.svelte:38` says a changed field means the warning "is asked again"; the code keeps the box (and Save anyway) while any run remains (`:41`). The box stays visible, so nothing is silent; fix the comment or re-ask, the builder's choice.

## Deltas: 0d909356..e6f81a4c

**Blocking: 0.** R-41 B is now met; conditions 1–7 unchanged and still met.

- **B1 closed.** Tests read `CREATE_COPY.warnTitle` (703eb236). Unit run of `create.test.ts` at e6f81a4c: 23 passed, 0 failed.
- **B2 closed.** `NewAccountDialog.svelte:56,61`: a confirm within 600 ms of the warning appearing is ignored; `:139`: a click with `detail >= 2` is cancelled while the warning shows. A held Enter is also covered by the focus moving to the warning box. Proof: `custodial-create.spec.ts:195` (second click and second Enter within 150 ms send nothing; a later Save anyway sends exactly one POST). qa reports it red on 0d909356's dialog and green at the tip; I did not run it.
- **N1 closed.** The comment at `NewAccountDialog.svelte` `edit` now matches the code.
- **Over-80 message.** Page-side only, after trimming, same bound as the schema; the field keeps all 81 characters (no `maxlength`), nothing is sent. `create.test.ts:28`, `custodial-create.spec.ts:85`. No security effect.
- **DB_AREAS.** `custodial-create-form` joins the tenancy area in `infra/ci/changes.mjs` and `tests/ci/db-areas.test.ts`, so CI runs it. No security effect.
