# POLY-106: POLY-M1 close check

Lead's record, 2026-12-02. Part 1 is what could be read without the Principal: CI results and read-only reads on the staging box (the Principal's key loaded, go-ahead given 2026-12-02; every database read ran with `default_transaction_read_only=on`). Part 2 is what only the Principal can do, as a runbook. Nothing on the box was changed.

## Part 1: read tonight

| Criterion | Result | Evidence |
|---|---|---|
| RLS battery green in CI, inversion self-test and pool-reuse included | Met | CI run 46838744448 (PR #187 at 2bc231dc), job `db`, step "DB battery": `tests/db/battery.test.ts` 8 tests passed, which hold `inversion self-test (criterion 1)` and `pool reuse on a dirty backend (criterion 6, C-12)`; pgTAP catalog invariants 14 of 14; 17 test files passed. |
| Migrations apply in CI | Met | Same `db` job: every suite starts from a database built by the migration runner. |
| Migrations apply on staging through the real runner as poly_migrator | Met | `infra/compose/staging.yml` line 155: the migrate service logs in as `poly_migrator`. Box, 2026-12-02 09:10Z: `drizzle.__drizzle_migrations` holds 33 rows; the tree holds 33 migration files (last `0032_notice_offer_kind.sql`). Deploy log: `migrated` at 2026-12-02T04:36:15Z for image 36006577d4f5, the deploy that carried 0032. `poly_migrator` is a login role, not superuser, no BYPASSRLS. |
| The app shell renders DESIGN tokens (the readable half) | Met as far as it can be read | The deployed web image (`549f4742bb8e`) serves a built stylesheet that holds `--popover-border` (light `#DCD8D4`, dark `rgba(255, 255, 255, 0.16)`) and `--sidebar: #1F2528`, the values of `docs/DESIGN/tokens.css`; `apps/web/src/tokens.test.ts` pins the two files equal in CI. What a person sees is Part 2, step 1. |
| Release condition: POLY-90 and POLY-91 landed | Met | POLY-90 done, PR #163; POLY-91 done, PR #174. |

Other facts read on the box at the same time:

- Staging runs `main` at 55f3b05 (image `549f4742bb8e`), deployed 2026-12-02 09:05Z, healthy 09:07Z; auth, web, worker and postgres healthy. This is the first image that carries POLY-181 (PR #187) and POLY-183 (PR #189).
- All 13 tables in schema `app` have row-level security on and forced. No `poly_*` role is a superuser; only `poly_backup` holds BYPASSRLS.
- The `build` run on `main` for 55f3b054 (46846080075) is green: the Caddy image passes its scan. The running edge Caddy is still the older image; see step 6.

## Part 2: for the Principal

Each step needs a real person: staging's password, real sign-ins, one-time links and a phone. Commands that print a one-time link are run in the Principal's own terminal, so the link never enters the agent's session. Expect about 40 minutes.

Two accounts are needed. Account A is the one that exists. Account B needs a second email address the Principal can read (the Principal's Google and GitHub accounts share one address, so they count as one).

**Reaching the box** (steps 2 and 6), from your own terminal:

`ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com`

It asks for the key's passphrase. The login is `polyops`, never root. `staging.polycarpic.com` points straight at the box (167.235.205.75, read 2026-12-02); if the name ever stops resolving, use the address. Once in, `sudo polycarpic-ops status` shows what is running.

1. **Sign in and look (A).** Open `https://staging.polycarpic.com` from an allowed address, pass the password prompt, sign in by email, then sign out and sign in with Google or GitHub. Check: the held sign-in page offers "Use a passkey" and the code field as drawn; the account menu's Settings opens the second-step page; in the dark theme the sidebar is dark grey and popovers have a visible edge. This also covers POLY-181.
2. **Invite B, enrol, create an entity.** On the box: `sudo polycarpic-ops cli user invite <B's address>` (INFRA §7's operator table; confirm there whether staging needs `--staging`). Open the link in a private window, sign up as B, and set up a second step when asked. As A, create an entity after the second-step gate.
3. **Viewer membership.** As A, invite B to that entity as a viewer. As B, accept. Check: B sees exactly that entity and nothing else of A's.
4. **Held raise (ARCH §3.1c).** This needs a member with no second step, so run it with a third address or before B enrols in step 2. As A (owner), raise the unenrolled viewer to manager. Check: the raise is held, not applied; after that member sets up a second step, it is promoted.
5. **Two owners (ARCH §3.1b).** Make B an owner of the entity. Then, as either owner alone, try: a direct invite, a role raise, and removing the other owner. Check: each is refused or becomes a request the other owner must approve. As A (the founder), try to drop to a lower role. Check: refused.
6. **`edge-4`.** The running Caddy keeps busybox 1.37.0-r31 (CVE-2026-140044) until a signed edge tag is deployed. seceng found nothing reaches the flaw (`process/cairn/reviews/POLY-183/security-review.md` §3). Due by 2026-12-09. In your own terminal, on `main` at 55f3b054 or later with a green build:
   `git fetch origin`
   `git -c gpg.format=ssh -c user.signingkey=~/.ssh/polycarpic_release_ed25519 tag -s edge-4 -m edge-4 origin/main`
   `git -c gpg.ssh.allowedSignersFile=~/.config/polycarpic/allowed_signers tag -v edge-4`
   `git push origin edge-4`
   then on the box, the edge deploy for `edge-4` as INFRA's runbook gives it. Expect a brief restart of staging's front door.
7. **iPhone.** On a real iPhone, on an allowed network, open staging and sign in. Check at phone width: nothing sits under the notch or the home bar; the menu sheet closes with a swipe; the account menu opens upward; the entity switcher works.

Tell the lead what each step showed. A step that fails becomes a finding on this issue; the milestone closes when steps 1 to 5 and 7 pass.
