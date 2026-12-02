# POLY-177: security review of the built sha (seceng, POLY-177f)

**Reviewed sha: `89213633`** (origin's tip; it holds backend's `5c54a4a0` and frontend's `ac9e485e`). Read from the code against `security-conditions.md` S1–S4. The only thing run was `packages/db/src/migrations-check.test.ts` (80 passed, which includes the scan of the real migrations folder) and `infra/ci/check-bidi.mjs` (exit 0). qa's gate is the record for the db and e2e runs.

**Result: pass**: `89213633` plus qa's `385651af` (the S2.3 assertion, test-only). The pass also holds at the re-gate sha `32c46aa5`. The only non-test change since `89213633` is frontend's `7c61b7b5` in `routes/entities/+page.svelte`: the status line shows an information icon in place of the check when nothing was applied. That is display only, with no new data, request or rendering path. Head check at `9539704e`: compared with `385651af`, the only non-docs, non-process change is that one page and qa's e2e additions. Those are `iconIn` in `support.ts`, which reads icon shapes in the browser; the success-check and info-icon assertions; and the scrim box in `passkey-offer.spec.ts`. None touches a hook, route, migration or definer. The pass holds on this head. The bidi guard exits 0.

| Condition | Result | Evidence |
|---|---|---|
| S1 schema grant pair | pass | 0032 runs `GRANT CREATE ON SCHEMA app TO poly_govern` as poly_owner, then `SET ROLE poly_govern`, the replace, `SET ROLE poly_owner`, `REVOKE` as poly_owner (the grantor). The last role is poly_owner. |
| S1.1 attributes written out again | pass | `LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''`. The catalog test compares result type, proacl, owner, prosecdef and `proconfig::text` before and after 0032 (`toEqual(before.fn)`), so the `@>` pin at 9ab58c7a is backed by an exact equality with 0031's `{search_path=""}`. |
| S1.2 who gets rows | pass | The `WHERE` clause, the joins, `ORDER BY` and `LIMIT 20` match 0031 word for word. Only the kind CASE and the subject changed. N1 and N2 tests are unchanged. |
| S1.3 name only while seated | pass, all three kinds | The subject for an offer row (not `cap_reached`) is the stripped name when `app.member_role(i.entity_id, i.offer_user_id) IS NOT NULL`, `coalesce`d to `i.email` when it is NULL or empty after stripping; otherwise `i.email`. The whole value is stripped again and capped at 80. Invitation rows are as in 0031. |
| S1.4 scan, end state | pass | `migrations-check` is clean on the real folder. The test shows `has_schema_privilege('poly_govern','app','CREATE')` is false after 0032, and EXECUTE held only by poly_app and poly_govern, as it was. The regex holds `\u` escapes and no literal bidi character (counted: 0). |
| S1.5 red cases 1–6 | pass | `tests/db/offers.test.ts`: the six-row pre-existing-rows case run through 0031 → 0032; the `it.each` over the three kinds (seated / left / strips to empty / noisy and 90 characters long); the catalog and schema-CREATE pins; N1/N2 unchanged. |
| S2.1 no part of the URL | pass | `+error.svelte` reads `page.status` and `page.data.session` only. `pageTitle` returns fixed strings for any status of 400 or more. Its links are `/dashboard` and `/sign-in`, and the other button reloads. `error.html` holds only `%sveltekit.status%`, with no script. `shell.spec.ts:175` sends a marker in the path, the query and the fragment, one request each, and finds none of them in the body. |
| S2.3 headers | pass | On a signed-in 404, `shell.spec.ts:163-164` asserts `no-store` and that the response has no `set-cookie` header at all (`headersArray()`; `headers()` leaves the header out). It was shown red on a temporary `set-cookie` appended in `signedInPage()`, and the revert was checked by diff (`red-run.md`, S2.3 addition). `385651af` touches only the spec and `red-run.md`. Web's only `Set-Cookie` write is `clearDead`, for a dead handle. |
| S2.4 route discovery | pass | The hook is unchanged: the signed-out and held 303s come before routing. Every status below 500 renders the not-found state. No new 403 is thrown. |
| S3 R2 removals | pass | Display branches only, as listed in the conditions. |
| S4 names as text | pass | `NotificationsPanel` renders `{words.text}`. `notices.test.ts:29` keeps `<b>` as literal text for every kind. The tree has no `{@html}`. |

**Notes, none of which blocks the merge.**
- A 403 and a 404 render the same page but keep their own status codes, so a route that hides another entity's resource must answer 404. This loop adds no 403.
- The schema end-state test checks `poly_govern`'s `CREATE` and not the whole `app` ACL. 0032 grants to no other role, so the narrower pin is enough.

**SECURITY lines in the same push:** a §4.2.1 row for `app.my_notices` (who reads, where the names come from, the seated-name rule, stripping), and C-33 extended to the error page and `error.html`.
