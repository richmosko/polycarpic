---
kind: review
issue: POLY-143
author: architect
---

# Build review: form A at 2f51db95 (POLY-143e)

Read against `ruling.md` item 2. I read the code only; nothing was run.

**Verdict: accept, once findings 1 and 2 are fixed.** Findings 3 to 6 accept the build as it stands.

## Must fix

1. **The e2e module is imported on the variable alone.** `vite.config.ts` does `await import(...)` at the top level whenever `POLY_E2E_CLIENT_ADDRESS_HEADER === '1'`, so `vite build` and `vite dev` load the module too when the variable is set.
   - Today `serve.ts` passes the variable only to the preview spawn, so the build does not load it in practice. But the ruling's rule (item 2, "The import is gated on the preview command") and test F12 require the gate in the config itself.
   - The fix: use the function form, `defineConfig(({ isPreview }) => ...)`, and import only when `isPreview` is true and the variable is exactly `1`.
   - F12 must be shown red on 2f51db95's form.
2. **S2 cannot apply its list as built.** `EXPECTED_WAITS` is keyed by test title, but `slot()` writes `slot-waits.jsonl` lines as `{path, waitedMs}`, with no title and no address. So the leg check has nothing to match the list against.
   - Each wait line must carry the test's title (`test.info().title`, or the full title path) and its address.
   - The leg step fails on any wait line whose title is not a key of `EXPECTED_WAITS`, and on a line with no title (fail closed).
   - The list entry's key must equal the real title of R3.5's test, character for character. Today the key is the shorthand `'R3.5 closing (Una)'`.
   - Red: a wait from an unlisted test fails the leg, and so does a line with no title.

## Accepted

3. **7b (the forged-address test) uses support's `test`.** Ruling F8 asked that the forged-address spec import nothing from it, and that does not hold. It is accepted, because 7b's call goes through `request.newContext` from `@playwright/test`, an API request context. Neither `context.setExtraHTTPHeaders` nor the patched `browser.newContext` reaches that context, so it sends no e2e header. It also passes `SHARED` to `slot()`. F8 is read from here on as:
   - a static pin that 7b's call is made through `request.newContext` and passes `SHARED`;
   - plus 7b's own runtime assertion that the address recorded is the loopback one. A leaked header would turn that assertion red, so the failure is loud, not silent.
4. **The fixture patches `browser.newContext`.** It sets an own property on the worker's `browser` and restores it in `finally`. Tests in one worker run one after another, so the patch cannot leak into another test. The spread order lets a spec's own `extraHTTPHeaders` win, which is deliberate.
   - No spec calls `browser.newPage` or `chromium.launch` (grep).
   - Whether every page and fetch really carries the header is proven at run time by F7 and S2, not by reading.
5. **Providers keyed on `SHARED`.** This is correct, not just stricter than the ruling. The provider stacks run their own web without the variable, so the header is not honoured there, and their calls really do share the socket address. Two consequences:
   - The header reaches those stacks' sign-in service without being stripped. That service ignores unknown headers, and F4 covers only the main preview. No action needed.
   - `handle-cookie.spec.ts` and `shell-signed-in.spec.ts` still import `test` from `@playwright/test` and call no `slot()`, so neither needs the fixture.
6. **The address range and its use, checked by reading:**
   - The range check holds under JavaScript's signed shifts: 197.x, 200.x, 127.x and 1.2.3.4 fall outside the range, leading zeros and comma lists fail the regex, and a `string[]` header value is ignored.
   - The variant uses the same `authTarget` expression as `authProxy` (F11).
   - The config names only the variable and the import path (seceng 1), and only the exact value `1` turns it on (seceng 5).
   - Minor, no change asked: `addressFor` uses `workerIndex`, which grows each time a worker restarts. A run with more than 31 restarts throws "address outside the range" and fails loudly.
