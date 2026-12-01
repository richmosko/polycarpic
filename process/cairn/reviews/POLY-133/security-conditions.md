# POLY-133 security conditions (seceng, before the ruling)

Read against the feature branch at `22bc9266`. Each condition is numbered (S1…) so the ruling, the build and the review cite it. "Test" lines say what a test must show; each is shown red on the fault before green (red-first rule).

## 1. Last-viewed entity hint

**Form.** A cookie written by the browser (`document.cookie`, as `sidebar-state.ts` writes `sidebar:state`) is the form I require. The server must read it at `/` before the redirect, and a client store the server cannot read (localStorage, sessionStorage, IndexedDB) would move the choice into a client-side redirect after first paint. A database column is out (lead decision 1, no migration). The architect names the cookie and its writer within S1–S9.

- **S1 Written by the browser only.** No `Set-Cookie` from web. The three no-Set-Cookie guards (inventory §5) stay unchanged and green; none gets an allowance for this cookie.
- **S2 Value.** One entity id, lowercase canonical UUID, nothing else: no user id, no name, no JSON. The browser writes the id the page *resolved* (`currentEntity` against `switcher`), never the raw `?entity=` string.
- **S3 Attributes.** `Path=/; SameSite=Lax; Max-Age` ≤ 400 days; `Secure` whenever `location.protocol === 'https:'`; no `Domain` attribute (host-only). Not `HttpOnly` (it cannot be, being written by script); that is acceptable because the value grants nothing (S5).
- **S4 Server read.** Read with `event.cookies.get`, checked against `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/` and then matched in memory against the ids `listMyEntities` returned in the same request. The raw value never reaches SQL, a log line, an error message or page data.
- **S5 A hint, never an authority.** It only chooses which of the user's own entities the redirect names. Row-level security decides every read. The redirect `Location` is built from the matched list entry's id, never from the cookie string.
- **S6 Never echoed.** Not into `transformPageChunk`, the page, `__data.json`, a header or a redirect (other than as S5's matched id).
- **S7 Hostile or stale value.** Garbage, an oversized value, a well-formed id the user holds no role on, a purged entity, or an entity the user has since left: each is silently ignored. The order continues as lead decision 2 states (newest joined, else own Person): no error page, no 4xx/5xx, no log line carrying the value. Worst outcome is landing on the fallback entity.
- **S8 Held user.** A user held at the second-step gate reads no hint and loads no entity data. The hint is read after the gate's early return (POLY-150 R1.3), never before it.
- **S9 Shared device.** The cookie outlives sign-out and the next account on that browser can read it. It reveals one entity UUID, never a name or anything else. A UUID is not a secret here (S5), so this is accepted with no further control; sign-out clearing the cookie is welcome but not required.

**Tests (in `hooks.server.test.ts` or the `/` load's own test, beside POLY-134 c3's `sidebar:state` case, same shape):** for each of {garbage, 4 KB value, `<script>`/quote payload, a foreign well-formed UUID, a purged entity's id}, the `/` answer redirects to the fallback entity and its body, headers and `Location` contain no byte of the value. One positive case: a valid own id lands on it. One held-user case: a valid hint is not read (the redirect or held page carries no entity). A web response sets no cookie (the existing guards cover this; no new allowance).

## 2. Address carrier `?entity=`

- **Leaks, checked:** Caddy's logger strips every query string (`infra/caddy/Caddyfile` l.11), so the id is not in access logs. Caddy sends `Referrer-Policy: strict-origin-when-cross-origin`, so another site receives the origin only. The id is in browser history and in any link the user copies. A non-member who opens a shared link gets nothing for it (S11). The sign-in redirect carries it in `next=` through `safeNext`, unchanged. Leaked: one UUID and nothing else. Accepted.
- **S10 Links carry the resolved id.** Every in-shell link, the breadcrumb, the switcher's choice and the sheet's links build `?entity=` from the resolved id (`URLSearchParams`), never by copying the incoming query string. A hostile `?entity=` is never propagated into the page's links.
- **S11 Still a hint.** A foreign, garbage or stale `?entity=` resolves to the fallback as `currentEntity` does today. The page names the entity it actually shows. Every DTO read is scoped by row-level security, never by the parameter alone. No route returns 403/404 because of the parameter: an answer that differs for "exists but not yours" and "does not exist" would be an oracle.
- **S12 Not rendered raw.** The raw parameter appears in no text, title, `aria-label` or attribute.
- **Test:** a page opened with `?entity=<foreign uuid>` and with `?entity="><x>` shows the fallback entity in the selector, and no `href` on the page contains the raw value.

## 3. Avatar cluster: what each role may learn

SECURITY §4.2.1, row "Read the entity's membership list": viewer **own row only**; manager and owner **every member** (display name, role, founder flag, user id). A member's initial is derived from their name, and the member count is a fact about the list, so both fall under that row.

| Role | May learn | May not learn |
|---|---|---|
| viewer | their own initial; the entity's initial | any other member's initial, the member count, the "+N" chip, whether the entity is shared |
| manager, owner | up to 3 members' initials and "+N" for the rest | pending invitations or offers (never counted) |

- **S13 One source.** Members come only from `app.my_entity_members()` (`myEntityMembers`), which already applies this row. No new definer, no count function, no direct read of `membership`. "+N" is counted from the rows that function returns, so a viewer's cluster is one circle and never shows "+N".
- **S14 Minimal page data.** Page data carries, for the current entity only, at most 3 initials and one count. No user ids, full names or other entities' members go to the browser.
- **S15** The read sits behind the held-user early return (S8). Initials render as text, never `{@html}`.
- **Forms that pass:** (a) the entity's initial in one circle, as the styled screens draw it: no new read, passes for every role; (b) members per S13–S15: passes. A form that gives a viewer the count, or any initial other than their own, fails.

## 4. Phone menu sheet

No security bearing beyond the existing rules: the sheet holds the sidebar's same links and the same avatar menu (S10 applies to its links). Focus trap and scrim are accessibility only. The sheet must not offer an action the sidebar does not.

## 5. Actions against SECURITY §4.2.1

| Action | Matrix row | viewer / manager / owner | Step-up |
|---|---|---|---|
| Choose an entity (switcher radio) | Read dashboard… (navigation to a read) | ✓ / ✓ / ✓ | none |
| Manage entities (link to `/entities`) | navigation; each action there keeps its own row | ✓ / ✓ / ✓ | none at the link |
| Avatar cluster (display only) | Read the entity's membership list | own row / ✓ / ✓ (S13) | none |
| Sheet nav links | Read rows of each screen | ✓ / ✓ / ✓ | none |
| Sign out (avatar menu, also in the sheet) | self | self | none |

Every action passes. If the cluster becomes a control (e.g. opens the members list), it is a link to the members page and S13 still holds there.

## Out of scope (POLY-134 umbrella)

- `sidebar:state` and `poly-theme` are written without `Secure` on https; S3 applies the attribute to the new cookie only. The two existing cookies need the same change.

## Check of the ruling (`ruling.md` @ a95e6065)

R1–R11 meet S1–S15. R3's extension passes: the layout reads the hint under S4–S7, and `current` is always a list id. S8 holds by structure: the hooks gate sends a held user from `/` and every shell page to set-up before any load runs, and the layout returns early on the set-up page. One condition added:

- **S16 Same-origin paths only.** `withEntity` accepts only a path that starts with exactly one `/`. A path starting with `//` or `/\` (an address like `https://<host>//evil.example` gives `page.url.pathname` = `//evil.example`, and an error page still draws the switcher) is replaced by `/dashboard`. Otherwise `goto(withEntity(page.url.pathname, id))` becomes a protocol-relative jump to another site. **Test:** `shell-data.test.ts`: `withEntity('//evil.example', id)` and `withEntity('/\\evil.example', id)` both start with `/dashboard?`.
- Uppercase UUID in R11: S2's regex is lowercase, so `readEntityHint` returns `null` for it. The test expects `null`.
- **Addendum 3 (A3.1) passes S14.** The caller's own role on each of their entities is their own membership row, which every role may read (§4.2.1, "own row"). No other member's role reaches the page.
- **S8 evidence (qa question).** No new hooks-level test is required. The hooks gate exempts two exact paths (a set, not a prefix), and `hooks.server.gate.test.ts` R1.3 already shows non-exempt paths redirected to set-up. The hooks never read `poly-entity`, and `layout.server.test.ts` shows the held layout reads nothing. If the ruling's paths are widened for another reason, adding `/` to that R1.3 path list is welcome but not a gate condition.
