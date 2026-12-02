# POLY-134: verdict (architect, POLY-134g)

Read against origin at 32c3243d. Code last changed at dcca7b5c. Full CI was green on 3c0adabc (run 46786065451); dcca7b5c
changes only the bidi guard's extension match, and its red→green is in red-run.md (B6). Each row is checked against the inventory's
condition, the ruling's §3 line, and red-run.md.

**Result: pass.** The one condition, V1 (B5), is closed at 57d7db80. The red is 852cf08a; qa-engineer reproduces it in red-run.md.
Read: the exemption now requires `FUNCTION`/`PROCEDURE`, then an optionally qualified name (plain or quoted), then `(`. `EXECUTE ON` is
unchanged. Four refused cases and four trigger-form pass cases were added. The three measured bypass forms now return `dynamic-execute`.

| Row | Result | Evidence |
|---|---|---|
| B1 lint | pass | `generate.mjs` `poly/svelte` adds `no-restricted-syntax` for `bind:innerHTML`/`outerHTML`, `innerHTML`/`outerHTML` assignment (computed too), the three parse calls and `document.write`/`writeln`, under `noInlineConfig`. The `bind:` fixture has `contenteditable`, so its failure is the rule's. Each fixture `@expect`s the rule id. Red: e7c9b64b, 10 fixtures |
| B2 hook | pass | Exact `toBe('<html data-sidebar="collapsed">')` / `"expanded"` for all eight values; placeholder case. Both plants red (red-run.md) |
| B3 forged revoke | pass | One urlencoded form; only Origin varies (foreign, missing, `null`, http). Exact 403 body, and both rows counted in the database. The positive case revokes `other` and keeps `mine`. Plant `trustedOrigins: ['*']` red |
| B5 scan | **conditional (V1)** | `dynamic-execute` and `PINNED_EXECUTE` as ruled. E1: `pinSpent` is per call, so the pin is spent once per file, tested twice-in-0019 → 1 problem. E2: the compare is exact in case and qualifier, with whitespace collapsed; comments are stripped first. 11 refused forms, 6 pass forms, 6 pin variants, checks asserted by id; `checkFolder` clean |
| B6 bidi guard | pass | Reads `git ls-files -z`; a git failure exits non-zero. Source and text extensions (`/i`) and extensionless files are scanned whatever bytes they hold; a NUL skips only other files. Tests run in a temp repo and assert path:line:col; they cover .md, .sql, extensionless, upper-case extension with NUL, untracked passes, a PNG skipped, the marks pass, and the step sits in the always-on `guard` job |
| B7 mail | pass | Dotted quad in four dot forms added to `LINK_SHAPED`. Asserted on the rendered subject and text, inviter and entity; U+3002 quad and `Host 192.168.0.1 now` left out; `Fund 2.0`, `v1.2.3`, `Trust 2024.1` kept |
| B8 planted faults | pass | Held press (4 plants), O6 corpus, C5.3 (reading below), SC 7.14: old test green under the plant, two dead cases added, red, then green |
| B10 Secure | pass | Exact cookie strings under stubbed `http:` and `https:` for both cookies; no Domain or HttpOnly, at most 400 days |

## V1 (B5): `EXECUTE function;` passes the scan. Measured

The ruling exempts any `EXECUTE` whose next word is `FUNCTION` or `PROCEDURE`. Both are unreserved, so a PL/pgSQL variable may
carry either name. Postgres 17 (local scratch cluster) ran
`DO $$ DECLARE function text := 'SET ROLE ' || 'evil'; BEGIN EXECUTE function; END $$;` and ended on `current_user = evil`.
`checkSql` at dcca7b5c returns `[]` for `DECLARE function text := 'SET ' || 'ROLE evil'; … EXECUTE function;` and for the same with
`procedure`; with a variable `v` it returns `dynamic-execute`. `on` cannot be a variable (syntax error, measured).
**Fix (ruling §1 amended):** the exemption needs `EXECUTE FUNCTION` / `EXECUTE PROCEDURE` followed by a function name, optionally
schema-qualified, plain or double-quoted, then `(`. `EXECUTE ON` stays.
**Tests, red first:** `EXECUTE function;`, `EXECUTE procedure;` and `EXECUTE function || '';` are refused as `dynamic-execute`. The
trigger forms (with and without a schema, and a quoted name) still pass, and `checkFolder` stays clean. Reach today is bounded:
`poly_migrator` can switch only to the roles the scan already allows, and the tracking-insert backstop holds.

## B8, C5.3: what the red proves

The plant (apply on mount when `returned`) goes red at line 318 because the applied press, its step-up expired, is refused and the check
step replaces the dialog. That red is caused by the fault and by nothing else: without the plant the dialog stays. So the row is shown
red by its fault. It does not show that `expect(writes, 'nothing is sent on arrival')` has teeth, and that line is the direct
statement of "applies nothing". **Test change (follow-up F1):** after `waitForURL`, wait for the network to go idle and assert
`writes` equals `[]` *before* the dialog assertion. Re-run the plant: the red must read `nothing is sent on arrival: expected
['PATCH 403'] to equal []`.

## Follow-ups (not fixed here)

- F1, C5.3: closed at a4fb63d4. The test now waits for `networkidle` and asserts `writes` before the dialog. The plant is red on
  `nothing is sent on arrival` (line 320), as recorded in red-run.md.
- F2, B1: `window.document.write(…)`, `Object.assign(el, { innerHTML })` and `el['inner' + 'HTML']` are not refused. They are
  outside the condition list and none is in the source today.
- F3, B6: a UTF-16 text file is read as UTF-8, so its controls are missed. tsc reads UTF-16 with a BOM; the vite/esbuild build does
  not (unmeasured). Decode on a UTF-16 BOM.
- F4, B7: a quad in full-width digits (U+FF10–U+FF19) is kept. Whether any mail client links it is unmeasured.
- F5, generate.mjs: `const GLOBALS =Object` is missing a space (format only).
