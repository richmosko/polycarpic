# Flow: Dashboard glance

**Story (PRD §4.2):** As the Principal, I want a dashboard of financial health per entity, so that I can tell at a glance how each entity is doing without opening separate spreadsheets or provider sites.

```mermaid
flowchart TD
  start([User logs in]) --> default[Land on default entity:\nlast-viewed, else the user's\nown Person entity]
  default --> render[Render dashboard in one server load:\nnet worth, accounts, summary, recent activity,\npending tax liability, allocation]
  render --> switch{Switch entity?}
  switch -- yes --> picker[Entity switcher\nPerson / Trust / Business / Household]
  picker --> filtered[Re-render scoped to\nuser's membership on that entity]
  filtered --> render
  switch -- no --> drill{Drill into a number?}
  drill -- yes --> source[Navigate to source:\nsee DESIGN § 5.2, Where each figure goes]
  drill -- no --> idle([Glance complete])
```

**Notes**
- Every number on this screen is clickable through to its source (Overview principle: "every number earns trust").
- Filtered strictly by membership (owner / manager / viewer) — no transitive access via a parent entity (PRD §5 permission model).
- Viewer-role household members see the household's shared accounts and their own entity, never another member's entity (PRD §4.9).
- **One server load, no skeleton:** the page renders every figure in its first paint, so it draws no skeleton and no spinner. The book-value form, its link targets and the seed-less states are in DESIGN § 5.2 (`index.html#dashboard-book`, `#dashboard-seedless`).
