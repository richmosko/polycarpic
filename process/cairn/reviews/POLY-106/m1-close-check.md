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

Each step needs a real person: staging's password, real sign-ins, one-time links and a phone. Every command is run in your own terminal, so no link, passphrase or key enters the agent's session. Expect about 40 minutes.

Two accounts are needed. Account A is the one that exists. Account B needs a second address you can read. With Gmail you do not need a second mailbox: `you+test1@gmail.com`, `you+test2@gmail.com` and so on all deliver to `you@gmail.com`, and the app treats each as its own account. Step 4 uses a third, C.

Every command that starts with `ssh -i` asks for the operator key's passphrase.

### 1. Sign in and look (account A)

Open `https://staging.polycarpic.com` from home (either location), pass the password prompt, and sign in by email. Sign out, then sign in with Google or GitHub.

Check:
- The held sign-in page offers "Use a passkey" and a code field labelled "Code from an authenticator app".
- The account menu's Settings opens the second-step page, and each menu item highlights under the pointer.
- In the dark theme the sidebar is dark grey and popovers have a visible edge.

### 2. Invite B, enrol, create an entity

Print B's one-time sign-up link (nothing is emailed; the link works only for that address):

```
ssh -i ~/.ssh/polycarpic_ed25519 -t polyops@staging.polycarpic.com 'sudo polycarpic-ops cli --staging user invite B@example.com'
```

Replace `B@example.com` with B's address. Expect the link on one line, then `invitation recorded (operator), expires <time>`. Open the link in a private browser window, sign up as B, and set up a second step when asked. Then clear the terminal screen and its scrollback.

In the normal window, as A, create an entity. Check: A is asked for a second step before the entity is created.

### 3. Viewer membership

As A, invite B to that entity as a viewer. As B (private window), accept.

Check: B sees exactly that entity and nothing else of A's.

### 4. A raise needs a second step and the member's consent (ARCH §3.1c)

The rule changed after this issue was written. POLY-91 replaced the held raise with a refusal, and POLY-169 made a second step a condition of joining, so a member without one cannot exist through the app. The refusal itself is proven in the database tests (`tests/db/role-raise-refusal.test.ts`). What a person can check:

Print C's sign-up link:

```
ssh -i ~/.ssh/polycarpic_ed25519 -t polyops@staging.polycarpic.com 'sudo polycarpic-ops cli --staging user invite C@example.com'
```

Sign up as C in another private window. As A, invite C to the entity as a viewer.

Check: C cannot accept without setting up a second step. Then, as A, raise C to manager. Check: C's role does not change until C accepts the offer.

### 5. Two owners (ARCH §3.1b)

As A, make B an owner of the entity (B accepts if asked). Then try each of these as one owner alone:
- invite someone directly,
- raise a member's role,
- remove the other owner.

Check: each is refused, or becomes a request the other owner must approve. Then, as A (the founder), try to lower your own role. Check: refused.

### 6. `edge-4`: the office address and the busybox fix

One signed edge tag does two things. It moves the running Caddy onto the rebuilt image (busybox 1.37.0-r31, CVE-2026-140044, is fixed there; seceng found nothing reaches the flaw, `process/cairn/reviews/POLY-183/security-review.md` §3; due by 2026-12-09). And it makes Caddy read the staging allowlist again, which is the only way a new address takes effect.

First add the office address to the allowlist. Log in to the box and print the address you are connecting from:

```
ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com
echo ${SSH_CONNECTION%% *}
```

Still on the box, read the current list and the ACME email:

```
sudo grep -E '^POLY_(STAGING_ALLOW|TLS)=' /etc/polycarpic/edge.env
```

Rewrite the file with every address already in the list plus the office's. Replace `CURRENT_LIST` with the value of `POLY_STAGING_ALLOW` as printed, `OFFICE_ADDRESS` with the address from the first step, and `POLY_TLS_VALUE` with the email as printed (no angle brackets anywhere: the shell reads them as redirection):

```
sudo polycarpic-ops provision --stage host --target hetzner --domain polycarpic.com --bind-addr 167.235.205.75 --staging-allow CURRENT_LIST,OFFICE_ADDRESS/32 --acme-email POLY_TLS_VALUE
```

Run the `grep` again. Check: the list holds the old addresses and the new one. Nothing changes for visitors yet.

An office address is shared by everyone behind that connection; they still meet staging's password and then the app's own sign-in. If the office's address is not fixed, access stops when it moves.

Cut and push the tag, in the repo on your laptop (the second command asks for the release key's passphrase):

```
cd ~/Projects/polycarpic
git fetch origin
git -c gpg.format=ssh -c user.signingkey=~/.ssh/polycarpic_release_ed25519 tag -s edge-4 -m edge-4 origin/main
git -c gpg.ssh.allowedSignersFile=~/.config/polycarpic/allowed_signers tag -v edge-4
git push origin edge-4
```

Expect the fourth command to print `Good "git" signature`. `origin/main` must be 55f3b054 or later with a green build; it was both on 2026-12-02 09:01Z.

Wait for the release. Pushing the tag starts the `release` workflow, which verifies the image and publishes a GitHub release named `edge-4`; it takes about a minute. Until it exists, `edge-deploy` answers `gh: exit 1 (http-404)`. Check from the laptop:

```
gh release view edge-4
```

When that prints the release, go on. If it says `release not found` after a few minutes, look at the run with `gh run list --workflow release.yml --limit 1`; a failed run is rerun with `gh run rerun <id> --failed` (on 2026-12-02 the first run failed during a GitHub Actions outage and the rerun passed).

Deploy it on the box (runs in the foreground; staging's front door restarts briefly):

```
ssh -i ~/.ssh/polycarpic_ed25519 -t polyops@staging.polycarpic.com 'sudo polycarpic-ops edge-deploy edge-4'
```

Then confirm:

```
ssh -i ~/.ssh/polycarpic_ed25519 -t polyops@staging.polycarpic.com 'sudo polycarpic-ops status'
```

Check: every staging line reads `OK`, and from the office `https://staging.polycarpic.com` asks for the password (a bare 403 means the address is not on the list).

### 7. iPhone

On a real iPhone on your home Wi-Fi (staging refuses other networks with a bare 403), open `https://staging.polycarpic.com` and sign in.

Check:
- nothing sits under the notch or the home bar,
- the menu sheet closes with a swipe,
- the account menu opens upward,
- the entity switcher works.

### When done

Tell the lead what each step showed. A step that fails becomes a finding on this issue; the milestone closes when steps 1 to 5 and 7 pass.

The invite and edge-deploy commands are as INFRA §7 and §4.4 give them, and the provision command is as it was run on 2026-11-30; the lead has run none of them.
