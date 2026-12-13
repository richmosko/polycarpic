# POLY-220 qa run 13: feed-identity on 4e6ad56c (seceng N2, build @ 29c5364c)

`tests/db/feed-identity.test.ts`: 8 passed, 0 failed.

- **Refusal, three non-session kinds** (`system:qa_probe` with `job_entity_id`, `signup`, `auth`): `map_provider_account` and `move_feed_start` each give 42501 "no user in context"; the tracked-only unmap leaves `tracked` as it was.
- **Positive control:** a fresh-session owner's move commits.
- **Fault test, seen red on the stripped bodies:** with `v_kind IS DISTINCT FROM 'session'` removed from both definers inside the test's own transaction (never committed), the unmap was admitted and the move reached `step_up_required`. Afterwards a fresh superuser read matched the beforeAll snapshot (body holds the check, security definer, owner `poly_journal`, `proacl`), and both definers refused again with 42501.
- **Why `web` was dropped from the kinds:** `app.tx_identity` does not admit it (`tx_identity_kind_check`: the kinds are `session`, `signup`, `auth` and `system:*`). A `system:*` kind also needs `job_entity_id` (`tx_identity_job_scope_check`), so the job identity is scoped to the entity. The first run (ed6acd8f) failed on those two constraints in my plant, not on the build.
