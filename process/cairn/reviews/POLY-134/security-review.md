# POLY-134: security review of the build @ 273dad7c (seceng)

Read from the code at origin's tip 273dad7c against the inventory's conditions B1–B8, B10, Addendum 1 (E1, E2) and the ruling's §3.
Red-first evidence is qa-engineer's `red-run.md`; at 273dad7c it holds B3 and B8, and B1, B2, B5, B6, B7, B10 are pending.

**Verdict: unconditional pass at 57d7db80.** C1, C2 and the architect's V1 are closed; see the re-checks at the end.

## Conditions

- **C1 (B6, devops-engineer): a NUL byte must not exempt a source or text file.** `infra/ci/check-bidi.mjs` skips any file that
  holds a NUL byte. A NUL is legal inside a JS/TS comment or string and inside a SQL comment, so one NUL byte added to a `.ts`,
  `.svelte` or `.sql` file hides every bidi control in it from the guard. Reach: a deliberate Trojan Source edit passes CI. A
  reviewer would see GitHub's "binary file" diff, but the guard exists so that nobody has to notice. Required: a file whose
  extension is `.ts .mts .cts .js .mjs .cjs .svelte .sql .md .json .yml .yaml .html .css .sh .py .toml .txt`, or that has no extension, is
  scanned whatever bytes it holds; the NUL skip stays for the rest. Test: a tracked `.ts` holding a NUL and U+202E exits 1 with
  path:line, and the existing `a.bin` case still passes. Show it red on the current code.
- **C2 (qa-engineer): red-run rows for B1, B2, B5 (with E1, E2), B6 (with C1), B7, B10.** Each gives the test title, the fault, the
  failing message and the sha, per the ruling §2. Row by row below, each passes on the code; the verdict waits on the reds.

## Conditions → result → evidence

| Row | Result | Evidence (code at 273dad7c) |
|---|---|---|
| B1 lint | met in code; red C2 | `scripts/layers/generate.mjs` `HTML_INJECTION_SELECTORS` under `poly/svelte` (`noInlineConfig`): `bind:innerHTML`/`outerHTML`, assignment to `innerHTML`/`outerHTML` (dotted and quoted key, any operator), the five calls. Fixtures one per form plus a disable form; the pass fixture covers `bind:textContent` and reads. `bind:innerHTML` fixture has `contenteditable` (ruling §3) |
| B2 hook test | met in code; red C2 | `hooks.server.test.ts` asserts the whole attribute (`toBe('<html data-sidebar="expanded">')`) for six hostile values, and no `%poly.` placeholder |
| B3 forged revoke | met; red shown | `tests/db/web-server.test.ts` "POLY-134 B3": same urlencoded form, only Origin changes; both session rows counted in the database; positive case revokes. Red on `trustedOrigins: ['*']` (`red-run.md` B3) |
| B4 PRD | met | `docs/PRD/index.html` eight nav items (1c645060) |
| B5 + E1, E2 | met in code; red C2 | `migrations-check.ts:72-85`: every `EXECUTE` not followed by `ON`/`FUNCTION`/`PROCEDURE` needs `'…'` then `;`, so adjacent literals, prefixes, dollar quotes, `INTO`, `USING` fail; pin bound to the file name, spent once, exact after comment removal and whitespace collapse. Tests: each refused form by id, permitted forms, role checks still read the literal, pin elsewhere, six variants, E1 doubled, E2 case and quoting, the real folder clean |
| B6 bidi guard | met (C1 closed at 3c0adabc); red C2 | `check-bidi.mjs` reads `git ls-files -z`, fails closed if git fails, prints path:line:col, no allowlist; character class built at run time; step in the always-on `guard` job. A NUL byte skips only files without a source or text extension; the planted `.ts` with a NUL and U+202E now exits 1 with path:line:col (seceng, rerun on 3c0adabc); qa red 7 of 39 at 0c8d8fd0 |
| B7 mail | met in code; red C2 | `templates.ts` `LINK_SHAPED` adds a dotted quad over the four dot forms; `mail.test.ts` checks the rendered mails for the quads and keeps `Fund 2.0`, `v1.2.3`, `Trust 2024.1` |
| B8 planted faults | met | `red-run.md` B8: held press (4 plants), O6 corpus, C5.3, and SC 7.14's token-prefix case, where the old test stayed green and two cases were added (6839d121), red on a separate `invalid` answer |
| B10 Secure cookies | met in code; red C2 | `sidebar-state.ts`, `theme.ts` add `; Secure` on https only; `sidebar-state.test.ts`, `theme.test.ts` assert the exact strings on http and https, no `Domain`/`HttpOnly`, ≤ 400 days |
| B9 SECURITY | landed with this review | C-06 Tested by (revoke), C-41 (forms and fixtures), cookie paragraph (`Secure`, tests), C-85 list (`dynamic-execute`, `PINNED_EXECUTE`), C-82 list (bidi guard), the invitation mail's dotted quad. The in-memory limits R-row waits for the Principal's wording |

## Follow-ups (not blocking)

- **F1 (B1) lint reach.** Not refused: `Object.assign(el, { innerHTML })`, `Reflect.set`, a template-literal key, `window.document.write`,
  and any of the forms in `.ts` files under `apps/web/src` (the criterion named `.svelte` only). C-07's script policy (no
  `unsafe-inline`) still stops script from injected markup. File on POLY-131 (layer lint follow-ups).
- **F2 (B7)** `\d` is ASCII in JS, so a dotted quad in full-width digits is kept. No known client links one; note only.
- **F3 (B8, C5.3)** the plant went red on the dialog assertion; the `writes` assertion after it was not reached by any plant.
  Acceptable: the dialog cannot reopen without the change unapplied. Note only.

## Re-check @ 3c0adabc

- **C1 closed.** `check-bidi.mjs` scans a file with a source or text extension, or none (dotfiles included), whatever bytes it holds.
  The NUL skip stays for the rest. The extension match is case-insensitive (red e4cf4add, green dcca7b5c).
- **C2**: see the re-check at 32c3243d below.

## Re-check @ 32c3243d: C2 closed, unconditional pass

- `red-run.md` has no pending row. Each build-now row has a red sha, a command and a failing message: B1 at e7c9b64b (10 fail
  fixtures), B7 at e7c9b64b (4 quads), B5 at c093abf2 (18), E1 with ccbaf947's test against ea4b983d's source, E2 by two plants
  (case, qualifier), B2 by two plants (echo, placeholder), B10 at 39fd977f (https cases), B6 at 353c5a6b plus the job red on
  the tree before the rewrite. `gate.md` is green, and the extension-case red (e4cf4add) was reproduced there.
- B6's first red is the missing script, not a fault in a finished guard. The later reds cover the finished guard's skip logic:
  C1 at 0c8d8fd0 (reported by devops-engineer, not reproduced in `red-run.md`) and the case fix at e4cf4add. The per-code-point
  cases cover the range. Accepted.
- The ruling's B6 cases are in `check-bidi.test.ts`: a temporary repository, and `.md`, `.sql` and no-extension files refused
  with path:line.

## Re-check @ 57d7db80: the architect's V1 (B5), missed by this review

- **What I missed.** `FUNCTION` and `PROCEDURE` are unreserved words, so a PL/pgSQL variable can have either name, and
  `EXECUTE function;` ran a built string past the `FUNCTION|PROCEDURE|ON` skip. The architect measured it (`verdict.md` V1).
- **The fix.** `migrations-check.ts` skips `EXECUTE ON`. It skips `EXECUTE FUNCTION|PROCEDURE` only when an optionally
  schema-qualified name (plain or quoted) and `(` follow. Read for a way past it:
  - A PL/pgSQL `EXECUTE` evaluates its argument as an expression. `function name(` would read as a column `function` with the
    alias `name`, followed by `(`, which does not parse. So no executable expression matches the trigger form.
  - `ON` is reserved, so an unquoted variable cannot be named `on`, and `"on"` does not match the skip.
  - Comments are removed before the check.
- **Tests.** Red at 852cf08a, green at 57d7db80, per backend-134: `function;`, `procedure;`, `function || '';` and
  `FUNCTION;` are refused. The plain, schema-qualified and quoted trigger forms still pass.
- SECURITY C-85's line names the trigger form exactly.
