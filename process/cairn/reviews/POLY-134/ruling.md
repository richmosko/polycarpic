# POLY-134: ruling (architect, POLY-134g)

The inventory's conditions B1–B10 are the specification. This file settles only B5's rule, the names that would otherwise be picked
twice, ARCH lines, and the tests to avoid.

## 1. B5: the rule is changed. One applied statement is pinned

**Measured.** Every migration was read for the word `EXECUTE` outside `--` comments. There are 120 `EXECUTE ON` (GRANT/REVOKE)
and 69 `EXECUTE FUNCTION` (triggers), plus one dynamic statement: `0019_step_up.sql:81`,
`EXECUTE pg_catalog.format('ALTER TABLE app.sign_in_record DROP CONSTRAINT %I', c.conname);` inside a `DO $do$` body. The rule as
worded refuses 0019, and 0019 cannot be edited: it is applied, and the runner refuses a hash difference (ARCH §6.2).

**Rule.** Check id **`dynamic-execute`**, added to the `Problem['check']` union.
- Every occurrence of the word `EXECUTE` is read: any case, after comments are removed, inside literals and dollar-quoted bodies.
  It is not a dynamic statement when the next word is `FUNCTION`, `PROCEDURE` or `ON`. Every other occurrence is a dynamic statement.
- A dynamic statement passes only if its argument is **one plain literal followed by optional whitespace and `;`**. A plain literal is
  `'…'` whose only escape is `''`. It may not carry an `E`, `U&`, `B` or `X` prefix. It may not be dollar-quoted or followed by a
  second literal: `'SET ' 'ROLE x'` written across a newline is one string in SQL. `INTO` and `USING` are refused too. Allowing
  them later is an ARCH change. The literal stays in the text, so the role checks still read it.
- **One pinned exception:** file `0019_step_up.sql`, exact statement
  `EXECUTE pg_catalog.format('ALTER TABLE app.sign_in_record DROP CONSTRAINT %I', c.conname)`, compared with whitespace runs
  collapsed. It is held in a constant beside `DEFINER_OWNERS`. Adding an entry is an ARCH and SECURITY change.
- **Rejected alternatives.** "Allow `format(` with a literal template" is open to `format('SELECT %I(%L,%L,false)', 'set_config', …)`,
  which names the function through `%I`. "Allow only `%I`/`%L`" is open to `format('SET %I TO %L', 'role', …)`. Neither can be read.
  Pinning one statement leaves no form that cannot be read.
- Note: a prose literal that holds the word "execute" (for example a `COMMENT ON … IS '… execute …'`) is refused. That is fail-closed
  by intent. None exists today.

## 2. Shared names and ARCH

- B5: the check id is `dynamic-execute`. The constant is `PINNED_EXECUTE` in `migrations-check.ts`.
- Every new test title ends in `[red if: <fault>]`, as `tests/infra/web-stage.test.ts` does. `red-run.md` has one row per B-id
  (B1–B8, B10) giving the test title, the fault planted, the failing assertion's message and the sha. The verdict reads it by B-id.
- B6: the paths are as the inventory gives them. No other name is shared.
- ARCH: only B5 changes a stated rule. Its sentence is added to ARCH §6.2 "Ownership" in this commit. No other row changes ARCH.

## 3. Tests that would pass a wrong build: avoid these

- **B1:** a `bind:innerHTML` fixture without `contenteditable` fails as a Svelte parse error, not as the rule. Every fail fixture asserts
  its rule id or message, never "has an error".
- **B2:** "the hostile string is absent" passes when the hook echoes the value escaped. Assert that the attribute equals exactly
  `collapsed` or `expanded`.
- **B3:** a 403 alone proves nothing. Missing auth, a wrong id or a JSON body also fail. Send the same urlencoded form in every case,
  with only the Origin changed. Assert both session rows in the database, and the positive case must revoke.
- **B5:** a case refused only by an existing check (a literal holding `SET ROLE x` gives `role-target`). Assert `dynamic-execute` by
  id. Prove the pin is exact: 0019's statement in another file name is refused, a one-character variant inside 0019 is refused, and
  `checkFolder` on the real folder returns no problems. Also cover an `EXECUTE` inside a comment (passes) and inside a dollar body.
- **B6:** running the guard on a plain directory rather than `git ls-files` in a temp repo. Also checking only that it fails, not
  path:line. Also a "binary" test that skips a UTF-8 file: cover `.md`, `.sql` and a file with no extension.
- **B7:** testing `LINK_SHAPED` alone. Assert the rendered mail: the fallback wording appears, the name does not, and `Fund 2.0` is
  kept. Cover the U+3002 quad.
- **B8:** a plant that goes red for another reason (an import or syntax error, a timeout). The recorded message must be the assertion
  that names the fault.
- **B10:** `toContain('Secure')` passes a build that writes `Secure` on http as well. Assert the exact string under a stubbed
  `http:` and a stubbed `https:`.
