# POLY-131 inventory (backend-lead, against the tree at c7314bc7)

Method: read the code at the paths below and grepped the tree; nothing was run. Sizes: S under 1 h, M 1 to 3 h.

| Item | Lives at | Reproduces? | Build plan | Size |
|---|---|---|---|---|
| S4 set_config false positive | `scripts/layers/plugin.mjs:112-119` (`setConfigNotLocal`) | Yes. The regex `set_config\s*\(([^)]*)\)` stops at the first `)`, so the arguments of `set_config('a', coalesce(x, ''), true)` are cut inside `coalesce(`; the split on `,` then reads a wrong third argument and the line is refused (false positive). The same cut can let a non-literal third argument that follows a nested `)` pass, so the fix must cover both directions. | Replace the regex with a small scanner: find `set_config(`, walk to the matching `)` counting depth and skipping quoted strings, split on depth-0 commas, test the third argument. | S |
| S6 comment stripping not quote-aware | `plugin.mjs:135` (two blind `replace` calls) | Yes. `--` inside `'..'` or `$tag$..$tag$` strips the rest of the line, so a later SET is hidden. `SESSION_SET` anchors on `(^\|;)`, so the hidden statement must follow a `;`. | Quote-aware stripper (single quotes, dollar quotes, double-quoted identifiers), ported from `migrations-check.ts` `stripComments`. | S to M |
| L-1 migration file check | `packages/db/src/migrations-check.ts:29-46` (`stripComments`) | Yes. Quote-aware for `'..'` only. `--` or `/*` inside `$tag$..$tag$` or `".."` is read as a comment and the rest is dropped, although the file says dollar-quoted bodies are scanned. | Teach the scanner `$tag$` (tag grammar, empty tag included), `".."` with `""` escapes, and `E'..'` backslash escapes; strip comments only outside all of them. Tests assert `check` and `detail`, with a positive case. | M |
| HTML-injection gaps (F2, F5, F1) | `scripts/layers/generate.mjs:24-34` (`HTML_INJECTION_SELECTORS`), applied only in the `poly/svelte` block, `files: ['**/*.svelte']` (`generate.mjs:176-186`) | Yes, as described. `document.write` matches the identifier `document` only; `memberNamed` accepts a plain name or a string literal, not a template literal or concatenation; no `Object.assign` selector; the block matches `.svelte` only. | Move the selectors to a shared array, add selectors for the forms below, and apply them to `**/*.{ts,mjs,js,svelte}` (`.ts` needs `tseslint.parser`, already used). Before anything is exempted, run the new selectors over the tree; any hit goes to the lead. | M |
| N3 `configure()` | `packages/db/src/index.ts:3` (re-export), `pool.ts:95` (definition), `startup.ts:6,101-102` (only production user) | Yes. `configure` is exported from the `@poly/db` root, which every package and app may import (`layers.json` `allow: ["db", ...]`). | Remove it from `index.ts`; the apps-only `db/startup` subpath already wraps it as `configureAuthPool`. Tests that need it import `pool.ts` or `startup.ts` by path. Hold with a `tests/layers` case: the root index has no `configure`, and a non-app package cannot import `@poly/db/startup`. | S source, M with test edits |
| L-2 failed ROLLBACK | `packages/db/src/context.ts:185-192`, `packages/db/src/startup.ts:62-65`, `packages/db/src/migrate.ts:163` | Partly built. `context.ts` already releases with an error when ROLLBACK fails (POLY-83 sign-off at 00f3e87). Open: (1) the ROLLBACK error is discarded and the release error is the constant `'rollback failed'`, so nothing reports both errors; (2) `startup.ts:63` swallows a failed ROLLBACK, then calls `client.release()` with no argument, so a broken backend goes back to the pool; (3) `migrate.ts:163` is a plain `pg.Client` in `plan()`, closed by `client.end()` in `finally`, so only the reporting part could apply. | Keep the original error and the rollback error; release the client with the rollback error; throw both (an `AggregateError` or a `cause` chain). Same release fix in `startup.ts`. Test with a client whose ROLLBACK rejects. | S to M |
| `GLOBALS =Object` | `scripts/layers/generate.mjs:34` | Yes. | Insert the space; whitespace only. | S |

## N3: every caller of `configure` from `@poly/db` today

Apps: none. No file under `apps/*/src` imports `configure`. `apps/auth/src/main.ts:57` calls `configureAuthPool` from `@poly/db/startup`. The `configure:` hits in `apps/web/vite.config.ts:14` and `apps/web/tests/**` are Vite proxy options, unrelated.

Production callers: `packages/db/src/startup.ts:102` (`configureAuthPool`), inside the package.

Tests (they import `packages/db/src/*.ts` by relative path, not through `@poly/db`): `tests/db/` battery, wrappers, identity-marker, operator-invite, auth-hash-busy, second-step-lock, second-step-reset, auth-signup-invite, worker-mail-jobs, tenancy, bench/marker-measure, helpers/web-api, helpers/e2e-auth, helpers/auth; `packages/db/src/` pool-errors.test.ts, extended-client.test.ts, marked-of.test.ts. Those that reach `configure` through the `index.ts` module need a one-line import change (about 18 files).

## HTML-injection forms: lint or not

An AST rule can refuse:
- `window.document.write(...)` and `globalThis.document.write(...)`: match a callee object that is a MemberExpression ending in `.document`.
- `Object.assign(el, { innerHTML: x })` and the computed-literal key form: a Property selector inside an `Object.assign` call.
- A template-literal key with no expressions and a literal concatenation (`'inner' + 'HTML'`): needs a custom rule that folds constants (`staticValue` in `plugin.mjs`), not a selector.
- The same forms in `.ts`, `.mjs`, `.js`: widen `files`.

An ESLint rule cannot refuse (needs a seceng reason recorded or a ruling):
- A key built at run time (`el[name] = html`, `el[k()]`, a template literal with an expression). Refusing every non-constant computed key hits unrelated code; precision needs type information.
- Aliasing: `const w = document; w.write(x)`, `const { write } = document`, `Reflect.set(el, 'innerHTML', x)`, `setAttribute('srcdoc', x)`. Partial cover only.
- Any third-party call that parses HTML. The script policy (C-41) is the backstop; none is in the source today.

## Bubble

1. S6 and L-1 are one defect in two copies. `scripts/layers` cannot import from `packages/db` under the layer rules, so either the two stay copies with a shared fixture set, or the scanner lives where both may read. Architect to rule.
2. L-2 is mostly built; the remainder is the dual-error report and the `startup.ts` release. The lead may want the criterion text narrowed.
3. N3 is cheap in source and costs about 18 test-file import edits.
