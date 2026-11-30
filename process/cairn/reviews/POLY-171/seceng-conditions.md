# POLY-171 — seceng conditions: operator reset of a second step

Read against origin 6de0f7c0: `infra/ops/commands/cli.py`, `apps/worker/src/cli/user-reset-mfa.ts`, `packages/tenancy/src/operator-reset.ts`,
`app.reset_second_step` (0016), `app.sync_second_step` (0021), `apps/worker/src/jobs/mail.ts`, SECURITY C-03 and §4.1, INFRA §7.5.

## 1. What a reset does to the account, and who it helps

**Who can run it.** Only someone who can `sudo polycarpic-ops` on the box: the operator, who is root (R-1). The wrapper is not a boundary
against root; root can call the definer directly. The controls that matter are therefore the identity check (a person), and what the
database records and mails on every path (the definer does both, so a direct call is recorded the same way).

**What it leaves.** The reset deletes every TOTP, backup code and passkey and every session. The user then has no second step, and the
first one they enrol is not held (sync_second_step R3.3 exempts the first method after an operator reset). That first enrolment needs
a code mailed to the account address (C-03, T-82), plus the password or a 5-minute-fresh session. Password reset and magic link both go
by mail. **So from the reset until the person enrols, the account is exactly as strong as its mailbox.** Before the reset, a mailbox
thief could not get in (the second step stopped them; this is why POLY-169 counts a passkey as enough).

**What an attacker gains by talking the operator round.**
- Holds the password only: nothing beyond locking the real person out of their methods and sessions. They cannot pass the mailed code.
  The reset notice reaches the real person.
- Holds the mailbox (with or without the password): the whole account, viewer through owner, including the right to enrol their own
  passkey, which then outlives a password change. The reset notice goes to the mailbox they hold, so they can delete it unread.
- The reset is the one bridge from "has the mailbox" to "has the account". The identity check is the only thing on that bridge.

**The procedure as written** ("in person, or a call you place yourself to a number you already had") has the right core and is not
sufficient as written. Missing: where the number must come from; that the request channel is never the verification channel; that a
person who has lost the mailbox too cannot be helped by a reset and must not get one; that the operator types the address from their own
record; and that the gap between reset and enrolment is closed while the operator is still on the line. Replacement text in §4.

## 2. Conditions on the build

`[red]` = the test must be committed and shown failing on the current code (or on a planted fault) before the build that makes it pass.

**Wrapper (`infra/ops/commands/cli.py`)**
- W1 `[red]` `cli user reset-mfa <email>` and `cli --staging user reset-mfa <email>` run exactly `docker compose … -p polycarpic-<prod|staging>
  --profile operator run --rm -T --pull never --no-deps operator user reset-mfa <email>`, with `POLY_APP_IMAGE`/`POLY_POSTGRES_IMAGE` set from
  the running digests. A test pins the argv element by element.
- W2 `[red]` Exactly three words. `user reset-mfa` with no email, two emails, `--bootstrap`, or any extra word is refused with exit 2 and
  nothing run.
- W3 The email check, the running-service check, the digest check and the saved-render check are the same code paths `user invite` uses
  (shared, not copied); a test feeds each failing input to both verbs and gets the same refusal.
- W4 The other four verbs stay refused by name, each pinned by its own test case; the "unknown cli command" message lists both enabled
  verbs.
- W5 The wrapper passes the app's exit code through unchanged (0, 1, 2); a test drives each through a stub `run_inherit`. Note for the
  architect: the wrapper's own refusals also exit 2, the same code as "no such user". Acceptable only if every wrapper refusal starts
  `refused:` on stderr and the app's "no such user" text stays distinct; the INFRA table says which is which.
- W6 No prompt for confirmation, no `--yes`, no free-text reason: nothing the operator types besides the address reaches the box.

**App command and definer**
- A1 `[red]` Exactly one owner notice per reset, of a new outbox kind `second_step_reset`, written by `app.reset_second_step` itself in the
  reset's transaction. Today the deletes queue a `method_removed` mail through sync_second_step instead; the reset's transaction must
  end with one `second_step_reset` row and no `method_removed` row for that user. Test counts outbox rows by kind after a reset.
- A2 `[red]` A user with no method at all still gets the `second_step_reset` notice (today they get nothing). Test: reset an unenrolled
  user, one outbox row.
- A3 The notice's `to_address` is `user.email` read inside the definer, in the same statement as the lock; it is never an argument, and
  never the string the operator typed (a case-different address must still mail the stored one). Test with a mixed-case input.
- A4 `[red]` The reset commits when the mail cannot be sent: the worker's send failing (provider error, missing key, 10 attempts spent)
  leaves the factors deleted, sessions gone, audit row present and the outbox row unsent. Test with a failing mailer stub. The reset never
  calls the provider; only the worker does.
- A5 The per-method `second_step.method_removed` audit rows with `actor = 'operator'` stay exactly as today, and the
  `second_step.reset` audit row stays. The R3.3 hold rule reads the former; a test shows the first method after a reset is not held and
  a method after a later self-removal is.
- A6 The definer keeps every existing refusal (marker present, inexact call text, no match → P0002, case-duplicate → 21000) and the
  existing tests stay green unchanged.
- A7 The app CLI's success line says the notice is queued, never that it was sent: `second step reset; a notice is queued to the account's
  address; the user must enrol again`. It prints no address, user id, method name or count.
- A8 `[red]` No grant changes: a catalog test snapshots every privilege held by `poly_operator`, `poly_worker` and `poly_govern` (tables,
  columns, functions, role membership) and compares before and after the migration. Shown red by a planted extra grant. The new kind is a
  CHECK change plus a `CREATE OR REPLACE` of the definer as `poly_govern`, which already holds INSERT on the outbox (0021).
- A9 gate-check's definer pins (owner `poly_govern`, `SECURITY DEFINER`, EXECUTE by `poly_operator` only) still pass, and its body tripwire
  names the outbox for `app.reset_second_step`.

**The mail (worker render, kind `second_step_reset`)**
- M1 From the usual `MAIL_FROM`, to the stored address, subject `Your second step was reset`.
- M2 Says, in fixed text with `{at}` (UTC) as the only placeholder: the person who runs this polycarpic reset the second step on this
  account at `{at}`; every passkey, authenticator app and backup code on it was removed and every device was signed out; if you asked for
  this, sign in and set up a new second step; **if you did not ask for it, contact the person who runs polycarpic at once, by a phone
  number or in person, not by replying to this email.**
- M3 Must not carry: any link (there is nothing to cancel, and a sign-in link in a security mail trains phishing), any code or token, the
  operator's name or contact details, how identity was checked, an IP or device, a passkey name, or the address the operator typed. A
  render test asserts no `http`, no `{`, and the exact body.
- M4 An unknown kind still throws in the worker (existing default); a test shows `second_step_reset` renders.

**Record of a reset**
- R1 The record is the database's: one `second_step.reset` audit row (actor `operator`, subject the user, payload `{}`), one
  `method_removed` audit row per method removed, and the outbox row with its `sent_at`. Nothing new is logged on the box; the address is
  personal data and stays out of journald and `deploy.log`.
- R2 The in-app `notification` row stays.
- R3 The operator's own note of who, when and how verified is procedure (§4 step 7), not a system record. See P2.

## 3. For the Principal to decide

**P1. The gap between the reset and the person's enrolment rests on the mailbox.**
- Mechanism: after a reset, anyone who can read the account's mail can set a password, pass the mailed code and enrol their own passkey.
- Attacker's reach: someone who has the person's mailbox and convinces the operator they are that person gets the whole account and
  everything shared with it; the warning mail goes to the mailbox they hold.
- As built in this loop: the procedure in §4 (operator places the call, person confirms they read that mailbox, reset only while they are
  on the line and ready, operator stays until they enrol). Daily cost: none; a reset takes one phone call of about ten minutes.
- Stronger option: the reset prints a one-time enrolment code on the operator's terminal, which the operator reads to the person on the
  verified call; the first enrolment after a reset needs that code as well as the mailed one. A mailbox thief then gets nothing.
  Cost: a new hashed code and check in the enrolment path (the most guarded code), one new EXECUTE for the sign-in role, a field on
  the set-up page; estimate $60–120 and its own loop (unmeasured). It changes a grant, so it cannot be this issue.
- Recommendation: ship the procedure now, and file the code as an issue in POLY-M6 that must be done before prod opens to a second person.
  Today the only operator knows every user personally, which is what the procedure relies on.

**P2. The system does not record how the operator checked identity.**
- Mechanism: the audit row says an operator reset this user, not who checked what.
- Attacker's reach: none directly; it matters after the fact, when telling a mistaken reset from a tricked one.
- Stronger option: a required `--checked in-person|call` word, stored in the audit payload. Cost: a new two-argument definer and its
  exact-call check, about $10–20 (unmeasured). Recommendation: not now; one operator, and the operator's own note (§4 step 7) covers it.

**Known limit (not a decision): a person who has lost the mailbox as well cannot be helped.** No login role can change `user.email`;
only a database superuser can. A reset would leave them unable to enrol and leave the account to whoever holds the old mailbox. The
procedure says stop.

## 4. INFRA §7.5 text for the reset (replaces the refused-verbs row's reset part and the "lost their authenticator" row)

> **Resetting someone's second step** (`polycarpic-ops cli [--staging] user reset-mfa <email>`). A reset removes every passkey,
> authenticator app and backup code on the account and signs out every device. Until the person sets up a new second step, anyone who
> can read the account's email can take the account over. So:
> 1. A request can reach you any way, but never verify on the channel it came by: do not answer the email, text or call that asked.
> 2. Verify the person yourself, either in person, someone you know by sight, or by a voice call **you** place to a number you had saved
>    before this request (not one given in the request or sent since). You must know the voice. A text, an email, a chat or a call they
>    place to you is not enough. If you cannot do either, do not reset.
> 3. On that call, confirm that they asked for the reset, that they can read mail at the account's address now (read the address out
>    from your own record and ask), and that they are at a device ready to sign in. **If they cannot read that mailbox, stop:** a reset
>    will not let them back in, and would hand the account to whoever holds the mailbox. Changing an account's email needs a database
>    superuser and is not part of this procedure.
> 4. Still on the call, run `sudo polycarpic-ops cli user reset-mfa <email>`, typing the address from your own record, never one copied
>    from the request. Expect exit 0 and `second step reset; a notice is queued to the account's address; the user must enrol again`.
>    Exit 2 with `refused: no such user`: check your record; do not try variants of the address. Any other exit: nothing was reset.
> 5. Stay on the call while they sign in, enter the code mailed to them, and set up a passkey or an authenticator app. They also get an
>    email saying the second step was reset.
> 6. If someone reports a reset they did not ask for, treat it as a security incident: only someone with root on the box can run it.
> 7. Note for yourself the date, the person, and how you verified them.

The refused-verbs row then lists four verbs, and the "lost their authenticator" row points at this procedure.
