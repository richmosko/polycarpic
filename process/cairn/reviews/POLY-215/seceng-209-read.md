# seceng read of POLY-209's ruling (§1.4, §1.5, the copy path, S14)

Read against `origin/feature/poly-209-chart-templates:process/cairn/reviews/POLY-209/ruling.md` @ a70804ad, with migrations 0050 (apply grants l.362–364, l.795) and `app.has_role` (excludes a locked seat).

## Verdict

§1.4, §1.5 and the copy path hold as ruled. S14 is met: the copy writes as poly_app through `createAccountAt` (`lockParent` `FOR NO KEY UPDATE` plus the shape guard's `FOR SHARE`), into an entity that is not yet committed, so nobody else can see it or flip a parent in it. `apply_chart_template` still runs only from the entity-insert trigger. There are no must-fix lines. One line must be added to §1.5 (W1). The rest are tests.

## Must-fix

None.

## Ruling line to add

- **W1 (§1.5).** Append: "The `USING (true)` policies hold only while every row of the three tables is system data written by migrations. No login role gets INSERT, UPDATE or DELETE on them. A template saved from an entity's chart (the issue's third criterion) does not go into these tables under these policies. It needs its own ruling and a policy scoped to its owner first." Reason: the issue's acceptance criterion "save an entity's chart as a template" would put tenant account names into rows every user reads.

## Tests (red on a faulty build)

- **W2 (§1.4).** T6 as ruled. Also: as poly_app, `INSERT entity … chart_template = 'nope'` → 23503 (FK); `has_column_privilege('poly_app', 'public.entity', 'chart_template', 'UPDATE')` is false, and no role holds UPDATE on it (catalog). Red on a build that grants UPDATE or drops the FK.
- **W3 (§1.5).** Catalog: on each of the three tables, poly_app holds SELECT only, and the only poly_app policy is `FOR SELECT`. Red on any INSERT, UPDATE or DELETE grant, or on an `ALL` policy.
- **W4 (§1.6).** Catalog for `app.apply_chart_template(uuid, text, text)`: `prosecdef`, owner poly_journal, `search_path ''`, and EXECUTE held by its owner only. Check poly_app, poly_owner and PUBLIC by name: 0050 granted poly_owner and revoked it at l.795, so the new signature repeats both steps. The old signature is gone, and gate-check lists the new one. As poly_app, `SELECT app.apply_chart_template(<own entity>, 'trust')` → 42501. Red on a build that leaves EXECUTE with poly_app or poly_owner.
- **W5 (copy source).** T4 as ruled, plus a source where the caller's seat is locked. `app.has_role` refuses it, so the answer is the same `copy_source` and no entity is created. All five refusals have byte-equal bodies.
- **W6 (copy reach).** The copy reads the source only as poly_app under RLS, never through a definer (read at the build review). A copied `copy_row` text names only a row of the source, which the caller manages. The route log for a copy carries `entity_id`, outcome and counts, never a source account name (a log-absence test that asserts no `dropped`).
- **W7 (S14, forward).** If a later path inserts accounts as poly_journal into a committed entity, it locks each parent `FOR NO KEY UPDATE` first. Nothing in a70804ad does.

## Note for the architect (functional, not security)

§2.5(b) can fail in a case T3 does not test. Take a source account X that has been made contra and has accounts under it (added after the flip). In the target, X matches a template row that already has template children. `editAccount` must flip that row, and 0059's C3 refuses it. The result is `copy_row`, and the whole copy rolls back. T3's "flipped one contra" should include a contra account that has children.
