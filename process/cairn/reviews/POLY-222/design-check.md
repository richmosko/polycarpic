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
| ungroup-suspense | not shot: the seed has no entry with two categories; ungroup-transfer shows the same pre-fill and note | — |
| ungroup-transfer | ✓ | ✓ |
| ungroup-inactive | ✓ | ✓ |
| ungroup-zero | ✓ | ✓ |
| ungroup-posting | ✓ | F3 (subtitle) |
| ungroup-done | ✓ | F3 (toast) |
| ungroup-done-popover | F2 | F2 |
| original-popover | ✓ | ✓ |
| viewer-ungroup-popover | F2, F4 | F2, F4 |
| refused-corrected | ✓ | F3 (subtitle) |
| refused-generic | ✓ | F3 (subtitle) |
| refused-network | ✓ | F3 (subtitle) |
| tall-popover-1280 (clamp check) | ✓: the head stays and the body scrolls; F2 visible | — |

## Findings

- **F1. The disabled Ungroup has no visible reason on a phone.** At 390 the popover is clamped, and the reason note sits under the legs, below the scroll. Fix (the drawing and spec now say so): the note goes in the popover footer, above the buttons, so it stays in view.
- **F2. The amount of a short leg is not right-aligned.** In a new entry's popover, "DR Assets › Suspense $13.00" puts the amount right after the name, while every other leg's amount sits at the right edge. Seen at both widths, for manager and viewer alike, and in the clamp shot. Fix: the leg's account cell takes the remaining width, as it does in the other legs.
- **F3. An ID or an amount breaks across lines at 390.** The toast shows "JE–" and "000017" on separate lines. The dialog subtitle shows "· −" and "$3.00" on separate lines (ungroup-posting and the refusals). Fix: no wrap inside a Journal ID or a signed amount (`white-space: nowrap` on those spans). The spec now states this rule.
- **F4 (minor; confirm it is intended).** In the viewer's trail the struck original's category tag reads "7100", while the manager's reads "7100 · Not deductible". The spec does not hide tax treatment from a viewer.

The known difference stands: the original's import line names the row's payee, which matches what the drawing shows.
