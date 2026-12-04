# POLY-131 security conditions (seceng)

Written before the build, against the tree at c7314bc7. Every condition is a gate item: qa writes the test named under it, shows
it red on the current code (or on a named mutant where the current code already passes), and the build turns it green.
"Refuse" means the check reports a problem and the test asserts the problem's code/check name and message, never just "it fails".
Fixtures describe SQL in words where a literal would trip the secret scanner; none here does.

Items marked **W** are new findings in the same rules, outside the seven criteria. They are not gate items unless the lead
scopes them in; each says what it costs.

## LX — one SQL lexer contract (used by S6 and L-1)

S6 (`scripts/layers/plugin.mjs`, regex stripping at line 135) and L-1 (`packages/db/src/migrations-check.ts`, `stripComments`)
fail the same way: the comment stripper does not know where Postgres thinks a literal or a comment starts and ends. One
contract covers both. The safety property: **the stripper removes only text Postgres treats as a comment, and never removes
text Postgres executes.** Where the two disagree, the checker must see more text, never less (fail closed).

- **LX-1 Single-quoted strings.** `'...'` with `''` as the escaped quote is kept whole; `--` or `/*` inside it starts nothing.
- **LX-2 Escape strings.** `E'...'` / `e'...'` (the `E` not preceded by an identifier character) also treat `\'` and `\\` as
  escapes. Fixture: an E-string whose body is backslash, quote, two dashes, then the string closes, followed on the same line
  by `; SET ROLE poly_app;`. Postgres runs the SET; the current single-quote scanner ends the string at the backslash-quote
  and strips the rest as a comment.
- **LX-3 `standard_conforming_strings`.** Both checks refuse any mention of `standard_conforming_strings` (any case, quoted or
  not). Turned off, a plain `'\'` lexes like LX-2 and the checker's model is wrong. Nothing in the tree sets it (grep).
- **LX-4 Dollar quotes.** `$tag$...$tag$` with an empty or identifier tag (letter or `_` first, then letters, digits, `_`),
  matched case-sensitively; the body ends at the first identical closing tag. `$1` is a parameter, not a tag; a `$` preceded
  by an identifier character (`a$b$`) is part of the identifier. The body's text stays in the scanned output (dollar bodies are
  scanned, fail closed, as today). The closing tag is found first; the body is then stripped by the same lexer run on
  the body alone (the arch review's form), so a comment inside a body is removed but can never run past the closing tag.
  A body that is a plain string constant is stripped the same way: harmless, since an `EXECUTE` of a dollar-quoted argument
  is refused (`dynamic-execute`). Fixtures: `SELECT $x$--$x$; SET ROLE ...`
  and `SELECT $x$/*$x$; SET ROLE ...` (the POLY-83 reproduction: today the block form hides the rest of the file), both on
  one line; a nested `$f$ ... $q$ ... $q$ ... $f$` body with a `SET ROLE` after it.
- **LX-5 Quoted identifiers.** `"..."` with `""` as the escaped quote, and `U&"..."`, are kept whole. Fixture: an identifier
  spelled `"a--b"`, and one spelled `"a/*b"`, each followed on the same line by a `SET ROLE`.
- **LX-6 Nested block comments.** `/* /* */ */` is one comment, as Postgres nests them. Fixture (a live evasion in both
  checks today): open a comment, open a nested one, close it, then a single quote, then the outer close, then `SET ROLE x;`
  and a line comment holding a single quote. Postgres runs the SET; a non-nesting stripper ends the comment early, reads the
  quote as opening a string, and hides the SET. An unterminated block comment strips to end of input (Postgres refuses the
  statement, so nothing runs).
  **Nesting is required, not optional.** "Ending at the first `*/` only exposes extra text" holds for a lexer that keeps
  everything it does not drop, but the exposed text is lexed, and a quote inside it opens a false string that moves every later
  boundary. Two measured or code-read cases: (a) the lint, measured on the current regexes at c7314bc7: a comment, a nested
  comment, its close, a single quote, the outer close, then `SET search_path TO evil;` and a line comment holding a quote: the
  rule returns false, and a quote-aware non-nesting lexer keeps the SET behind the false string, off the statement-start
  anchor. (b) the file check, code-read: a comment, a nested comment, its close, a single quote, the outer close, then
  `SELECT '--'; SET ROLE x;` on the same line. A non-nesting lexer reads quote-to-quote as a string, then takes the real
  string's `--` as a comment and drops `'; SET ROLE x;`, which Postgres runs. Fixtures (a) and (b) are gate items.
- **LX-7 Separation.** A removed comment is replaced by at least one space, so `SET/**/ROLE` is still two words.
- **LX-8 Unterminated literal.** An unclosed `'`, `E'`, `"` or `$tag$` keeps the rest of the input in the scanned text.
- **LX-9 Template slot.** In the lint, a `${}` hole (SLOT) is an opaque non-quote, non-comment character: it neither opens
  nor closes a literal or comment.
- **LX-T Test.** The form is two implementations with one shared case table in `tests/layers`. What must be identical:
  (1) **the stripped text, byte for byte**: each row gives an input and the one expected stripped output, and both strippers
  must return exactly that string, not only the same final verdict, since the checks after the strippers differ and a verdict
  match can hide a lexer split; (2) each row also gives the expected verdict of each consumer (lint refuses or passes;
  file-check `check` name or none), asserted with the message; (3) the table is the only home of lexer cases: no lexer
  fixture lives only in one suite, and a test fails if either suite's lexer cases are not the table's rows; (4) the table
  has at least one row for each of LX-1 to LX-9, tagged by id, and a test counts the tags so a construct cannot drop out;
  (5) SLOT rows run against both (the TypeScript stripper treats U+0000 as an ordinary character, which must give the same
  output); (6) each fail row is shown red on c7314bc7 by the same table, so the red run and the green run are one file.
  Positive cases in the same table: a `--` inside a string with no SET after it passes;
  `UPDATE t SET x = '--'` passes the lint; drizzle's `--> statement-breakpoint` lines; every migration file in
  `packages/db/migrations/` still passes the file check, and every source file still passes the lint. If either flags existing
  code, stop and report (standing limit), do not exempt.

## S4 — `set_config` argument split (`plugin.mjs`, `setConfigNotLocal`)

- **S4-1** Arguments are split at top-level commas only: commas inside parentheses, single-quoted, E-, dollar-quoted strings
  and quoted identifiers do not split (the LX lexer, not a second ad hoc one). Pass: `set_config('a', coalesce(x, ''), true)`.
- **S4-2** Exactly three top-level arguments, and the third is the bare literal `true` or `'true'` (any case, whitespace and
  comments around it allowed); anything else is refused: `false`, a parameter (`$3`), a column, `true::bool`, `NOT false`,
  `$$true$$`, a missing argument, a fourth argument. Fail fixtures for each of these; today's code passes some by accident of
  the comma split.
- **S4-3** An unbalanced call (no closing parenthesis before the end of the text) is refused.
- **S4-4** Every call is checked, including one nested in another's argument: `set_config('a', set_config('b', 'x', false), true)`
  fails. Today `[^)]*` stops at the first `)`; a balanced matcher that consumes the outer call must still visit the inner.
- **S4-5** The function name is matched qualified or not and quoted or not: `pg_catalog.set_config(`, `"set_config"(`,
  `pg_catalog."set_config"(` all reach the check (the file check already reads the quoted form; the lint does not).
  A `U&"..."` name followed by `(` is refused outright, as the file check does.
- **S4-6** Positive: context.ts's two existing calls (`set_config($1, $2, true), set_config($3, $4, true)` and the operator
  actor line) still pass.

## S6 — quote-aware comment stripping (`plugin.mjs`)

- **S6-1** The lint uses the LX lexer. Fail fixtures: each of LX-1, LX-2, LX-4, LX-5, LX-6 with a session-level `SET` (not
  only `SET ROLE`: `SET search_path`, `RESET ALL`, `SET SESSION AUTHORIZATION`) after the hidden marker, in a plain literal,
  in a template literal with a hole, in `mode: 'all'` and in `mode: 'sql'`.
- **S6-2** Positive: the same strings with `SET LOCAL x` after the marker pass; a SET inside a single-quoted string that is
  not at a statement start passes.
- **W1 (new).** `SESSION_SET` is anchored at the start of the text or after `;`. Inside a `DO $$ BEGIN SET ... END $$` body,
  or after `THEN`, `ELSE`, `LOOP`, a PL/pgSQL `SET` (session level) is not seen; extended mode does not stop it because it is
  one statement. Fix: also anchor after `BEGIN`, `THEN`, `ELSE`, `LOOP`, `DO` keyword boundaries. Cost: a few lines and fixtures;
  risk of a false positive on an identifier named like a keyword. Recommend in scope.
- **W2 (new).** In `mode: 'sql'`, a non-literal first argument to `sql.raw` / `.query` / `.execute` / `.unsafe` is not tested,
  so `sql.raw('SET ' + 'search_path ...')` passes. Fix: fold `+` of literals and test the result; refuse an argument that is a
  concatenation holding a literal starting with SET/RESET. Recommend in scope only if it flags nothing existing.
- **W3 (new, note only).** The lint passes `set_config('role', x, true)`, which is `SET LOCAL ROLE` by another name and which
  the lint refuses in its SQL form. The database refuses it for every login role (none is a member of another), so this is
  consistency, not exposure. Recommend a fixture that refuses a literal `'role'` / `'session_authorization'` first argument.

## L-1 — migration file check (`migrations-check.ts`)

- **L1-1** `stripComments` meets LX-1 to LX-8. Fail fixtures, each asserting `check: 'role-target'` (or `last-role-not-owner`)
  and the detail text: the two POLY-83 forms (`$x$--$x$` and `$x$/*$x$` then `SET ROLE poly_authz` and no return to
  poly_owner); `"a--b"` then the same; LX-2 and LX-6 forms; a hidden `SET LOCAL ROLE` (`local-role`), a hidden
  `RESET ROLE` (`reset`), a hidden `set_config('role'` (`set-config-role`) and a hidden non-literal `EXECUTE`
  (`dynamic-execute`), so each check behind the lexer is shown reachable.
- **L1-2** Positive: a file with a function body holding `-- comment` text and a role switch that returns to poly_owner passes;
  the pinned 0019 `EXECUTE` still matches its pin (the lexer must not change the text the pin compares); every file in
  `packages/db/migrations/` passes.
- **L1-3** The red run shows each L1-1 fixture returning `[]` on c7314bc7.
- **L1-4** Not a lint matter: the DB-side backstop (tracking insert fails when a file ends off poly_owner; roles outside the
  eight do not exist) stays as C-85 describes; this loop does not touch it.

## H — HTML-injection lint gaps (POLY-134 security-review F1, verdict F2; C-41)

What a lint can refuse (gate items):

- **H-1 Reach.** The HTML-sink rule runs on every product source file: every package and app source file (the
  `poly/layers` block, `.ts/.js/.mjs/.cjs`) and every `.svelte` file. `scripts/**` is outside it: those files ship to no
  product page. Read at the scope decision: the tracker board's (`scripts/cairn/board/board.js`) `innerHTML` writes are
  empty strings, one fixed constant, and issue markdown that goes through DOMPurify (HTML profile only) after `marked`, with a
  plain-text fallback; `scripts/print-pdf.mjs` clears a node with an empty string; `scripts/layers/generate.mjs` holds the sink
  names as data. None needs a finding. No disable comment and no path exemption is added anywhere. Fixture per refused form in
  a `.ts` file under `apps/web/src/lib` and one under `packages/<any>/src`.
- **H-2 Not liftable.** In `.ts` files inline config is live, and `no-restricted-syntax` is not on the disable-proofed list
  (`DISABLE_PROOFED`), so `// eslint-disable-next-line no-restricted-syntax` would lift it. The rule is either a `poly/*` rule
  (already disable-proofed) or its name is added to the list. Fixture: a `.ts` file with the disable comment fails. Also,
  flat config replaces a rule's options per block rather than merging: if the rule stays `no-restricted-syntax`, a later block
  that sets `no-restricted-syntax` for other files silently drops the sink selectors. A `poly/no-html-sink` rule avoids both;
  recommended.
- **H-3 `document.write` through any object path.** `window.document.write(…)`, `globalThis.document.writeln(…)`,
  `self.document['write'](…)` are refused: the callee's object is the identifier `document` or any member expression whose
  last property is `document`.
- **H-4 Sink keys in object literals.** Any object-literal property whose key is `innerHTML`, `outerHTML` or `srcdoc` (identifier,
  string, shorthand `{ innerHTML }`, or static template) is refused, wherever the object goes: covers `Object.assign(el, {…})`,
  `Object.defineProperty(el, 'innerHTML', …)` descriptors and spread into elements.
- **H-5 Sink names as strings.** A string literal or expression-free template literal equal to `innerHTML`, `outerHTML`,
  `insertAdjacentHTML`, `setHTMLUnsafe`, `createContextualFragment` or `srcdoc` is refused anywhere (covers `Reflect.set(el,
  'innerHTML', x)`, `el['innerHTML'] = x`, `` el[`innerHTML`] = x ``, `setAttribute('srcdoc', x)`).
- **H-6 Statically foldable keys.** A computed key built only from string literals and expression-free templates by `+` or
  `.concat` is folded and tested as H-5: `el['inner' + 'HTML'] = x` fails.
- **H-7 Positives.** A dotted read of `el.innerHTML` (existing fixture), `el.textContent = x`, `bind:textContent`, an ordinary
  `obj[key] = v` with a variable key, and a stream's `res.write(…)` all pass.

Per form from the inventory and arch review (ruling):

| Form | Lint? | Ruling |
|---|---|---|
| `window.`/`globalThis.`/`self.document.write(…)` | yes | H-3, gate item. |
| `Object.assign(el, { innerHTML })`, `{ ['inner' + 'HTML']: x }` | yes | H-4 and H-6, gate item. |
| `el['inner' + 'HTML']`, `` el[`innerHTML`] `` | yes | H-6, gate item. |
| `Reflect.set(el, 'innerHTML', x)`, `Object.defineProperty(el, 'innerHTML', …)` | yes | H-5 (a sink name as a string anywhere), gate item. The arch review's key-position rule alone misses these; H-5 is the form I require. |
| `el.srcdoc = x`, `setAttribute('srcdoc', x)` | yes | add `srcdoc` to the sink names (H-4, H-5). A `srcdoc` frame inherits the page's policy, so script still cannot run; refused anyway, nothing needs it. |
| alias of `document`: `const d = document`, `const { write } = document` | partial | worth it: refuse a declarator or assignment whose value is `document` (or `window.`/`globalThis.`/`self.document`), and destructuring `write`/`writeln` or a sink name from anything. Cheap; if it flags existing code, stop and report. The alias passed through a function parameter stays open: H-8. |
| a key computed at run time (`el[k] = v`, `el[f()]`, a template with a hole) | no | H-8: recorded with reason, C-07 stands in. |
| a third-party library that parses or inserts HTML | no | H-8: recorded, C-07 stands in. Adding such a dependency is a seceng review item. |

What a lint cannot refuse, and what stands in:

- **H-8** A key computed at run time (`el[k] = x` with `k` from data or a function), an alias (`const d = document; d.write(x)`,
  `const { write } = document`), and a sink reached through a library (a markdown renderer, a third-party component). The lint
  cannot know the value or the object's type without type information, and refusing every computed write would refuse
  ordinary code. Stand-in: **C-07** (`script-src 'self'`, no `unsafe-inline`, `object-src 'none'`, `base-uri 'self'`): markup
  injected by these paths cannot run script (inline handlers, inline `<script>`, `javascript:` URLs are blocked; a `srcdoc`
  frame inherits the policy). The residual is script-free markup (a fake form or link); `form-action 'self'` limits where a
  fake form posts. Recorded in C-41 as the lint's stated limit, with C-07 as the control. Trusted Types
  (`require-trusted-types-for 'script'`) would close H-8 at run time in Chromium, but Svelte's own runtime writes
  `innerHTML` for templates and would need a policy: not this loop; I will log it as an Open Risks option.

## N3 — `configure()` on the `@poly/db` index

What a wrong placement lets a package do: any package that imports `@poly/db` can call `close()` then `configure({ app: … })`
and re-point the request-path pool at another role's environment (the worker's, say). `withSession` then runs on that role,
and the per-request tenancy guarantees rest on the wrong role's grants. The auth and operator pools refuse a wrong
`DATABASE_USER`; the app and worker pools do not. This is a guard against our own code (a package "helpfully" configuring
pools, a test helper imported by product code), not against a malicious dependency, which already holds `process.env`.

- **N3-1** The `@poly/db` index exports neither `configure` nor `close`. Test: the runtime key set of `import('@poly/db')` has
  neither, and a type test (`@ts-expect-error` on the import) holds it. Shown red on c7314bc7.
- **N3-2** The subpath that carries them is importable only where the architect's ruling places it (apps' startup files, and
  `tests/**`). Lint fixtures: a `packages/<any>` file importing it fails; an `apps/web` file outside the startup path fails
  if the ruling limits it to startup files; the permitted file passes. The import rules hold for `import()`/`require()` too
  (existing computed-specifier rule; one fixture with a static `import()` of the subpath).
- **N3-3** No back door: a relative or deep import of `pool.ts` (`@poly/db/src/pool.ts`, a `../../db/src/pool.ts` path) from
  another package fails lint (POLY-140 rule; one fixture proves it); `export *` from the pool module into the index is caught
  by N3-1's key test.
- **N3-4** Positive: every current caller (tests/db helpers, apps/web unit and e2e tests, packages/db's own tests, startup.ts's
  `configureAuthPool`) still works from the new path; `apps/auth` still cannot reach `configure` (it gets `configureAuthPool`).
- **N3-R** I agree with the architect's R1 to R4: `close` comes off the index, `db/auth` and `db/operator` too, since
  `close` resets the config and is the first half of a re-point. R4(b)'s identity comparison replaces N3-1's name check as the
  gate assertion. Add to R4(a): the allow-list test also covers `db/migrate` (whatever imports it gets a client as
  poly_migrator). The battery's `auth?.close?.()` must be changed, not left to go silent.
- **N3-5 (recommended, small).** `appPool()` refuses unless the configured user is `poly_app`, and `workerPool()` unless it is
  `poly_worker`, matching the auth and operator seatbelts; test per pool with a wrong user, asserting the error class.

## L-2 — failed ROLLBACK

The pooled sites are `inTransaction` (`context.ts`) and the schema check in `startup.ts`. The migrate runner uses its own
`pg.Client` and ends it in `finally`, so nothing it holds is pooled; the criterion's "runner" is read as these two.

- **L2-1** When ROLLBACK rejects, the client is released with an Error (pg destroys it) and is never returned to the pool.
  `context.ts` does this; `startup.ts` line 63 releases with no argument after a swallowed ROLLBACK failure and must not. Test
  with a fake client whose ROLLBACK rejects: `release` called once with an Error; pool `totalCount` drops by one.
- **L2-2** Both errors are reported, each to the party that can act on it: the caller receives the original error object
  unchanged (same identity, class, `name`, `code`), so `respond.ts` and every `instanceof` branch behave as before; the
  ROLLBACK error is the one passed to `client.release(rollbackErr)` (not a synthetic one) and is reported through the
  lost-connection channel (`tell` in pool.ts) as pool name, error type and SQLSTATE, with no message text. This meets
  "reports both errors". Not allowed: wrapping (AggregateError or a new class), and attaching the ROLLBACK error, or any summary of it
  (even its type and SQLSTATE), to the original by `cause` or by any property, enumerable or not: a logger or `respond.ts` path that serialises the original
  would then carry the pg error, whose `client` field holds the connection settings and whose `detail` quotes row values.
- **L2-3** Test asserts: the caller's error is the thrown object by identity; `release` got the ROLLBACK error by identity;
  the channel received type and SQLSTATE and no message or object; the original has no own property (enumerable or not)
  holding anything of the ROLLBACK error (object, message, type or SQLSTATE); the client is removed from the pool, shown by `release` receiving the ROLLBACK error by identity (always a truthy Error), with a mutant that releases it healthy going red. pg-pool's documented contract does the rest: a truthy `release` argument removes and ends the client.
  Same for `startup.ts`, whose result is a status, not a throw:
  the channel report and `release(rollbackErr)` are asserted there.
- **L2-4** Positive: a ROLLBACK that succeeds releases with no argument and the client is reused (`idleCount` 1).

## Items with no security side

- **GLOBALS nit** (`generate.mjs` line 34): format only.
- **`spikes/`, `prototype/`**: already met.

## Docs

After the build I update `docs/SECURITY` C-41 (reach, H-3 to H-6, the H-8 limit and C-07 as its control), C-85's Tested-by
(LX fixtures) and the A-39 pool note (N3). No doc change lands before the build is green.
