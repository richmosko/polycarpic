# Secrets and logs

**Paths:** `packages/secrets/`, `packages/config/` (`log.ts`, `secret.ts`, `log.schema.json`), `packages/db/src/credential-keys.ts`, `packages/import/src/credential-key.ts`, `infra/ops/commands/{set_secret,list_secrets,init_keyring}.py`, `infra/ops/lib/{secrets,keypair}.py`, `infra/lint/policy.json`, `.gitleaksignore`.

**Questions**
1. Does a log call add a key, or a value that could carry a secret, a memo, a payee or an amount?
2. Does a "not logged" test also assert that nothing was counted as dropped?
3. Does `poly_app` gain SELECT on a sealed column?
4. Does the sealing still bind its purpose in the associated data?
5. Is a secret passed as an argument or an environment value, where a file or stdin is the rule?
6. Is a `.gitleaksignore` entry one exact fingerprint with a reason?
7. Does the diff, a test fixture or a note hold a `NAME=value` secret shape? The scan trips on fixtures and on notes that quote them.

**What should prove it:** the `guard` job (gitleaks over the PR range, the bidi check), `packages/secrets/src/*.test.ts`, `tests/config/check-config.test.ts`, `tests/log/canary.test.ts`, `packages/config/src/log*.test.ts`, `tests/ci/gitleaks-pin.test.ts`, `tests/infra/lint.test.ts`.

**SECURITY controls:** C-30 HPKE sealing with bound data; C-31 the app cannot read sealed columns; C-33 logs carry declared fields only; C-74 secrets are files, one set per container.
