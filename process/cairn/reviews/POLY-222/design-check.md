# POLY-222: design check of the built Ungroup screens (ux-designer)

Built shots: frontend-lead-222 `temp/poly-222-built/`, build 3f8e7a90 on 7528d1a5 (ccb35d42), 47 PNGs, all read. Reference: `docs/DESIGN/styled-screens/ungroup-entry.html` and spec § Ungrouping an entry. ✓ means the shot matches; Fn is a finding below.

| State | 1440 | 390 |
|---|---|---|
| posted | ✓ | ✓ |
| popover | ✓ | ✓ |
| popover-unmatched | ✓ | F1 |
| popover-single | ✓ | ✓ |
| popover-transfer | ✓ | ✓ |
| viewer | ✓ | ✓ |
| viewer-popover | ✓ (no footer) | ✓ |
| ungroup | ✓ | ✓ |
| ungroup-about | ✓ | ✓ (in place) |
| ungroup-why | ✓ | ✓ (in place) |
| ungroup-two | ✓ | ✓ |
| ungroup-one | ✓ | ✓ |
| ungroup-suspense | **not checked**: the seed has no entry with two categories, and qa is adding one; re-shoot when it lands | **not checked** |
| ungroup-transfer | ✓ | ✓ |
| ungroup-inactive | ✓ | ✓ |
| ungroup-zero | ✓ | ✓ |
| ungroup-posting | ✓ | F3 (subtitle) |
| ungroup-done | ✓ | F3 (toast) |
| ungroup-done-popover | F2 | F2 |
| original-popover | V1 | V1 |
| viewer-ungroup-popover | F2, F4 | F2, F4 |
| refused-corrected | ✓ | F3 (subtitle) |
| refused-generic | ✓ | F3 (subtitle) |
| refused-network | ✓ | F3 (subtitle) |
| tall-popover-1280 (clamp check) | ✓ against the height rule (§ Journal entry popover): the popover opens above JE-000011's row, fills the room above it (top 12px, bottom edge just above the row), keeps its head and footer, and scrolls the body. F2 is visible here too | — |

## Findings

- **F1. The disabled Ungroup has no visible reason on a phone.** At 390 the popover is clamped, and the reason note sits under the legs, below the scroll. Fix (the drawing and spec now say so): the note goes in the popover footer, above the buttons, so it stays in view.
- **F2. The amount of a short leg is not right-aligned.** In a new entry's popover, "DR Assets › Suspense $13.00" puts the amount right after the name, while every other leg's amount sits at the right edge. Seen at both widths, for manager and viewer alike, and in the clamp shot. Fix: the leg's account cell takes the remaining width, as it does in the other legs.
- **F3. An ID or an amount breaks across lines at 390.** The toast shows "JE–" and "000017" on separate lines. The dialog subtitle shows "· −" and "$3.00" on separate lines (ungroup-posting and the refusals). Fix: no wrap inside a Journal ID or a signed amount (`white-space: nowrap` on those spans). The spec now states this rule.
- **F4 (minor; confirm it is intended).** In the viewer's trail the struck original's category tag reads "7100", while the manager's reads "7100 · Not deductible". The spec does not hide tax treatment from a viewer. Not intended (frontend-lead-222): trail lines carry no tax tag, and the viewer has no account list to read it from. The fix is a tax tag in the trail read, which the lead decides as a follow-up.

## Verdicts by name

- **V1. The original's import line: must fix; ruled form (b), the fallback (ruling.md @ aa5db1c1); the drawing and spec follow it.** Built: "Imported from Primary Checking · Bank Y via Fake · Mar 10 · Viewer One · 2 bank transactions · −$27.00". "Viewer One" is the payee of one of the two rows, so the line says both bank transactions are Viewer One, and the second is not. The drawing names the original entry's description:
  - The text the drawing needs: `Imported from <account> · <institution> via <provider> · <bank date> · <the original entry's description> · <n> bank transactions · <signed total>`, e.g. "Imported from Primary Checking · Bank Y via Plaid · Sep 12 · Blue Bottle Coffee · 3 bank transactions · −$16.50", where "Blue Bottle Coffee" is JE-000219's description. It is the same line the live grouped entry's popover shows ("… · Hardware · 3 bank transactions · −$21.00"). An entry with one bank transaction keeps its bank payee, as built.
  - Acceptable fallback if the trail can't carry the description this loop: drop the name for an entry with two or more bank transactions, giving "Imported from Primary Checking · Bank Y via Fake · Mar 10 · 2 bank transactions · −$27.00". That needs no data change. Naming one row's payee is not acceptable.
- **V2. `#ungroup-suspense`: not checked.** It is not "matches". It is checked when qa's two-category seed is shot.

## Re-shot of 2cae0099: final line

The re-shots of 2cae0099 cover 11 states, each at 1440 and 390, plus tall-popover-1280; all 23 PNGs were read. The other states were shot at ccb35d42 and the change does not touch them.

- **F1 fixed.** In popover-unmatched the reason sits in the footer above the disabled Ungroup, and it is in view at 390.
- **F2 fixed.** Every leg's amount is right-aligned: ungroup-done-popover, viewer-ungroup-popover and tall-popover-1280.
- **F3 fixed.** The toast and the refused-generic subtitle now break only at the spaces around an ID or an amount. Popover text still wraps (popover, popover-transfer, viewer-popover).
- **V1 matches form (b).** original-popover reads "… · Mar 10 · 2 bank transactions · −$27.00".
- **V2 `#ungroup-suspense`: matches** at both widths. Both entries start in 1900 Suspense, and the note "JE-000009 used two categories, so this entry starts in Suspense…" is shown.
- **F4 open, for the lead to place as a follow-up.** The viewer's trail tag still reads "7100" with no tax treatment; the fix is in the trail read, not the page.

**Verdict: the built screens match the design.** The one open item is F4.

**Suspense start @ 954e7bb0 against the drawing @ 9025f775: matches** at 1440 and 390, read shot by shot: single category, two categories, matched transfer (each new entry in 1900 Suspense with the note "This entry starts in Suspense. Choose its category now, or post and correct it later."), and entry 1 chosen (7050 Restaurants with the changed dot and no note; entry 2 Suspense with its note). The inactive-category state is gone, as drawn. No overflow at either width.
