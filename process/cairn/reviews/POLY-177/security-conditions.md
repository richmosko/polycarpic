# POLY-177: security conditions before the build (seceng, POLY-177f)

Read against the inventory with Addenda 1 and 2 (frozen ruling). S1.1–S1.3 add to R1 and stand over Addendum 2's "grants unchanged": the grants on the function do not change, but 0032 needs the schema grant pair. Each condition is checked again at the stage-2 review of the built sha.

## S1. Migration 0032 (R1 as amended)

**Ruling change: R1 needs a temporary `CREATE` grant on schema `app`.** `CREATE OR REPLACE FUNCTION` checks `CREATE` on the schema even when the function already exists, and 0031 revoked that grant from `poly_govern` at its end. So 0032 does, as poly_owner: `GRANT CREATE ON SCHEMA app TO poly_govern`, then `SET ROLE poly_govern`, the replace, `SET ROLE poly_owner`, `REVOKE CREATE ON SCHEMA app FROM poly_govern`. That is the same pair 0025, 0027 and 0031 use.

- **S1.1 The attributes are written out again.** A replace keeps the owner and the grants, but not the function's attributes. The new text says `LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''` again. If `SECURITY DEFINER` is left out, the replace silently turns the function into an invoker function.
- **S1.2 What it returns, and to whom.** The `WHERE` clause stays as 0031 has it, word for word: recipient = `app.current_user_id()`; the invitation's `inviter_user_id` = recipient; the entity in the payload = the invitation's entity; the recipient is still `owner` (N1, N2); `LIMIT 20`. The CASE is the only change to `kind`.
- **S1.3 The member's name tells the owner nothing new.** For each of the three offer kinds (`offer_accepted`, `offer_declined`, `offer_cancelled`), `subject` is the offered user's `name` only while that user still holds a membership on `i.entity_id` (`app.member_role(i.entity_id, i.offer_user_id) IS NOT NULL`). Otherwise `subject` is `i.email`, which the owner already reads through `app.entity_invitations()`. The fallback is the same when the name is NULL or strips to empty. Without this rule, a member who leaves (or deletes the account) and later renames themselves would show the owner a current name the owner no longer shares an entity with. The whole chosen value goes through 0031's control/bidi regex (as escapes) and `left(…, 80)`.
- **S1.4 Scan and pins.** `migrations-check` is clean on 0032: role targets are only `poly_govern` and `poly_owner`, the last switch is to `poly_owner`, and there is no `EXECUTE` (a sql body has none). `definers.json` and the EXECUTE grant pins do not change. Afterwards `poly_govern` holds no `CREATE` on `app`.
- **S1.5 What the test must show red** (cases in `tests/db/offers.test.ts`; refusals and absences assert the exact rows):
  1. Addendum 2's six rows in one test: an invitation and an offer each for joined, declined and cancelled (owner_transition), each with its exact kind and subject (the address for an invitation's declined and cancelled, the name for every offer kind). `cap_reached` is unchanged. Red on 0031, and red on a CASE that maps every row of one type to the offer kind.
  2. If the offered member has left the entity, an `offer_accepted` and an `offer_declined` row both show the address and not the name. Red on a body that returns the name with no membership test.
  3. A name holding U+202E, a control character and 90 characters comes back stripped and 80 long.
  4. Catalog: `prosecdef` true, `proconfig` = `{search_path=""}`, owner `poly_govern`, EXECUTE held by `poly_app` and the owner only, none by PUBLIC. Red on a replace that leaves out `SECURITY DEFINER`.
  5. After migrating, `has_schema_privilege('poly_govern','app','CREATE')` is false. Red if the REVOKE is dropped.
  6. The N1 and N2 cases still return no row: a lowered owner, and a payload naming another inviter's invitation.

## S2. The error page (R5 as amended) and `error.html`

- **S2.1 It renders no part of the URL**: no path, query or fragment, and no `title` or attribute holding one. It also never renders `page.error.message`, `page.error` in any form, a stack, a route id, or any `next`/`redirect` value. Every link and button points to a fixed path (`/dashboard`, `/entities`, `/sign-in`) or reloads. None of them is built from the URL, so the page cannot become an open redirect. qa puts a marker in the path, the query and the fragment, one request each, and asserts that none of them is in the HTML.
- **S2.2 Path chip: I agree with withdrawing it.** I see no reason to put it to the Principal. Text only, it could carry no markup or script, but it would still be attacker-chosen words inside the app's frame. The page loses nothing a user needs by leaving it out, because the address bar already shows the path.
- **S2.3 Headers.** A signed-in error goes through `signedInPage()`, so it keeps `cache-control: no-store`. On `/invitation` it also keeps `referrer-policy: no-referrer`. The page adds no `Set-Cookie`, no load, no endpoint and no inline script outside Kit's own. qa asserts `no-store` on a signed-in 404.
- **S2.4 Who learns which routes exist.** Signed out, every path outside `PUBLIC_ROUTES` gets the same 303 to sign-in before routing. A held user (second step required) gets the same 303 to set-up on every path but the two set-up paths. Neither sees a 404 for a path that does not exist, so neither can tell which paths exist. Signed in, a 404 says only what the nav already shows. 403 renders the same as 404. The **status code** still differs, so any route that hides another entity's resource answers 404, not 403. FE throws no new 403 in this loop.
- **S2.5 `error.html`** contains no placeholder other than `%sveltekit.status%`: never `%sveltekit.error.message%`. It has no script, and its Try again is a plain reload link.

## S3. R2's removals: none is a guard

Every removed branch is display only. `SecondStepSetup.svelte:213`: no server source sends `email_not_verified`. An unknown code falls to `FAILED`, which is the closed outcome, and POLY-179 (if built) must add its own copy. The `offer-waiting` banner, `waitingCopy`/`severalCopy`/`setUpCopy`'s role-offer branches and `MembersList`'s `mine?.waiting` line are text. `holdRaised` (`offer.ts:16`) is an in-memory display hint that grants nothing. The `raised` accept path at `OfferView.svelte:42` stays. Seating, roles and the set-up gate are decided in the database and the hook, and the removals touch neither.

## S4. Names render as text

The new line ("<name> declined your offer of the <role> role on <entity>.") is a string built in `notices.ts` and interpolated as a Svelte text node. The `{@html}` lint (`tests/layers/fixtures/24-svelte-html`) bans the alternative. Entity and member names are stripped and capped at the reader (S1.3). qa's `notices.test.ts` case uses a name holding `<b>` and expects it back as literal text.
