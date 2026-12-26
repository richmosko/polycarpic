# Ledger posting and money

**Paths:** `packages/ledger/`, `packages/posting/`, `packages/db/src/{journal,schema/ledger,schema/posting}.ts`, `apps/web/src/routes/{transactions,general-ledger}/`, `apps/web/src/lib/{journal,gl,transactions}/`.

**Questions**
1. Are amounts `numeric(20,4)` carried as strings end to end, with no JavaScript float anywhere on the path? Are NaN and a zero native amount refused?
2. Is every rule about lines enforced per line, before insert, and not only by a deferred entry check that can be fired early?
3. Are guard triggers ENABLE ALWAYS and listed in `infra/backup/always-triggers.txt`?
4. Does anything UPDATE or DELETE journal rows? The ledger is append-only.
5. Do references across rows use the composite `(entity_id, id)` key?
6. Does a CHECK pass on NULL where it should refuse?

**What should prove it:** `tests/db/ledger-{append-only,rules,property,bounds,chain,chain-verify}.test.ts`, `guard-messages-pin.test.ts`, `gate-trigger-list.test.ts`, `posting-*.test.ts`, `manual-entry-guards.test.ts`.

**SECURITY controls:** C-21 append-only triggers; C-22 balance and same-entity rules; C-23 the actor is stamped from the marker; C-24 the per-entity hash chain.
