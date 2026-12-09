# POLY-110 design notes (ux-designer, POLY-110a)

Screens: `docs/DESIGN/styled-screens/export.html` (Settings › Export, `/settings/export?entity=…`) and `export-email.html` (the owners' email). Rules and words: DESIGN flow 5.18 (`docs/DESIGN/index.html#flow-export`) and `design-system-spec.md` → Settings › Export. Each page state is drawn at desktop and, from the same markup, at 760px and below (phone); `?dark` for dark. Inputs: the inventory (109380ca), seceng's conditions with addenda (f7a3aa99 and later) and the lead's decisions on POLY-110.md (9eb6a881). The receipt builds on the existing `settings.html#export` receipt and ARCH §3.2.9 (Journal ID plus a short hash, the full hash behind Copy).

## Drawn states

| State | Anchor | What it shows |
|---|---|---|
| Reached from | `export.html#reached-from` | Settings section row (Export, owners only); General Ledger More menu "Export this entity…" (owners only); `settings.html#export` links here |
| Ready (owner, MFA on) | `#export` | counts (accounts, journal entries, raw imports, drafts, records in all), the JSON Lines line, Export, last-export receipt, Check an export |
| No export yet | `#first` | receipt card says none yet |
| MFA step-up hand-off | `#step-up` | the existing Confirm it's you dialog; its other states stay at `settings.html#step-up-states` |
| Too many (S28) | `#too-many` | one text for rate limit and export in flight |
| Building the file | `#working-start` | step 1 "Holding the books at one moment…", no number yet |
| In progress | `#working` | books held at one moment (time + Journal ID), downloading with a determinate bar, saved and recorded; Cancel |
| Saved | `#done` | file, ledger fingerprint panel (Journal ID, v1, 8×8 hex, Copy, gloss), "emailed to every owner" note, three keep-it points, file checksum |
| Nothing posted or imported | `#done-empty` | fingerprint "None yet"; the file holds the accounts |
| Imports or drafts, nothing posted (D8) | `#done-unposted` | fingerprint "None yet"; names the raw imports and drafts the file holds and that no fingerprint covers them |
| Failed | `#failed` | nothing recorded or kept, operator reference, Export again |
| Too large to export (C3, `422 export_too_large`) | `#too-big` | over the size one export holds (64 MB drawn); nothing sent, recorded or emailed; ask the operator |
| Download dropped or cancelled (S16) | `#dropped` | not an export: none recorded, owners not emailed, part-file incomplete; Export again |
| Owners' email (A4) | `export-email.html#export`, `#empty` | who and when (UTC), why to keep it, Journal ID, v1, 64 characters, file checksum; with no posted entries, says so |
| Re-check running | `#check-working` | chosen file, recomputing line |
| `unchanged` | `#check-ok` | the file's code with Match (no ledger hash: the answer carries none), the file's time with no person, entries since not covered |
| `changed` | `#check-changed` | the file's code with Differs, no second hash; first breaking Journal ID; ledger changed or the file's fingerprint edited; compare with the email; keep the file |
| `not_reached` | `#check-not-reached` | failure styling: the ledger ends before the export; entries taken away |
| `no_head` | `#check-no-head` | nothing to compare |
| `not_this_entity` | `#check-other` | never names the entity |
| request failed (network, 5xx) | `#check-failed` | "The check didn’t run": nothing compared, file and books unchanged, Check again |
| Receipt with no fingerprint | `#last-empty` | "None yet", "No entries were posted when it was exported", every entry since not in it |
| Receipt by another owner | `#last-other` | "by another owner" (no display name on the page), "Every owner was emailed this fingerprint" |
| not readable (`invalid`, or the first line over the header cap) | `#check-unreadable` | "This file doesn’t start like an export" |
| Viewer, manager, non-member, locked owner (S1, S2) | `#not-found` | the shell's Page not found, identical for all |
| No MFA (own unshared Person) | `#no-mfa` | Export opens Set up multi-factor authentication first; set-up counts as the fresh check |
| Per-entity MFA lock, own Person | `#locked` | locked banner above own Person's export, Check an export below; all locked → no Export link, a typed address answers `#not-found`; the unlock prompt is on every main navigation page (`entities-locked.html#nothing`) |

## Wording

- **"Ledger fingerprint", glossed with "hash".** "Fingerprint" is the industry term for the short, human-compared form of a hash (SSH and TLS certificate fingerprints) and the PRD's own word; "hash" is the mechanism, so it goes in the gloss: "A code computed from every posted entry up to JE-000214, in order (a SHA-256 hash chain)". "Ledger" is required because the MFA texts use "fingerprint" for Touch ID (the locked banner on this page says "Face ID or your fingerprint"). The file's own SHA-256 is "File checksum (SHA-256)".
- **S22.** The check is described as "a quick look, run by this server"; the file and the owners' email, kept outside it, are "the record that doesn't depend on it". No outcome text claims proof. `unchanged` says "recomputed now … is the one in this file", not "proved".
- **Too many.** One text for both causes, "Another export is running, or one just finished", because S28 gives one `429 too_many`. If the API ever distinguishes them, split it: "An export of Mosko (Person) is already running. Wait for it to finish." versus "You can export twice a minute. Wait a minute, then export again."

## Settled, and drawn to

The lead's picks (`temp/poly-110-design-picks.md`) and the architect's answers on points 3, 8, 9, 12, 13 and the header-only re-check:
- One JSON Lines file; the card says a database or a short script reads it and a spreadsheet won't open it directly.
- Progress: `#working-start` has no number while the server builds the file; once the header line arrives, step 1 shows the time and Journal ID and the bar counts "records n of N" against the header's `rows`.
- Counts: Accounts (`ledger_account`), Journal entries (`journal_entry`), Raw imports (`raw_transaction`), then "N records in all"; Lots and Attachments rows appear when their tables exist. Read at page load.
- Re-check: the browser reads at most the first 4 KiB and sends only the first line; the drop area says so. No size outcome: a first line over the cap or not a header is `#check-unreadable`. Six outcomes plus the working state.
- Counts include a Drafts row; no Lots row.
- File name: `polycarpic-<entity uuid>-<UTC time>.jsonl`; checked at a true 390px viewport, it wraps in the file row and the receipt.
- A mismatch with no breaking entry carries no entry number; the text names the file's Journal ID (open point 1 below, confirmed by the architect).
- "Entries posted since" is the current journal number minus the receipt's.
- The weekly check emails every owner; the mismatch text says so.

## Open points (for the lead to route)

1. **First breaking entry** (architect, S21; settled: no number in the no-break case). `#check-changed` shows the first breaking Journal ID. If the verifier finds no break inside 1..n but the hash at n differs from the file's, the text reads: "Recomputed now, the ledger fingerprint at JE-000214 isn’t the one in this file. Either the ledger was rewritten up to there, or the fingerprint in this file was edited." The ruling should say which codes carry a Journal ID.
2. **Exporter's name in the email.** Settled by seceng C1: display name in the body only, "You" in the exporter's own copy, "An owner" when empty; drawn so.
3. **Not-found for a typed address.** Confirm web renders the shell's 404 at `/settings/export?entity=` for a non-owner, not a redirect to another entity.

Out of scope, not drawn: a user's export of their own personal data (PRD §5 first half), the purge's use of the receipt (POLY-114), the off-box verifier tool (POLY-189).
