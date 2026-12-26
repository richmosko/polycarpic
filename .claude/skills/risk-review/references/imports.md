# Imports and parsers

**Paths:** `apps/parser/`, `packages/parse/`, `packages/import/`, `apps/worker/src/jobs/`, `apps/web/src/routes/custodial-accounts/`, `apps/web/src/lib/connections/`.

**Questions**
1. Are untrusted bytes parsed only inside `apps/parser`?
2. Does the worker write only rows that `writer.ts` has checked?
3. Are the 8 MiB and 20,000-row caps kept, and XML entities off?
4. Does every adapter that `adapterFor` can return declare its history cap?
5. Are full account numbers cut to the last four before anything is stored?
6. Does the job enter only through `app.enter_job`, with its grant?

**What should prove it:** `tests/infra/image/parser-sandbox.test.ts` (the `image` job, CI-only), `tests/layers/poly-196-parser.test.ts`, `packages/parse/src/{limits,parse,frame}.test.ts`, `tests/db/import-{writer,grants,policies,enter-job,failure}.test.ts`.

**SECURITY controls:** C-98 the parser sandbox; C-40 upload and row caps; C-34 adapters redact account numbers; C-60 the job principal and its grant.
