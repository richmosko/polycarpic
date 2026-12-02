# POLY-177 + POLY-178: architect verdict (build at 81e330fd)

Read at origin's tip `81e330fd`: backend `5c54a4a0`, frontend `ac9e485e`, qa's `gate.md`/`red-run.md` @ `89213633` + `385651af`, seceng's pass @ `81e330fd`. I read the code against `inventory.md` (R1–R6, Addenda 1–2); I ran nothing. The visual leg is ux-177's `design-review.md`, which had not landed when this was written. The lead cites it.

**Verdict: passes.** No blocking delta. Three test-strength notes (T1–T3) and the follow-ups below.

## Rulings → result → evidence

| Axis | Result | Evidence (at 81e330fd) |
|---|---|---|
| R1 + Add. 2: 0032 kinds | pass | `0032_notice_offer_kind.sql`: three `offer_*` WHENs keyed on `i.offer_user_id IS NOT NULL`; invitation kinds unchanged. `cap_reached` is never an offer. WHERE, joins, ORDER BY and LIMIT match 0031 line for line |
| R1 subject (S1.3) | pass | The name only when `app.member_role(i.entity_id, i.offer_user_id) IS NOT NULL`, inner strip then `nullif('')` then `coalesce(i.email)`, outer strip + `left(…,80)`; a joined invitation keeps the claimer's name |
| R1 construction (S1, S1.1) | pass | GRANT/REVOKE CREATE pair as poly_owner; `LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''`; ends on poly_owner |
| R1 types | pass | `NoticeKind` (+3), `schemas.ts` enum (+3), `openapi.json` regenerated, `noticeCopy` 3 cases, `check` icon for `offer_accepted` |
| R2 removals | pass | §177-8 below |
| R3 panel placement | pass | `NotificationsPanel` `placement` prop; waiting page passes `center` (centred with a scrim at desktop, the same bottom sheet at ≤760) |
| R4 "more" | pass | No route passes `more`; shell.spec asserts none at 1280 |
| R5 + Add. 1/2 error page | pass | `+error.svelte` reads `page.status` and `page.data.session` only; `<500` → not-found, `≥500` → error; no `page.url`, no `page.error`. `pageTitle` covers status, NAV, `/settings` prefix and fallback. `Sidebar` has no current item at `status ≥ 400`. `error.html` holds only `%sveltekit.status%`; Try again is `href=""` |
| R6 shell | pass | `text-sidebar-accent-foreground` on the current item; `bg-secondary text-secondary-foreground` avatar; "Keyboard shortcuts" + `keyboard` icon as data; Theme is one row, `RadioGroup` of three `RadioItem`s (still `menuitemradio`); the phone variant is untouched |

## Criteria

| # | Result | Evidence |
|---|---|---|
| 177-1 | met | `NewEntityDialog.svelte`; `entities.spec.ts` exact string |
| 177-2 | met | `nav.ts` `pageTitle`; `nav.test.ts` (five cases incl. `/settings/sessions`, `/settingsx`, 403/404 over NAV paths) |
| 177-3 | met | `MembersList.svelte` line moved under the row; `offers.spec.ts`: left edge = name ±1, ≤ 2 lines, ≥ 60 % row width |
| 177-4 | met (premise restated, R3) | `passkey-offer.spec.ts` centre within 8 px |
| 177-5 | met | `providers.spec.ts` with and without a passkey; red by mutation |
| 177-6 | met | `templates.ts` has no lowercase `polycarpic`; pins as was/now in `mail.test.ts`, `jobs.test.ts`, `tests/db/*mail*`, `legacy-mailer.ts` |
| 177-7 | met | `tests/db/offers.test.ts` "POLY-177 0032" (an invitation and an offer row per kind; seated/left/blank/noisy `it.each`; rows already in place before 0032 runs; catalog and schema CREATE pins); `notices.test.ts` |
| 177-8 | met | grep at 81e330fd: `email_not_verified` absent from `apps/web/src`; no `offer-waiting` kind (only in a test's `not.toBe` and a stale comment in `waiting.ts:1`); no `mine?.waiting` line; `holdRaised(` only at `OfferView.svelte:42`, the raised path; `setUpCopy`/`waitingCopy`/`severalCopy` have no role-offer branch; ARCH carries the fixture-only note |
| 177-9 | shots taken, check open | `temp/poly-177-built/` (main checkout): 10–13, 15 and `emails-rendered.txt`. Ticking waits on ux's design-review |
| 178-1/2/3 | met | `shell.spec.ts`, `shell-phone.spec.ts` (computed colour = token) |
| 178-4 | met | DESIGN adopts "only with actions" (ux @ 68620781); shell.spec at 1280 |
| 178-5 | met | `error-page.test.ts`, `error-html.test.ts`, shell.spec "signed-in 404" (status, sidebar, no current item, title, `no-store`, no `set-cookie`) |
| 178-6 | open → rests on the SSR test | the README in the shots folder: a fixture that deletes memberships still shows the own Person, so the state is not reachable; rests on `entity-selector.ssr.test.ts` as the restated criterion allows. The lead ticks it on that basis |

## Reading 1: pins changed as was/now

- **shell-cues V7 (Theme check → segment fill): weaker.** Before, the test showed a visible check icon on the checked item and on no other. Now it asserts the checked item's fill differs from the other two, which share one. The fill is `--card` on a `--muted` track: 1.06:1 in light (#FFFFFF on #F9F8F8) and about 1.0:1 in dark (#0D0E0F on #0F1112). So the pin passes a fill no one can see. What the user actually sees is the text colour (`--card-foreground` against `--muted-foreground`), the weight and a `shadow-sm`, and the test asserts none of these. `aria-checked` is still pinned. The phone menu has drawn the same segment since POLY-133. Follow-up F1.
- **shell.spec token pin (first link → `a:not([aria-current])`): holds.** It still proves sidebar links use `--sidebar-foreground`. The current item is pinned separately to `--sidebar-accent-foreground`.
- **shell.spec current item (`light` → `dark` on the "not plain ink" line): holds, and corrects qa's own new test.** In light the two tokens are equal (#F2F2F3 for both), so the line could only hold in dark. Contrast, unmeasured by the test: #096FA5 on #E3F0F7 is about 4.6:1.
- **banner / waiting ×2 / offer-page (role-offer words → invitation words): hold for R2.** They now pin that the removed branches are gone (a role offer reads as `offer-open` / the invitation words, never the old role-offer text), which is what R2 rules. They no longer guard role-offer wording, by design.

## Reading 2: reds against the parent sha

All reds ran at `8b1802b0` with the tests overlaid. Where the red was "module or function missing" it proves the test runs, not that each assertion discriminates:
- **T1 (178-5):** red was "Failed to load url" and `ENOENT`. The marker-absent case (path, query, fragment, message, `%3Cb%3E`, `%E2%80%AE`) was never shown red. By construction it renders with those markers in `page.url` and `page.error`, so any echo fails it. Residual small. Test 403 == 404 likewise.
- **T2 (177-2):** red was `TypeError` for all five; the cases themselves were not shown red one by one. Each pins a distinct value, so a wrong mapping fails it. Residual small.
- **T3 (177-7, S1.5-2):** at the base every case fails on the kind before reaching the subject. The "left → address" assertion was not shown red against a body that returns the name with no seat test. It plants a left member named 'Lee Left' and expects the address, so that body would fail it. seceng accepted it. Residual small.
- 177-3 asserts more than §5 (≥ 60 % width as well). 177-5 and S2.3 were shown red by mutation. 178-3's keyboard case and R4's case pass at the base by design (positive guards).

None proves less than its §5 line in a way a wrong build could pass, apart from V7's fill (Reading 1).

## Reading 3: 0032 as it merges

`5c54a4a0` fixed the first push (`NULLIF` as syntax; the regex back to escapes). At 81e330fd the file holds no literal U+202A..U+202E or U+2066..U+2069: a byte grep finds none and `check-bidi.mjs` is clean. Every range is written as the backslash-u escapes for U+202A..U+202E and U+2066..U+2069, as in 0031. qa's gate ran all 77 `tests/db` files with 0032 applied; `migrations-check` is clean (seceng).

## Follow-ups (not fixed here)

- **F1** V7: pin the visible selection cue (text colour or weight, or the shadow), not the fill. ux to say whether a `--card`-on-`--muted` segment meets non-text contrast (1.4.11) or needs a stronger fill, phone variant included.
- **F2** `waiting.ts:1` comment still names `#offer-waiting`.
- **F3** `MembersList` keeps `mine && !mine.waiting` on the buttons. It is harmless (fixture-only), and it is the last place a waiting role offer is handled.
- **F4** The "Reference" chip on the error page needs `handleError` to mint an id (DESIGN allows leaving it out).
- **F5** The drill-down back link and the open "More actions" menu are shot by the first issue that builds one (POLY-178's restated criterion).
