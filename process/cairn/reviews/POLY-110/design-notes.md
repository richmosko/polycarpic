# POLY-110 design notes (ux-designer, POLY-110a)

Screen: `docs/DESIGN/styled-screens/export.html` (Settings › Export, `/settings/export?entity=…`). Rules and words: DESIGN flow 5.18 (`docs/DESIGN/index.html#flow-export`) and `design-system-spec.md` → Settings › Export. Every state is drawn at desktop and, from the same markup, at 760px and below (phone); `?dark` for dark.

## Drawn states

| State | Anchor | What it shows |
|---|---|---|
| Reached from | `export.html#reached-from` | Settings section row (Export, owners only); General Ledger More menu "Export this entity…" (owners only); `settings.html#export` card links here |
| Ready (owner, MFA on) | `#export` | five counts, format line, Export, last-export receipt, Check an export |
| No export yet | `#first` | receipt card says none yet |
| MFA step-up hand-off | `#step-up` | the existing Confirm it's you dialog ("Exporting Mosko (Person) needs a fresh check"); its other states stay at `settings.html#step-up-states` |
| In progress | `#working` | books held at one moment (time + Journal ID), writing the file (determinate bar, records n of N), saved by the browser; Cancel |
| Done | `#done` | file name/size, ledger fingerprint panel (Journal ID, v1, 8×8 hex, Copy, gloss), emailed-copy note, three "keep it" points, file checksum (SHA-256) in a disclosure |
| No posted entries | `#done-empty` | fingerprint "None yet", why, what the file holds |
| Failed | `#failed` | nothing saved or kept, operator reference, Try again |
| Re-check running | `#check-working` | chosen file, checking line |
| Unchanged | `#check-ok` | "Unchanged through JE-000214", both codes, Match, entries since not covered |
| Doesn't match | `#check-bad` | ledger differs, first differing Journal ID, both codes, Differs, keep the file, tell the owners |
| File changed | `#check-file-changed` | the file's entries don't add up to its own fingerprint; ledger not compared |
| Not readable | `#check-unreadable` | not an export / damaged / unzipped folder; unknown fingerprint version text |
| Another entity | `#check-other` | never names the entity |
| Non-owner | `#viewer` | manager or viewer who types the address: owners named, nothing to press; no Export link in the section row; no More-menu item |
| No MFA (own unshared Person) | `#no-mfa` | Export opens Set up multi-factor authentication first (`second-step-dialog.html#password`); set-up counts as the fresh check |
| Per-entity MFA lock | `#locked`, `#locked-all` | locked banner above own Person's export; all locked → the status block; a locked entity's export address answers as never held |

## Wording: "ledger fingerprint", glossed with "hash"

The page always says **ledger fingerprint**, never "hash" alone and never a bare "fingerprint". "Fingerprint" is the industry term for the short, human-compared form of a hash (SSH and TLS certificate fingerprints) and is the PRD's own word; "hash" is the mechanism, so it goes in the gloss: "A code computed from every posted entry up to JE-000214, in order (a SHA-256 hash chain)". The qualifier "ledger" is required because the MFA texts already use "fingerprint" for Touch ID (the locked banner on this very page says "Face ID or your fingerprint"). The file's own SHA-256 is a different code, so it is named "File checksum (SHA-256)" and kept out of the way.

## Open points (for the lead to route to architect / seceng)

1. **Format** (architect). Drawn as a .zip: one CSV per kind of record plus a manifest holding the chain head. If the ruling picks another form, only the one format line changes. CSV formula injection (SECURITY T-55, C-41) applies to the CSVs.
2. **Streamed, nothing kept** (architect, seceng T-53/C-51). Drawn as streamed to the browser with nothing kept server-side: no re-download, "Leaving the page or Cancel stops it". A background job with a stored file would need a "ready to download" state and an expiry, not drawn.
3. **Determinate progress** (architect). The bar needs the record total when writing starts. If the stream can't know it, step 2 shows the running count without a total; no spinner either way.
4. **Emailing the fingerprint** (architect, seceng; SECURITY R-1). Drawn: on completion the exporting owner is emailed Journal ID, version and the 64 characters, no amounts, as the off-box copy of the chain head. Needs a ruling (exporter only or every owner; mail content). If declined, drop the note and "or keep the email" from point 2.
5. **What the check reads and where it runs** (architect). The "file changed" vs "ledger changed" split and "first entry that differs" need the file to carry every entry's hash so the check can recompute the chain. If only the head is compared, those collapse into one "Doesn't match" without a Journal ID. Upload to the server or read in the browser is the architect's call; the page text says the file "is read to check it and not kept" either way.
6. **Who may check, and step-up** (seceng, §4.2). Drawn owner-only, without step-up. The check reveals the ledger's chain hash at a chosen Journal ID; confirm that is owner-only and needs no fresh check. Upload size and rate limits (T-09).
7. **Another entity's export** (seceng). Drawn never naming the entity. The server must answer the same whether the file's entity id exists, is locked, or is held by someone else.
8. **Counts on the card** (architect). Five counts (accounts, journal entries, lots, raw imports, attachments) from one read. Attachments shows 0 until POLY-195 exists; rule whether the row shows before then. This ties to the brief's open item 1 (tables that arrive later).
9. **Snapshot marker on screen** (architect). Step 1 shows the time and Journal ID the snapshot reaches; both must be known when the export starts.
10. **No-MFA owner of an unshared Person** (seceng). Drawn as DESIGN 5.11 / SECURITY §4.1 have it: Set up multi-factor authentication first, then export. Not the account-deletion fallback (password plus emailed code).
11. **Failure** (architect, seceng). Drawn: a failed or cancelled export writes no receipt and no `export.completed` event, and the operator reference correlates with the server log. Confirm.
12. **"Entries posted since"** (architect) on the receipt and the check-ok result needs the current head on page load.
13. **Weekly check wording.** The mismatch text says the weekly ledger check emails the other owners. If that check isn't built when this ships, the clause comes out.

Out of scope, not drawn: a user's export of their own personal data (PRD §5 first half), the purge's use of the receipt (POLY-114).
