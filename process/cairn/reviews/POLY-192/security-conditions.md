# POLY-192 — security conditions (seceng)

Basis: POLY-108 ruling and conditions (`process/cairn/reviews/POLY-108/`), SECURITY R-41, C-33, C-34. The API, the schema and the ledger function exist; this loop adds the page control. No migration.

## 1. R-41, for the Principal

**What can happen.** The last-4 field takes 4 characters only, but the account's name and institution are free text up to 80 characters. Someone typing "Checking 12345678901" stores the full account number. It is then shown to every member of the entity, viewers included, on Custodial Accounts and in the ledger account names made from it, and it travels in every export and backup. It never reaches a log line (C-33). The risk is an accident by the owner, not an attack: the person typing is a manager of their own books.

**Decided 2026-12-04:** no rule, against my recommendation to refuse; this loop, the first form where a person types these fields, is the review trigger. That decision was reasonable: the exposure stays inside people the owner chose to share with.

**Options and their cost in this loop** (estimates unmeasured):
- **A. Refuse** 7 or more digits in a row in name or institution. Message: "This looks like a full account number. Put only the last 4 characters in the last-4 field." Lives in the shared schema (`custodialText`, not `entityName`, so entity names are unaffected), which the page and the API both use, plus the same check in `createCustodialAccount`, the only writer, so a later writer (import) cannot skip it. False positives: a name holding a real long number that is not an account number (a 7-digit policy or reference number); 6 digits ("Trust 201912") still pass. Spacing it out ("1234 5678") gets past it; the rule catches the careless paste, not a determined owner. Rows already stored: none known (staging has no custodial account); the rule applies to new writes only, no database constraint. About +$5–8 of build and tests.
- **B. Warn.** The page shows the same message and asks "Save anyway?"; the API accepts as today. Catches the accident, never blocks. About +$3–5.
- **C. Keep no rule.** R-41 stays as accepted, with a new review trigger.

**Recommendation: A.** The day-to-day cost is small (put the last 4 where the form already asks for them) and it removes a full account number from every viewer's screen and every export.

**Question:** When someone types what looks like a full account number (7 or more digits in a row) into an account's name or institution, should the app refuse it, warn and let them save, or accept it as today?

**What the build does under each answer**
- **A:** `custodialText` gains `.refine(s => !/\p{Nd}{7,}/u.test(s))` (`\p{Nd}`, so full-width and other script digits count); `createCustodialAccount` refuses the same with its own refusal, which the route answers 400 `invalid`, never 404. The page runs the same exported predicate before sending and shows the message above. Tests: 6 digits pass, 7 refused, full-width digits refused, each field alone; refused means 400, no row, no log line. SECURITY R-41 closes into a control.
- **B:** the page imports the same predicate and asks for confirmation; nothing server-side changes. Tests: warning shown at 7, not at 6; confirming sends once. R-41 stays, the warning added to its controls.
- **C:** no code. R-41's trigger becomes: when an edit/rename control or any role outside the owner's household (advisor, accountant) is built.

## 2. Conditions on the form

Each names what turns its test red.

1. **Viewer: no control, API still refuses.** The create control is decided on the server from the session's role and is absent from a viewer's rendered page (not hidden by CSS). A viewer's, a non-member's or an unknown entity's POST stays 404 `not_found`, no row written, no log line (the route logs only `custodial.created` on success). *Red:* the control's markup present in a viewer's render; a viewer POST that is not 404, changes the row count, or adds a log line.
2. **No step-up, no change to it.** Create is the matrix row `chart-rules-edit` (manager+, no step-up), ruled at POLY-108: it reads no credential, moves no money, and the audited action is the provider mapping (POLY-64). The build adds none and removes nothing from the matrix. *Red:* a diff to `packages/tenancy/permission-matrix.json`, or a manager create refused for want of a fresh step-up.
3. **One write path, values never logged (C-33).** The page sends to the existing API; no new form action or endpoint writes custodial accounts (`createCustodialAccount` keeps one caller). *Red:* a canary name, institution and last-4, sent on a success and on a 400, appear in any captured log line, server or browser console; a second caller of `createCustodialAccount` outside tests.
4. **Last-4 is exactly four letters or digits, and a longer value is refused, never cut.** The server rule is the control (`^[0-9A-Za-z]{4}$`, upper-cased before storage). The page must not use `maxlength="4"`: it silently cuts a pasted 16-digit number to its first four, which C-34 forbids (refused, never truncated). Empty means the field is left out of the body, not sent as `""`. *Red:* a pasted 16-digit value produces a request or a stored row instead of the field's error; 3, 5 or 16 characters, `12-3`, or full-width digits accepted by the API; an empty field sent as `""`.
5. **No account data in the URL.** The form submits by POST with a JSON body; it has `method="post"` so a no-JS submit cannot fall back to GET. After create, the URL holds at most the new account's id. *Red:* the canary name, institution or last-4 in the page URL, query or hash after submit, or in a request URL.
6. **Double submit makes one account.** There is no unique key on name, so each accepted POST makes an account and no delete control exists yet. The button is disabled from first click until the answer. *Red:* a double click sends two POSTs or leaves two rows. A deliberate second submit makes a second account; the form says so in nothing more than the list showing both.
7. **Errors say nothing about other entities.** 404 for a viewer, a non-member, an unknown entity and a malformed id are byte-identical. A 400 is `invalid` with no field name and no echoed value. The page shows its own fixed text for each and never prints the server body. *Red:* any two of those four 404 bodies differ; a 400 body containing a submitted value.
