# POLY-110 design notes (ux-designer, POLY-110a)

Screens: `docs/DESIGN/styled-screens/export.html` (Settings › Export, `/settings/export?entity=…`) and `export-email.html` (the owners' email). Rules and words: DESIGN flow 5.18 (`docs/DESIGN/index.html#flow-export`) and `design-system-spec.md` → Settings › Export. Each page state is drawn at desktop and, from the same markup, at 760px and below (phone); `?dark` for dark. Inputs: the inventory (109380ca), seceng's conditions with addenda (f7a3aa99 and later) and the lead's decisions on POLY-110.md (9eb6a881). The receipt builds on the existing `settings.html#export` receipt and ARCH §3.2.9 (Journal ID plus a short hash, the full hash behind Copy).

## Drawn states

| State | Anchor | What it shows |
|---|---|---|
| Reached from | `export.html#reached-from` | Settings section row (Export, owners only); General Ledger More menu "Export this entity…" (owners only); `settings.html#export` links here |
| Ready (owner, MFA on) | `#export` | counts (accounts, journal entries, lots, raw imports, drafts), Export, last-export receipt, Check an export |
| No export yet | `#first` | receipt card says none yet |
| MFA step-up hand-off | `#step-up` | the existing Confirm it's you dialog; its other states stay at `settings.html#step-up-states` |
| Too many (S28) | `#too-many` | one text for rate limit and export in flight |
| In progress | `#working` | books held at one moment (time + Journal ID), downloading with a determinate bar, saved and recorded; Cancel |
| Saved | `#done` | file, ledger fingerprint panel (Journal ID, v1, 8×8 hex, Copy, gloss), "emailed to every owner" note, three keep-it points, file checksum |
| Nothing posted or imported | `#done-empty` | fingerprint "None yet"; the file holds the accounts |
| Imports or drafts, nothing posted (D8) | `#done-unposted` | fingerprint "None yet"; names the raw imports and drafts the file holds and that no fingerprint covers them |
| Failed | `#failed` | nothing recorded or kept, operator reference, Export again |
| Download dropped or cancelled (S16) | `#dropped` | not an export: none recorded, owners not emailed, part-file incomplete; Export again |
| Owners' email (A4) | `export-email.html#export`, `#empty` | who and when (UTC), why to keep it, Journal ID, v1, 64 characters, file checksum; with no posted entries, says so |
| Re-check running | `#check-working` | chosen file, recomputing line |
| `unchanged` | `#check-ok` | both codes, Match, entries since not covered |
| `changed` | `#check-changed` | first breaking Journal ID; ledger changed or the file's fingerprint edited; compare with the email; keep the file |
| `not_reached` | `#check-not-reached` | failure styling: the ledger ends before the export; entries taken away |
| `no_head` | `#check-no-head` | nothing to compare |
| `not_this_entity` | `#check-other` | never names the entity |
| too large | `#check-too-large` | the cap in the text (200 MB drawn) |
| not readable (`invalid`) | `#check-unreadable` | not an export, damaged, or a newer format |
| Viewer, manager, non-member, locked owner (S1, S2) | `#not-found` | the shell's Page not found, identical for all |
| No MFA (own unshared Person) | `#no-mfa` | Export opens Set up multi-factor authentication first; set-up counts as the fresh check |
| Per-entity MFA lock, own Person | `#locked`, `#locked-all` | locked banner above own Person's export; all locked → the status block |

## Wording

- **"Ledger fingerprint", glossed with "hash".** "Fingerprint" is the industry term for the short, human-compared form of a hash (SSH and TLS certificate fingerprints) and the PRD's own word; "hash" is the mechanism, so it goes in the gloss: "A code computed from every posted entry up to JE-000214, in order (a SHA-256 hash chain)". "Ledger" is required because the MFA texts use "fingerprint" for Touch ID (the locked banner on this page says "Face ID or your fingerprint"). The file's own SHA-256 is "File checksum (SHA-256)".
- **S22.** The check is described as "a quick look, run by this server"; the file and the owners' email, kept outside it, are "the record that doesn't depend on it". No outcome text claims proof. `unchanged` says "recomputed now … is the one in this file", not "proved".
- **Too many.** One text for both causes, "Another export is running, or one just finished", because S28 gives one `429 too_many`. If the API ever distinguishes them, split it: "An export of Mosko (Person) is already running. Wait for it to finish." versus "You can export twice a minute. Wait a minute, then export again."

## Open points (for the lead to route)

1. **Progress needs the page to read the stream** (architect). The in-page bar, the "saved and recorded" step and the `#dropped` state assume the page fetches the file itself and hands it to the browser to save. If the export is a plain form POST to a download, the browser's own download bar is the only progress, the page cannot see a drop, and after the download it must ask the server whether an export was recorded (read the receipt) to show `#done` or `#dropped`. The record count needs the total when the download starts; without it, the step shows a running count only.
2. **Format and file name** (architect). Drawn as one JSON Lines file, `polycarpic-<entity id prefix>-<UTC time>.jsonl` (S10's rule). Only the name and the "open format" line change with the ruling.
3. **Size cap** (architect, S19). The too-large text names 200 MB as a placeholder; it takes the ruled cap.
4. **First breaking entry** (architect, S21). `#check-changed` shows the first breaking Journal ID. If the verifier finds no break inside 1..n but the hash at n differs from the file's (the file's head was edited, or the chain was rewritten consistently), there is no Journal ID to show: the text then reads "Recomputed now, the ledger fingerprint at JE-000214 isn’t the one in this file. Either the ledger was rewritten up to there, or the fingerprint in this file was edited." The ruling should say which codes carry a Journal ID.
5. **Exporter's name in the email** (seceng, A4). Drawn: the email names who exported. A4 lists time, head, SHA-256 and entity name; the exporter's display name is not from the books but is what a co-owner needs (O6). Confirm, or drop it.
6. **Command-line re-check** (architect). If the re-check becomes a command-line tool rather than a page upload: the Check an export card, its eight outcomes and the drop area come off the page; the page keeps a line naming the command; the outcome texts above move to the tool's output as they stand, with the same fixed codes; `#check-*` anchors are removed; `not_this_entity` there may name the entity, since the operator holds the box.
7. **Counts on the card** (architect). One read of row counts per exported table, shown for accounts, journal entries, lots, raw imports and drafts; attachments join when POLY-195 lands. The derived table list (D1) may hold more tables than the card names; the card shows the ones an owner recognizes.
8. **Snapshot marker on screen** (architect). Step 1 shows the time and Journal ID the snapshot reaches; both must be known when the download starts.
9. **"Entries posted since"** (architect) on the receipt and `#check-ok` needs the current head on page load.
10. **Not-found for a typed address.** The Export link and the General Ledger item are absent for non-owners; a non-owner's typed `/settings/export?entity=` answers Page not found (S1), drawn in the shell. Confirm web renders the shell's 404 there, not a redirect to another entity.

Out of scope, not drawn: a user's export of their own personal data (PRD §5 first half), the purge's use of the receipt (POLY-114), the off-box verifier tool (POLY-189).
