# Design System Spec

> The written companion to `tokens.css` + `screen.css`. The CSS files are the machine-readable source of truth; this doc explains the *why* and the usage rules. Owned by the `ux-designer` agent. Generate/refine with `/generate-designdoc`.

## What governs this system

This project's UI direction is **SvelteKit + shadcn-svelte** (Tailwind, headless primitives, LayerChart for charts) — PRD §8, kickoff §2.9. `tokens.css` is the downstream, machine-readable deliverable `frontend-lead` consumes into `apps/web`'s `app.css`. `screen.css` is component-level overrides on top of shadcn-svelte's shipped component CSS.

**The palette is hand-authored from measured references, not a vendored shadcn preset** (unlike cairn's own tokens — see **Provenance & shared tooling**) and not OKLCH (plain sRGB hex; this system doesn't need cairn's multi-preset theme-variant precision).

---

## Inspiration: Monarch & Origin

Monarch Money and Origin (`useorigin.com`) are inspiration, not templates. What this system took from each:

**From Monarch** (app screens, not its marketing site)
- Warm off-white canvas, pure-white cards, near-black ink; light is the primary mode.
- Net worth as a single-line area chart with a soft gradient fill.
- Account list grouped by type, with group deltas, sparklines and relative freshness.
- Segmented stacked bar plus legend for allocation.

**From Origin**
- Near-black dark mode with subtle white-overlay surfaces.
- Uppercase, letterspaced mono (`--font-mono`) for section and eyebrow labels.
- A calm blue for the secondary/informational role, and measured semantic hues for positive, negative and warning (darkened only as far as WCAG AA needs; see Accessibility).

**Shared**
- Card radius 12px, button/input radius 8px.
- One grotesque sans for the whole app, no display serif (both products reserve the serif for marketing headlines).

**Not taken:** the pill CTA (marketing-only), the display serif, and Origin's dark-first default. Screens with no direct analogue (Transactions review, General Ledger vs. Custodial Accounts, entity/membership) are original compositions.

---

## Foundations

### Color

**Brand hue: neon green.** `#2CFF05`, chosen because "the project name relates to fruiting plants... likely a dominant color in the logo." Measured: hue 110.6°, full saturation, L 0.51, **relative luminance 0.72 — only 1.36:1 against white**. It is kept as the literal `--brand` value everywhere it measures well (dark surfaces, dark-mode `--primary`), with a darkened same-hue value (`#148100`, L 0.253) serving light-mode `--primary` — one number doing both the fill-with-white-text job and the plain-text-on-card job.

**Secondary brand hue: sky blue.** `#05A9FF`, "a desaturated blue would complement well." Measured: hue 200.6°, full saturation, L 0.51 — **2.44:1 against the light background**, the same "fails as a light-surface fill/text" shape as the green brand. Same resolution pattern: **`#05A9FF` is the literal `--brand-2` value** (dark-surface/decorative use — the sidebar's focus ring, see **Secondary accent** below); **a darkened same-hue value (`#096FA5`) does the light-mode job** (`--secondary-foreground`, 4.72:1 on `--secondary`, 5.48:1 on `--card`) instead of a separately invented color.

**Neutrals carry a faint tint of the blue hue** (`--foreground`, the dark-mode scale, the sidebar), at low saturation (3–9%), so the whole system carries one consistent cast. "Lighter" means *less saturated*: the lightness levels sit near-white/near-black already, so what reads is how strongly the tint shows as a hue at all. The light page canvas and its borders are the exception: a near-neutral warm off-white (below).

**`--warning` is a true orange, paired with dark ink.** An orange darkened far enough for white text to clear 4.5:1 reads as brown — the trap destructive/positive avoid only because red and green stay legible when darkened; orange does not. **So: a vivid orange (`#EA6A0A`, hue 25.7°, matching Monarch's own measured orange hue of 22° — see Inspiration) paired with a dark orange-black ink (`#2A1200`) instead of white.** One literal value does both jobs this system normally splits across two: 5.54:1 for fill-with-text, and (unlike `--brand`/`--brand-2`) 3.20:1 against `--card`, so it also clears the non-text floor used directly as a border/icon color. Dark mode gets the same treatment, lightened for a dark surface (`#FF9452`, hue ≈23°) with the same dark ink (`#2A1200`) — not a white/dark flip like `--destructive`, because orange never pairs with white text AA-safely at a saturation that still reads as orange, in either mode. A warm hue pulled toward yellow to stay bright reads as mustard, so the hue is held and only lightness moves. **Used for:** the caution status tier — an aged Cash-in-Transit exceptions-window item, a stale provider link, or a safe-harbor due date more than 14 days out (see Financial semantics § Status tiers).

**Chart ramp: a gradient of `--brand-2`.** Sampled at `--brand-2`'s hue (200.6°, S=0.90), light mode L 0.46→0.30 (step −0.04), dark mode L 0.88→0.42 (step −0.12). **Ordered light→dark, `--chart-1` brightest → `--chart-5` darkest, in both modes**, so no `chart-N` meaning flips between modes. A ramp that runs too dark at its tail reads as "almost black"; this one keeps every step clearly a blue. Checked against **both** backgrounds, not just `--card`: light mode's floor is `--chart-1` at 3.07:1 against `--background` (and in a `--muted` well) / 3.26:1 against `--card` — the tightest pair in the ramp, still clearing 3:1. It is 2.92:1 on `--accent`, so no chart sits inside a hover fill. Dark mode is never the tight constraint (floor 5.04:1→5.23:1 at `--chart-5`). Adjacent steps sit ~1.18–1.21:1 apart in light mode (~1.27–1.44:1 in dark): modest but perceptible. `--positive`/`--warning`/`--destructive` are separate hues; this is the sequential/magnitude chart ramp only.

Light: `--chart-1` `#0C96DF` · `--chart-2` `#0B89CB` · `--chart-3` `#0A7CB8` · `--chart-4` `#096FA5` · `--chart-5` `#086291`.
Dark: `--chart-1` `#C5E9FC` · `--chart-2` `#8BD3F9` · `--chart-3` `#51BDF6` · `--chart-4` `#16A7F3` · `--chart-5` `#0B89CB`.

**Two-series charts use two hues.** Because the sequential ramp is blue, the two-series comparison job (nominal vs. inflation-adjusted, actual vs. target) puts series 1 on `--chart-3` (blue) and series 2 on the green identity — literal `--brand` on dark surfaces, `--primary` (`#148100`) on light surfaces — the same "literal-on-dark/derived-on-light" split every brand hue follows. See **Secondary accent** below.

**Warm off-white canvas.** "Can we set --background to some subtle shade of grey with a hint of brown?" A canvas tint at L ~0.996 (`#FEFEFE`) is white in all but name: no tint survives at that lightness. Because the sidebar-07 shell paints the inset/main area with `--background` itself, a near-white canvas becomes the whole page and cards stop floating. **`#F9F8F8`** (L 0.97) is near-neutral with a touch of warmth, light enough that the page doesn't read as grey while white cards still float on it. The neutrals around it carry the warm hue (30–33°), not `--brand-2`'s blue:

- `--card`/`--popover` are pure `#FFFFFF` — they float on the canvas (1.06:1 step plus the hairline): Monarch's "white cards on an off-white canvas" convention.
- **`--muted` = `--background` (`#F9F8F8`).** Its job is **in-card** wells, tab/progress tracks, skeletons and placeholder blocks, where it reads at **1.06:1 against white**. On the page itself it is invisible by design.
- **Every hover/active fill is `--accent`** `#EBF4F9` (shadcn's own hover token), with `--accent-foreground` for text and icons — never `--muted`, which would vanish on the page. That covers the sidebar toggle, icon buttons (hover and active), the entity selector, popover/menu items and table rows. `--accent` reads on both surfaces: 1.05:1 against the page, 1.12:1 against a card. **Exception:** in dark mode a destructive menu item ("Log out") hovers on a 20% destructive tint, shadcn's `bg-destructive/20`: red on dark `--accent` is only 3.25:1; on the tint it is 4.64:1. **Dark table-row hover, same pattern:** a faint sky tint, 40% `--accent` over `--card` (`#12232C`, 1.20:1 vs `--card`), not dark `--accent`, where red amounts are 3.25:1 and meta text 4.40:1. On the tint: body text 14.41:1, `--destructive` 4.89:1, `--muted-foreground` 6.61:1, `--positive` 9.64:1, `--primary` 11.83:1. The tint is not red because rows are not destructive.
- `--muted-foreground` `#5E5A55` (warm 33°) — 6.45:1 on the page/`--muted`, 6.14:1 on `--accent`.
- `--border` `#E6E2DE`, a step darker than the page (1.29:1 on `--card`, 1.22:1 on the page); `--input` `#DCD8D4` one step stronger (1.42:1 on `--card`).
- **Inks are checked on page, card and `--accent`.** `--accent` is the binding surface, because amounts and menu items sit on it when hovered. Each ink sits at the lightest value that still clears AA there:
  - `--primary`/`--ring` `#148100`: 4.75 page / 4.52 accent / 5.04 white-on-fill.
  - `--destructive` `#DE0404`: 4.80 / 4.57 / 5.09 white-on-fill.
  - `--positive` `#147F3C`: 4.80 / 4.56 / 5.08 white-on-fill. (One hex step lighter is 4.4999:1 on `--accent`, strictly a fail.)
  - `--secondary-foreground` `#096FA5`: 5.17 page / 4.92 accent.
- The sidebar is the same dark, blue-tinted card `#1F2528` in both modes; it does not mirror the warm light canvas.

Contrast figures are computed via the standard WCAG relative-luminance formula against these exact hex values (full pair-by-pair results in **Accessibility**).

#### Light (`:root`) — primary/default mode

| Token | Value | Role |
|---|---|---|
| `--background` | `#F9F8F8` | Page canvas — near-neutral off-white, a touch of warmth |
| `--foreground` | `#1D1F20` | Default body text — near-black, barely blue |
| `--card` | `#FFFFFF` | Card surface |
| `--popover` | `#FFFFFF` | Popover/dropdown surface |
| `--primary` | `#148100` | Primary action fill — darkened brand green, same hue as `--brand`; 4.52:1 on a hovered `--accent` row |
| `--primary-foreground` | `#FFFFFF` | Text on primary fill |
| `--secondary` | `#E3F0F7` | Secondary button/surface — pale blue tint |
| `--secondary-foreground` | `#096FA5` | Darkened `--brand-2`, same hue — see Secondary accent |
| `--muted` | `#F9F8F8` | = `--background`. In-card wells, tab/progress tracks, placeholders (1.06:1 vs `--card`). Not a hover fill |
| `--muted-foreground` | `#5E5A55` | Muted/meta text, warm |
| `--accent` | `#EBF4F9` | **The hover/active fill** — same blue family as `--secondary`; 1.05:1 vs page, 1.12:1 vs card |
| `--accent-foreground` | `#096FA5` | |
| `--brand` | `#2CFF05` | Literal, undarkened neon green — logo, decorative highlights, dark-surface call-outs only; never text or a light-surface fill |
| `--brand-2` | `#05A9FF` | Literal, undarkened sky blue — same dark-surface-only rule as `--brand`; see Secondary accent for its job |
| `--destructive` | `#DE0404` | Destructive fill — 4.57:1 on `--accent` |
| `--destructive-foreground` | `#FFFFFF` | Text on destructive fill |
| `--border` | `#E6E2DE` | Default hairline border — warm, a step darker than the page |
| `--input` | `#DCD8D4` | Input border — one step stronger than `--border` |
| `--ring` | `#148100` | Focus ring — follows `--primary` |
| `--chart-1`…`--chart-5` | `#0C96DF` → `#086291` | Sequential/magnitude ramp in `--brand-2`'s blue hue |
| `--cat-1`…`--cat-7`, `--cat-other` | `#2CFF05` · `#05A9FF` · `#E2B003` · `#FF49D8` · `#06E5F7` · `#C67EFF` · `#FF67A4` · `#A8A39D` | Categorical (identity) palette, slots 1–2 are `--brand`/`--brand-2`, each with a dark `-foreground` label ink — § Categorical palette |
| `--cat-edge` | `rgba(29,31,32,0.35)` | The 1px edge on a categorical mark, `--foreground` at 35% — § Categorical palette |
| `--sidebar` | `#1F2528` | Inverted — a dark blue-tinted surface floating on the light page (see Sidebar) |
| `--sidebar-foreground` | `#F2F2F3` | |
| `--sidebar-accent` | `#303B40` | |
| `--sidebar-accent-foreground` | `#F2F2F3` | |
| `--sidebar-ring` | `#05A9FF` | The raw secondary blue, so no green cast reaches this component |
| `--sidebar-brand` | `#2CFF05` | Brand-mark stroke in the sidebar — 11.39:1 on the dark card (see Brand mark) |
| `--positive` | `#147F3C` | Gain / income / surplus — 4.56:1 on `--accent` |
| `--positive-foreground` | `#FFFFFF` | Text on positive fill |
| `--warning` | `#EA6A0A` | True orange — caution tier: aged CIT exceptions, stale provider link, safe-harbor due date >14 days out |
| `--warning-foreground` | `#2A1200` | Dark ink — orange can't clear 4.5:1 with white without reading brown |

#### Dark (`.dark`) — secondary mode

| Token | Value | Role |
|---|---|---|
| `--background` | `#070808` | Page background — blue-tinted near-black |
| `--foreground` | `#F2F2F3` | Default body text |
| `--card` | `#0D0E0F` | Card surface |
| `--primary` | `#2CFF05` | The raw brand green itself |
| `--primary-foreground` | `#070808` | Dark ink — clears 14.7:1; white on this bright fill only clears 1.4:1 |
| `--secondary` | `#173C4F` | |
| `--secondary-foreground` | `#68C3F3` | |
| `--muted` | `#0F1112` | |
| `--muted-foreground` | `#A0A7AB` | |
| `--accent` | `#194257` | |
| `--accent-foreground` | `#68C3F3` | |
| `--brand` | `#2CFF05` | Same literal value both modes |
| `--brand-2` | `#05A9FF` | Same literal value both modes |
| `--destructive` | `#FC4F4F` | |
| `--destructive-foreground` | `#2A0507` | |
| `--border` | `rgba(255,255,255,0.08)` | |
| `--popover` | `#14171A` | One step above `--card` (1.07:1), 1.11:1 against the page, darker than the sidebar (1.16:1); the `--accent` highlight reads 1.68:1 on it |
| `--popover-border` | `rgba(255,255,255,0.16)` | The edge of every floating surface: 1.81:1 against the page, 1.40:1 against the sidebar |
| `--cat-1`…`--cat-7`, `--cat-other` | same values as light | Unthemed, like `--brand`; only the `-foreground` label ink changes, to `#070808` — § Categorical palette |
| `--cat-edge` | `rgba(242,242,243,0.25)` | `--foreground` at 25% — § Categorical palette |
| `--chart-1`…`--chart-5` | `#C5E9FC` → `#0B89CB` | `--brand-2`'s blue hue, lightened; `--chart-5` here equals light mode's `--chart-2` by coincidence — both ramps sample the same hue/saturation function |
| `--sidebar` | `#1F2528` | Same as light mode: a dark, blue-tinted card, 1.29:1 against the dark page and 1.25:1 against `--card`, so it reads as its own surface |
| `--sidebar-foreground` | `#F2F2F3` | 13.87:1 |
| `--sidebar-accent` | `#303B40` | Active and hover row, 1.35:1 against the sidebar |
| `--sidebar-accent-foreground` | `#F2F2F3` | 10.28:1 on the active row |
| `--sidebar-border` | `rgba(255,255,255,0.08)` | |
| `--sidebar-ring` | `#05A9FF` | 6.00:1 against the sidebar, 4.45:1 against the active row |
| `--sidebar-brand` | `#2CFF05` | Brand-mark stroke, 11.39:1 (see Brand mark) |
| `--positive` | `#52E0A4` | |
| `--positive-foreground` | `#052E13` | |
| `--warning` | `#FF9452` | True orange, same hue family as light mode (≈23°), lightened for a dark surface |
| `--warning-foreground` | `#2A1200` | Same dark ink as light mode (not a white/dark flip like `--destructive`; orange never pairs with white text AA-safely at a legible saturation, in either mode) |

**Character read:** two brand hues, each following the same rule — literal where it clears AA (dark surfaces), darkened at the same hue where it doesn't (light-mode surfaces): neon green (`--brand`/`--primary`, 110.6°) for the main/primary identity, sky blue (`--brand-2`/secondary family, 200.6°) for secondary surfaces, info-weight badges, and anywhere the system needs a calm non-primary affordance. The dark neutral scale and the sidebar carry the blue tint rather than the green, so the green stays a deliberate signal instead of a cast over everything. `--positive` (gain green, hue ≈150°) is a third, deliberately distinct green — checked against `--brand` (110.6°) so it is never mistaken for a brand hue.

#### Categorical palette

The `--chart` ramp encodes **how much**. Treemaps, Pack, Sankey and grouped or stacked bars need colour that says **which thing**, and a one-hue ramp cannot do that (its steps sit ~1.2:1 apart). `--cat-1`…`--cat-7` plus `--cat-other` are the identity palette. Method: the dataviz skill's colour formula (four colour jobs, six checks), computed with its `validate_palette.js`, never by eye.

**Hues: the brand colours, and five more at their brightness and intensity.** Slots 1 and 2 are `--brand` and `--brand-2` themselves, literal and unthemed, and the other five match them: the brand pair measures OKLCH L 0.87 / 0.71, C 0.29 / 0.17, and every slot sits inside L 0.71–0.87. Chroma is the most sRGB allows at each hue's lightness, which is C 0.14–0.26: at their steps gold and cyan stop just short of the sky blue's 0.17. Fill values are the same in both modes. The hues skip the status arcs (red ~29°, orange ~48°, gain green ~150–162°). Seven hues, not eight: an eighth can pass the adjacent checks at the end of the order, but the only in-band candidates at least 15 ΔE from every slot in normal vision are pale pinks, off the brand's intensity and 2.1 ΔE from an existing slot under colour-blindness, so an eighth would be a near-repeat of a colour already in the set.

| Slot | Hue (OKLCH) | Fill, both modes | L / C | Contrast on `--background` / `--card` (light) | Label ink (light) | Label ink (dark) |
|---|---|---|---|---|---|---|
| `--cat-1` | neon green 142° | `#2CFF05` (= `--brand`) | 0.87 / 0.29 | 1.29 / 1.36:1 | `#1D1F20` 12.15:1 | `#070808` 14.72:1 |
| `--cat-2` | sky 243° | `#05A9FF` (= `--brand-2`) | 0.71 / 0.17 | 2.44 / 2.58:1 | `#1D1F20` 6.40:1 | `#070808` 7.76:1 |
| `--cat-3` | gold 88° | `#E2B003` | 0.78 / 0.16 | 1.90 / 2.01:1 | `#1D1F20` 8.23:1 | `#070808` 9.97:1 |
| `--cat-4` | magenta 338° | `#FF49D8` | 0.71 / 0.26 | 2.75 / 2.92:1 | `#1D1F20` 5.67:1 | `#070808` 6.87:1 |
| `--cat-5` | cyan 205° | `#06E5F7` | 0.84 / 0.14 | 1.46 / 1.55:1 | `#1D1F20` 10.68:1 | `#070808` 12.95:1 |
| `--cat-6` | violet 308° | `#C67EFF` | 0.72 / 0.19 | 2.53 / 2.68:1 | `#1D1F20` 6.17:1 | `#070808` 7.48:1 |
| `--cat-7` | rose 358° | `#FF67A4` | 0.72 / 0.19 | 2.56 / 2.72:1 | `#1D1F20` 6.09:1 | `#070808` 7.38:1 |
| `--cat-other` | neutral | `#A8A39D` | 0.72 / 0.01 | 2.36 / 2.50:1 | `#1D1F20` 6.61:1 | `#070808` 8.01:1 |

**Order.** All 120 orders of the five non-brand hues were enumerated, with the brand pair fixed at 1–2; the order here ties for the best worst case over adjacent pairs across seven slots and all pairs across slots 1–5. In so narrow a brightness band lightness cannot do the separating alone, so step and position do. Violet stays out of slots 1–5 because it collapses onto the sky blue under colour-blindness. Gold is stepped below its brightest because at L 0.85 (`#FFC400`) it is 1.6 ΔE from the neon under colour-blindness; at L 0.78 it clears the target.

**Validator results** (`validate_palette.js`, run against `--card` and `--background` in each mode). ΔE is OKLab distance ×100; CVD is the worse of protanopia and deuteranopia (Machado 2009, severity 1.0), target ≥ 8, floor ≥ 6 with labels; normal vision must clear 15. Separation does not depend on the surface, so one figure holds for both modes.

| Run | Result |
|---|---|
| Adjacent pairs, slots 1–7 (bars, stacks, Sankey bands) | **PASS**: CVD ΔE 12.0 (magenta↔cyan), normal 16.3 (violet↔rose) |
| All pairs, slots 1–5 (treemap, Pack: any two can touch) | **PASS**: CVD ΔE 8.3 (neon↔gold), normal 17.1 (sky↔cyan) |
| All pairs, slots 1–7 | **FAIL**: CVD ΔE 2.6 (sky↔violet), normal 10.2 (magenta↔rose). Six and seven series are for adjacent-pair forms, or direct labels on every mark |
| Chroma floor | **PASS**: all ≥ 0.10 |
| Contrast vs surface (≥ 3:1) | **WARN, light; waived.** 1.29–2.92:1 on `--background`/`--card`. Dark: PASS, ≥ 6.62:1 |
| Lightness band | **FAIL, both modes; waived.** Light band 0.43–0.77: neon, gold 0.78, cyan out. Dark band 0.48–0.67: all seven out |

**The waiver, and what pays for it.** The light-mode 3:1 surface rule and the lightness band do not apply to categorical fills: the brand colours are the palette, and darkening them would make a different brand. Distinctness is not waived; the separation runs above still gate. Every categorical mark pays three ways, in every mode:

1. **A visible label or legend.** Colour is never alone; a chart that cannot label a mark shows it in its table view.
2. **An edge.** A 1px `--cat-edge` hairline on the fill, and a 2px surface gap between touching fills. `--cat-edge` is the page ink at partial alpha, so it reads as a darker step of whatever it sits on: `--foreground` at 35% in light mode, where an inset edge clears about 2:1 against the brightest fills and more against the page (neon 2.09:1 / 2.68:1, cyan 2.04 / 2.98, gold 1.94 / 3.69), and an outset edge is 2.14:1 on `--background`, 2.15:1 on `--card`. In dark mode it is `--foreground` at 25%, because the fills already clear the surface and the edge only has to show: outset 2.08:1 on `--card` and 2.00:1 on `--background`, a soft ring with no halo; inset it barely registers on the brightest fills (neon 1.00:1, cyan 1.04, gold 1.15) and needs to do no more. `--border` is not the edge: at 1.06:1 on the neon it disappears.
3. **Dark label ink on the fill.** Every `--cat-N-foreground` is dark: `#1D1F20` in light mode (tightest 5.67:1, magenta) and `#070808` in dark (tightest 6.87:1, magenta), AA throughout. Text is never set in a slot colour on a light surface.

**Status hues stay reserved.** No slot is red, orange or gain green, and a categorical fill never carries gain/loss: when a series means good or bad it wears `--positive`/`--destructive`, never a slot (one chart never mixes both). Status colours are text on signed figures with a `+`/arrow, and a slot is a labelled fill, so the nearest pairs are held apart by job as well as by distance: `--cat-3` gold↔dark `--warning` 10.1, `--cat-7` rose↔dark `--destructive` 10.7, `--cat-5` cyan↔dark `--positive` 11.1, `--cat-1`↔dark `--positive` 16.7.

**Fixed assignments: colour follows the entity, never its rank.** Filtering a series out never repaints the survivors.

| Set | Slot 1 | Slot 2 | Slot 3 | Slot 4 | Slot 5 |
|---|---|---|---|---|---|
| Accounting elements (GL treemap, Sankey, bars) | Assets | Liabilities | Equity | Income | Expense |
| Entity types (Entities Pack) | Person | Trust | Business | Household | Holding |
| Asset classes (Allocation map and bars) | Cash and cash equivalents | Fixed income securities | Marketable securities | Alternative investment assets | — |

The accounting elements and the entity types reuse slots 1–5; the two sets never appear on the same chart. An asset-class sub-category takes its parent's slot. Anything else (transaction categories in bars, Sankey flows) takes slots in order of first appearance, persisted per entity so a category keeps its colour across sessions; from the eighth series on, the tail folds into one "Other" in `--cat-other`.

**Usage rules (from the skill).**
- **A legend is always present for two or more series**; direct-label selectively (the tile or band that matters, the extremes), and let the table view carry every value. A label renders inside a fill only when it fits with padding, otherwise it moves outside the mark or to the tooltip; colour is never the only channel.
- **Separate touching fills with a 2px surface gap**, and edge each mark with the 1px `--cat-edge` hairline (§ the waiver above).
- **Large blocks stay quiet:** a treemap is the exception the label inks were built for; Pack circles and wide areas take the slot as a 3px stroke on a `--card`/`--muted` fill, not a solid fill.
- **Texture fallback:** one "Lines" fill at 45° (and its 135° mirror), inked tone-on-tone in a darker step of the slot's own hue. Opt-in only: the accessibility setting, print, or `forced-colors`. Never decorative, never on by default.
- **One series is one colour.** The bars of a single series all take one colour (`--chart-3`) and are never coloured by value; slots are for two or more identities.

### Secondary accent — job definition

A second brand hue needs an explicit job or it fights the first one for meaning. `--brand-2` / the blue `--secondary` family is used for:
- **Secondary buttons and surfaces** — anywhere `--secondary`/`--accent` applies.
- **Info-weight badges and callouts** — a step above `--muted-foreground` neutral, a step below `--warning`'s caution — e.g. "new feature," "beta," informational tooltips. Not a Financial-semantics status tier (those stay `--positive`/`--warning`/`--destructive`, see Financial semantics) — this is for product-chrome informational messaging, a different axis.
- **Selected / non-primary-active states** — e.g. a selected row in a list that isn't *the* primary action of the screen, distinct from `--primary`'s "main CTA" meaning.
- **Chart series 1** in genuine two-series comparison charts (nominal vs. inflation-adjusted, actual vs. target): `--chart-3`, mid-ramp blue. Series 2 takes the green identity: literal `--brand` on dark surfaces, `--primary` (`#148100`) on light surfaces. One representative green accent per mode is enough for a 2-series case; no second ramp is needed.

**Not used for:** anything `--primary` already owns (main CTAs, the brand's "default interactive" meaning) or anything a Financial-semantics tier already owns (gain/loss/caution/danger) — the point of giving it a job is so it doesn't become a second, redundant way to say what green or the semantic tiers already say.

### Typography

**Space Grotesk throughout the app**, following the shadcn template's grotesque-sans direction. One family for body and headings; `--font-heading` is an alias, so hierarchy is by weight and size, not face. Space Grotesk supports `tnum`, so `font-variant-numeric: tabular-nums` works on any figure; money columns still use `--font-mono`.

| Token | Stack | Notes |
|---|---|---|
| `--font-sans` | `'Space Grotesk Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif` | Everywhere — body, buttons, inputs, table cells, headings, stat values |
| `--font-heading` | `var(--font-sans)` | Alias — no second family |
| `--font-mono` | `'Roboto Mono', ui-monospace, SFMono-Regular, Menlo, monospace` | Origin's own measured choice — uppercase letterspaced section/eyebrow labels, account numbers, ticker symbols, tabular figures |

**Two web fonts (Space Grotesk + Roboto Mono).** Roboto Mono is a real added cost over a system-mono stack — justified because its uppercase-letterspaced treatment is an adopted signature (Origin's section headers), not decoration. frontend-lead should subset it to uppercase Latin + digits if the eyebrow-label usage is the dominant one, to keep the request small.

| Token | Size | Line-height | Weight | Used for |
|---|---|---|---|---|
| `text-xs` | 12px | 16px | 400/500 | Badge/chip text, table meta, timestamps |
| `text-sm` | 14px | 20px | 400 | **Base UI size** — buttons, inputs, table cells, nav items |
| `text-base` | 16px | 24px | 400 | Prose body copy |
| `text-lg` | 18px | 28px | 600 | Card title, dialog title |
| `text-xl` | 20px | 28px | 600 | Section heading |
| `text-2xl` | 24px | 32px | 700 | Page title on shell-less pages (e.g. Admin) |
| `text-2xl`/`text-3xl` as **stat/display value** | 24–30px | 1.1–1.2 | 700 | Net-worth figure, pending liability — bold, tabular numerals |
| `text-xs` uppercase, `--font-mono`, letterspaced | 11–12px | — | 500–600 | Eyebrow labels, section headers (Origin pattern: "NET WORTH", "HOLDINGS") |

### Dashboard scale

A generic spacing rhythm, not measured against either reference at pixel precision.

| Element | Value |
|---|---|
| Page margins | 28px |
| Gap between cards | 24px |
| Card padding | 24px |
| Display/stat values | 28px, `--font-sans` bold, tabular numerals |
| Card/section titles | 17–18px, 600 weight |
| Eyebrow labels | 11–12px, `--font-mono`, uppercase, letter-spacing 0.06em, `--muted-foreground` |
| Base UI text | 14–15px |
| Table rows | 13px text, `16px` cell padding |

### Radius scale

**Measured**, not formula-derived — see Inspiration.

| Token | Value | Used for |
|---|---|---|
| `--radius-sm` | 6px | Badge, checkbox |
| `--radius-md` | 8px | Button, input, select — matches both products' measured **app-level** button radius |
| `--radius-lg` | 12px | Card, dialog, popover — matches Monarch's measured app card radius |
| `--radius-xl` | 20px | Sheet/drawer — no direct measurement, a reasonable extrapolation; flag before lock |

### Shadows

No custom `--shadow-*` overrides — inherits shadcn-svelte's default scale.

### Brand mark

**Source:** `brand/logo.jpeg` (1024px, neon-green seedling line art on a dark slate square, no alpha). Kept unmodified as the source of truth.

**Traced, not embedded.** The JPEG can't sit on the sidebar: its slate square would show as a grey tile on both cards, and it has no alpha. So the line art is traced to a 24×24 SVG of open strokes in `currentColor` (`stroke-linecap/linejoin: round`, like Lucide) and inlined in the markup. No tile or background goes behind it; the strokes sit directly on the surface, as they do on the source's slate.

| Variant | File | Use | Stroke |
|---|---|---|---|
| Full: two leaves, both midribs, stem, ground arc | `brand/brand-mark.svg` | 32px and up (Home hero, any large placement) | 1.25 |
| Simplified: midribs dropped | `brand/brand-mark-24.svg`, inlined as `.brand-icon > .brand-mark` | 24px: the sidebar brand row (expanded and rail), the shell-less app bar, Login | 1.5 |

**Why two variants.** At 24px the midribs close up the leaf interiors into solid blobs (checked by eye at 1.25, 1.5 and 2.0 strokes). Dropping them keeps the leaf outlines open. Stroke 1.5 at 24px is a 1.5px line, the same weight as the 18px Lucide nav icons beside it (2 × 18/24). The silhouette (leaf pair, stem, ground arc) is unchanged.

**Colour: `--sidebar-brand`.**

| Mode | Sidebar card | Mark | Contrast |
|---|---|---|---|
| Light and dark | `#1F2528` (dark card) | `#2CFF05`, the literal `--brand` | 11.39:1 |

It clears the 3:1 non-text floor by a wide margin in both modes, and 8.44:1 on the hover fill of the collapsed rail. Off the sidebar, the mark takes `--primary`: 4.75:1 on the light page, 14.72:1 on the dark page.

| Placement | Variant and size | Colour | Contrast |
|---|---|---|---|
| Sidebar brand row, expanded | 24px, left of the wordmark | `--sidebar-brand` | see above |
| Sidebar rail, collapsed | 24px, the expand button's resting face; swaps to `panel-left-open` on hover or keyboard focus | `--sidebar-brand` | see above |
| Brand app bar, plain pages (Get started, Admin) | 24px, left of the wordmark | Literal `--brand` on the bar (`#070907`) | 14.72:1 |
| Brand app bar, Home | Full, 32px, left of the "Polycarpic" wordmark | Literal `--brand` on the bar (`#070907`) | 14.72:1 |
| Login form pane (`.auth-logo`) | 24px, left of the wordmark, top-left | `--primary` | 4.75:1 light, 14.72:1 dark |

`.brand-mark` is the SVG's own class; the brand app bar's lockup container is `.brand-bar-lockup`.

### Layout & shell

The shell is shadcn's **sidebar-07** block (https://ui.shadcn.com/view/new-york-v4/sidebar-07).

1. **The sidebar fills the vertical *screen*, not the vertical *page*, and is a floating card with a gutter on every side.** `position: fixed; top/left/bottom: var(--shell-gutter)` (16px), `border-radius` on all four corners. Composition, top to bottom: brand row → nav (eight items) → avatar trigger (opens the user-menu popover to its right — see § Sidebar).
2. **No persistent header.** Nothing at the top of the main area stays put while the rest scrolls, and everything there shares the content's background token: "anything in the top part of the main viewing window should have the same background (token color) as the rest." The top row (`.topbar`) is not sticky, has no bottom border, and uses `--background` (not `--card`), so it is identical to the content below it and scrolls away with the page.
3. **The top row starts to the right of the sidebar**, expanded or collapsed; it never spans the full width.

`.shell-main` carries a `margin-left` of `2 × gutter + sidebar width` (left gutter, sidebar, a matching gutter before the content starts) because the sidebar is out of normal document flow (`position: fixed`).

See `styled-screens/` for the built version.

### Header → "Top row"

This is not a header in any surface sense (see § Layout & shell). "Top row" describes what it is: the first row of the scrollable main area.

| Side | Items, in order |
|---|---|
| **Left** | Current page view **>** breadcrumbs (`.breadcrumbs`). No icon and no separator before it: the expand/collapse control lives in the sidebar's brand row (§ Sidebar). |
| **Right** | Entity selector (name + avatar cluster) → vertical separator → "more" icon (Lucide `ellipsis-vertical`, `.more-menu-wrap`), the last two only on a page with at least one action |

- **Breadcrumbs are the only place a page's title renders** — screens do not repeat it as an on-page heading. Most screens have a single crumb; the account register is the multi-crumb example ("General Ledger **>** Bank Y checking").
- **AI/agent, search, notifications, and a settings gear are not in this row.** They are not deleted as product surfaces — ARCH §2.4 keeps Search and Notifications as real screens/overlays and Settings as a real screen — only their *entry point in the top row* is absent. **Where they go instead is proposed, not decided:**
  - **Settings, Notifications** — items in the avatar popover (see § Sidebar).
  - **Search** — proposed via a keyboard shortcut, plus a "Search…" entry in the "more" menu where relevant. No specific key combination chosen yet. Whatever surface ships, a Journal ID is a search key (§ General Ledger: tree & register).
  - **AI/agent** — no entry point proposed; no icon or disabled placeholder exists anywhere.
- **The "more" menu is contextual per page view** — its contents are that page's global actions, not a fixed list. Defined per screen:

| Screen | "More" menu contents |
|---|---|
| Dashboard | Refresh |
| Transactions | Sync Transactions, New journal entry |
| General Ledger (tree + register) | Export |
| Custodial Accounts | Sync |
| Custodial Accounts › Connections | *(none: New connection is a button on the page, and each connection's actions are on its card)* |
| Allocation | *(none specified yet — target editing opens from the gear on the Actual vs. target card)* |
| Reports | *(none specified yet)* |
| Entities | *(none specified yet — "+ Invite member" stays inline per-row)* |
| Settings | *(none — this screen has no further global action of its own)* |

  **The "more" control renders only when the page has at least one action, at every width.** A page with none shows neither the icon nor the separator before it, and the entity selector ends the row. An icon that opens an empty menu is a dead control: it costs a click and a screen-reader stop and offers nothing. The phone follows the same rule (§ Phone shell → More actions). Dashboard and Transactions show the menu "open" in the styled screens as the reference, the same "shown open as reference" convention as the avatar popover.
- **Entity selector / avatar cluster** — the first item in the top row's right-justified group.

**Avatar cluster.** Overlapping circles representing the entity's membership:
- 24px diameter, `-8px` overlap (each circle's `margin-left`), a 2px border in whatever surface color it sits on to cut a visible ring between overlapping circles.
- **Fallback is always initials** on a `--secondary` fill — no avatar-image asset exists for this product, so this isn't a "fallback for the rare case," it's the only case.
- **Max 3 shown**; a 4th+ member folds into a "+N" chip in the same slot, continuing the overlap: N is the members not drawn, so 5 members draw 3 circles and "+2". The chip is a quiet outlined circle (`--card` fill, 1px `--input` ring, `--muted-foreground` text), so it reads as a count, not a member.
- **Whose circles.** The current entity's members as the signed-in user can see them on Entities, the user first: an owner or manager sees every seated member; a viewer sees only themselves, so a viewer's cluster is their own circle, never "+N". The cluster never reveals a member, or a count, that the members list would hide; pending invitations and offers are never counted.
- **Only in the trigger.** The cluster belongs to the current entity; the switcher's list rows carry each entity's initial instead (§ Phone shell, Entity list rows).
- **Accessible name.** The cluster is `aria-hidden` and the trigger states no count: "Entity: <name>. Switch entity".
- Drawn in `styled-screens/phone-shell.html` (`#closed` three members, `#several` "+2").

### Sidebar

"Play with an inverted background color for the sidebar... make it a card with the same rounded edges... the ability to compact the sidebar to just icons."

- **A dark card in both modes:** the sidebar is the same dark surface (`--sidebar` = `#1F2528`) in light and dark mode. On the light page it is inverted; on the dark page it is a dark grey one clear step above the page (1.29:1) and above `--card` (1.25:1), so it still reads as its own card, and switching modes leaves the shell as it is. Dark mode does not invert it: a light card beside a dark page is harsh to read against.
- **Blue-tinted, not green and not neutral grey.** A dark sidebar at the brand green's hue reads as a green bias, not a deliberate choice. It takes the same blue hue (200.6°) as the dark neutral scale, so the system carries one consistent "barely blue" cast instead of a third hue family. The sidebar's focus ring is `--brand-2`, not the green `--brand`, so no green cast reaches this component; the one deliberate green in it is the brand mark.
- **Card:** `border-radius` on **all four corners** (`var(--radius-lg)`), "with the appropriate border spacing": a `--shell-gutter` (16px) insets `top`/`left`/`bottom` so the card floats with visible space on every side, as in the sidebar-07 reference.
- **Collapsible to an icon rail:** a compact state (~64px wide) showing only nav icons, no labels — expand restores the full ~240px width with labels.

**Composition, top to bottom:**
1. **Brand row** (`.sidebar-top`) — the seedling mark + "Polycarpic" wordmark, plus the expand/collapse control (below). Collapses to the mark alone in the icon rail.
2. **Nav** (`.sidebar-nav`) — eight flat items (see § Sidebar information architecture). Settings is not a sidebar item; its entry point is an avatar-popover item.
3. **Avatar trigger** (`.sidebar-bottom`) — opens a user-menu popover to its right (see below). Collapses to the avatar circle alone in the icon rail.

**Expand/collapse cue — in the brand row (the gemini.google.com pattern).** The expand/contract icon sits on the right of the sidebar, inline with the logo; when contracted, the rail shows just the logo, and on hover that logo switches to the expand icon.

| State | Brand row | Control |
|---|---|---|
| Expanded | Mark + "Polycarpic" left; collapse button right-aligned in the same row | `.sidebar-collapse` — Lucide `panel-left-close`, `aria-label`/tooltip "Collapse sidebar", `aria-expanded="true"` |
| Collapsed, at rest | Mark alone, centred in the rail | `.sidebar-expand` — the mark *is* the button, `aria-label` "Expand sidebar", `aria-expanded="false"` |
| Collapsed, hover **or** keyboard focus | Mark swaps to Lucide `panel-left-open` on a `--sidebar-accent` fill; tooltip "Expand sidebar" opens to the right (`.sidebar-tooltip`, shadcn Tooltip look: `--foreground` fill, `--background` ink) | Same button; `:focus-visible` adds the `--sidebar-ring` outline. The swap is a hover/focus *affordance* only — a click on the mark expands whether or not the swap is showing, so touch devices (no hover) still work |

Why here rather than in the top row: the control sits on the thing it controls, the top row stays short, and the collapsed rail stays at three permanent elements (mark, nav, avatar) with no extra icon. Mockups render both buttons and toggle them with `.collapsed`; the real app renders one or the other from the sidebar's collapsed store (shadcn `Sidebar`'s `open` state; the block's `SidebarTrigger` is replaced by these two buttons calling the same `toggleSidebar()`). The collapse control is never the hamburger `menu` icon: its glyphs are Lucide `panel-left-close` / `panel-left-open`. The hamburger belongs only to the phone's Open menu button (§ Phone shell).

**Full viewport height.** "The entire vertical *screen* space. Not the vertical *page* space." `position: sticky` against the shell's flex row tracks the **page's** scroll position, not the **viewport**: any content above the shell in the DOM pushes a sticky sidebar's bottom edge below the visible viewport. `position: fixed` pins it to the viewport itself. `top`/`left`/`bottom` are all `var(--shell-gutter)`, so the card's height is implicit (the gap between the top and bottom insets) rather than a literal `100vh` — which is what allows a gutter on every side, including the bottom. `.shell-main` carries a `margin-left` of `2 × gutter + sidebar width` to avoid being covered.

**Avatar popover.** The sidebar's bottom item (`.sidebar-avatar-trigger`) opens a popover to the RIGHT of the trigger, bottom-aligned with it (`left: calc(100% + 8px); bottom: 0`), as in the sidebar-07 block's own user menu (https://ui.shadcn.com/view/new-york-v4/sidebar-07). The same in the collapsed icon rail: it opens to the right of the icon-only trigger.

| Order | Item | Lucide icon | Notes |
|---|---|---|---|
| 1 | Profile | `user` | `aria-disabled`, muted, while the page does not exist |
| 2 | Settings | `settings` | Opens Sign-in, `/settings/second-step`, with the current entity kept (§ Allocation, Reports & Settings → Settings landing). Marked current (`aria-current="page"`) on every `/settings/*` page |
| 3 | Notifications | `bell` | |
| 4 | Preferences | `sliders-horizontal` | `aria-disabled`, muted, while the page does not exist |
| 5 | Theme | `moon` | **One row** (`.popover-row`): the icon, "Theme", and a Light / Dark / Auto segmented control (`.tabs`, `role="radiogroup"`) at the row's end. Never a submenu or a three-item radio list |
| 6 | Keyboard shortcuts | `keyboard` | The full label, never "Shortcuts". `aria-disabled`, muted, while the page does not exist. Not offered at 760px and below |
| — | divider | | The only divider, directly above Log out |
| 7 | **Log out** | `log-out` | Last, `--destructive`-styled |

Every item carries its icon, in `--muted-foreground`. The wide-screen popover is 256px wide so the Theme row holds its control on one line. Shown "open" as the built reference on `styled-screens/dashboard.html` (with Settings highlighted, as under the pointer or keyboard focus) and `styled-screens/settings.html` (there with Settings marked current); every other screen shows the trigger closed.

**Shell colours, by token.** The sidebar's tokens hold the same values in both modes (§ Tokens), so the shell is drawn the same in light and dark:

| Element | Light and dark mode |
|---|---|
| Current nav item, fill | `--sidebar-accent` `#303B40` (1.35:1 against the sidebar) |
| Current nav item, label and icon | `--sidebar-accent-foreground` `#F2F2F3` (10.28:1) |
| Current nav item, weight | semibold (600) |
| Focus ring | `--sidebar-ring` `#05A9FF`, 2px (6.00:1 against the sidebar, 4.45:1 against the current item) |
| Account avatar circle, fill (sidebar trigger 28px, phone sheet 34px) | `--secondary`: `#E3F0F7` light, `#173C4F` dark |
| Account avatar initial | `--secondary-foreground`: `#096FA5` light, `#68C3F3` dark (5.95:1), never grey; the circle is never `--sidebar-border` |

Hover on a nav item uses the same fill and label pair as the current item. The avatar circle uses the page's `--secondary`, not a sidebar token, so it matches the avatar cluster in the top row. This is a Popover, not a Sheet or Dialog — it doesn't block the rest of the screen and dismisses on outside click (see § shadcn-svelte reuse map for the exact primitive).

**The account popover: edge, highlight and pointer.** It is a floating surface like every menu: `--popover` fill, a 1px `--popover-border` edge, `--radius-md`, and a shadow (`0 8px 24px` at 20% black in light mode; `0 12px 32px` at 60% in dark, where a lighter shadow does not show). In dark mode the fill is `#14171A`, one step above the page, and the edge is white at 16%: 1.81:1 against the page beside the docked sidebar, 1.40:1 against the sidebar on the phone sheet, where the menu opens upward over it. In light mode the white popover sits on the near-white page with its `#DCD8D4` edge (1.34:1) and a visible shadow; on the phone sheet it is white on the dark sidebar (15.52:1). Every enabled item (Settings, Notifications, the Theme options, Log out) takes one highlight for pointer hover and keyboard focus alike, driven by the menu primitive's `data-highlighted`: the `--accent` fill, with the label and icon in `--accent-foreground`. Dark: fill 1.68:1 against the popover, label 5.46:1. Light: fill 1.11:1 against the white popover, so the ink change to `--accent-foreground` (4.92:1) carries it too. Log out keeps its `--destructive` label when highlighted: on `--accent` in light mode (4.57:1); in dark mode on a 15% `--destructive` tint over the popover instead (4.61:1), since `--destructive` on dark `--accent` is 3.25:1. Disabled items (Profile, Preferences, Keyboard shortcuts) take no highlight. The pointer over an enabled item is `cursor: pointer`, never the text-select I-beam, and item labels are not selectable (`user-select: none`); a disabled item shows `not-allowed`. The same rules hold on the desktop popover and the phone sheet's menu.

### Phone shell

At **760px and below** the docked sidebar folds away and the app shell becomes a phone layout. 760px is the single fold point for the whole product (every phone rule in `screen.css` uses `max-width: 760px`); at 761px the docked sidebar and the one-line top row return. The design is drawn at 390px wide, an iPhone's width, in `styled-screens/phone-shell.html`. The page's viewport meta carries `viewport-fit=cover`, and every edge that meets the screen edge is inset by `env(safe-area-inset-*)`.

**Top row, two tiers.** Both tiers scroll away with the page, as the top row always does; nothing is sticky.

| Tier | Contents |
|---|---|
| 1 (48px) | **Open menu** button left (Lucide `menu`, 44×44 target). Right: entity selector, then the **More actions** button (44×44) when the page has actions. The vertical separator is dropped. |
| 2 | The page title as a large title: `--font-heading`, 26/34px, semibold, truncating on one line. A drill-down page shows only its last crumb as the title; the crumb above it becomes a back link over the title (`.crumb-back`: Lucide `chevron-left` + the parent's name, `--secondary-foreground`). |

Room at 390px: menu button 44 + entity selector at most 252 (name capped at 136px, a cluster of 3 + "+N", chevron) + "more" 44, inside 12px side padding, is 364px of the 390px. The page title cannot share that line, which is why it takes its own tier.

**More actions, phone.** The "more" control opens the same per-page actions as on a wide screen (§ Header → "Top row", the per-screen table), and nothing else: no navigation, no account items, no entity actions. On a phone it renders only when the page has at least one action; a page with none shows no button, so the entity selector gets the room. Its accessible name is "More actions", with `aria-haspopup="menu"` and `aria-expanded`. The menu opens right-aligned under tier 1 (`.page-actions`: 12px from the right edge, up to 260px wide, 44px items); Esc or a tap outside closes it and returns focus to the button. Each item runs the action itself, exactly as on a wide screen. Drawn: `#more-open` (Dashboard: Refresh).

**The menu sheet.** The Open menu button opens the sidebar itself as a modal sheet from the left: the same dark card, brand row, eight items and avatar trigger, not a second component.

- **Geometry:** fixed, 12px from the left and inside the top and bottom safe areas plus 12px; `min(304px, 100vw − 72px)` wide, so at 390px a 74px strip of scrim stays visible on the right; `--radius-xl` corners and a deep shadow. Behind it a scrim (`oklch(0.12 0.01 230 / 48%)`, 3px backdrop blur) dims the page.
- **Always expanded.** The icon rail is a docked-sidebar state only; opening the sheet never changes the remembered expanded or collapsed choice, and the sheet is closed on every page load.
- **Brand row:** mark + wordmark (18px) and a **Close menu** button (Lucide `x`, 44×44) in place of the collapse control.
- **Nav items:** 46px tall, 15px labels, 20px icons; the current item carries the `--sidebar-accent` fill and semibold weight, as on the docked sidebar.
- **Avatar trigger:** 56px tall, a 34px avatar and the name only, as on the docked sidebar (the shell carries no email). Its menu opens **upward**, the sheet's width, overlaying the lower nav items, with 44px items; Profile and Preferences show disabled (`aria-disabled`, muted) while their pages do not exist; Theme is a Light / Dark / Auto segmented control in its row; Keyboard shortcuts is not offered on a phone. The chevron points up while closed and down while open.
- **Motion:** the sheet slides in from the left in 240ms (`cubic-bezier(0.32, 0.72, 0, 1)`) as the scrim fades in over 180ms; with reduced motion it fades in over 120ms and does not slide.

**Opening and closing.** The Open menu button carries `aria-haspopup="dialog"`, `aria-expanded` and `aria-controls` naming the sheet. The sheet is `role="dialog"`, `aria-modal="true"`, `aria-label="Menu"`; the page behind is inert and does not scroll. On open, focus goes to the current page's nav item and stays inside the sheet. It closes on Close menu, Esc, a tap on the scrim, or a swipe to the left on the sheet; focus then returns to Open menu. Choosing a nav item navigates and closes the sheet, and focus goes to the new page's title. A left-edge swipe never opens it, since iOS Safari reserves that gesture for Back. Widening the window past 760px while it is open closes it and shows the docked sidebar in its remembered state.

Thumb reach: Open menu sits top-left, where a phone's nav button is expected; once the sheet is open, closing it never needs the top of the screen (the scrim strip runs the full height and a swipe works anywhere on the sheet), and the avatar trigger sits at the bottom, in the thumb's natural zone.

**Entity selector, phone.** Name (14px, truncated at 136px), avatar cluster, then a Lucide `chevron-down` that turns up while the list is open; 44px tall; `--accent` fill while open. The list opens as a full-width menu under tier 1 (12px from each edge, `max-height` to the bottom safe area, scrolling inside), with no scrim.

| State | Trigger | Screen |
|---|---|---|
| No entity | Disabled button, dashed `--input` outline, "No entity" in `--muted-foreground`, no cluster, no chevron; accessible name "No entity" | `#no-entity` |
| One entity | The user's own Person and their one-circle cluster; still opens, so Manage entities stays reachable | `#one-entity` |
| Several entities | The current entity's name and its cluster (3 members: three circles; 5 members: three and "+2") | `#closed`, `#several` |
| Open | The list below | `#switcher-open` |

**Entity list rows** (every width): a `menuitemradio` row, 52px tall: the entity's initial in a 32px `--secondary` circle, the name over a muted line with the entity type and the user's own role ("Trust · Owner"; the type is omitted when the entity has none), then a `--primary` check on the current entity, whose row also takes the `--accent` fill. A row carries no member cluster: members are loaded for the current entity only. Order: the user's own Person first, then every other entity by name, ignoring case. `#switcher-open` draws the flat list, one row per entity. Where parents exist, § Entities & membership's rule applies: a parent's included entities sit under it (`.entity-children`, indented on a 1px `--border` guide line, to any depth; an entity in two parents under both), and an included entity the user holds no membership on shows a lock and "No access" at the row's end (`.entity-row-lock`) and opens the boundary panel. **Manage entities** closes the list after a divider. Selecting an entity closes the list and re-renders the current screen for it (flow 5.7).

### Page status: not found and server error

What a user sees when an address leads nowhere or a page fails. One error page branches on the status alone: **every status below 500 renders the not-found state** (404, 403 and the rest read the same, so the page never reveals that something exists); **500 and above render the server-error state**. Drawn in `styled-screens/not-found.html` (`#not-found`, `#error`, `#signed-out`; `?dark` for dark; 1280 and 390).

**Never shown:** any part of the URL (path, query or fragment, in text or a `title`) and the error's own message. The address bar already shows the address; echoing it inside the app's frame would let a crafted link put its own text there. The words are fixed per state.

**Signed in, the shell stays whole.** Sidebar (or Open menu on a phone), top row and entity selector render as on any page, so every way on stays in view. No sidebar item is current. The page has no actions, so the "more" control is absent (§ Header).

**The block** (`.page-status`), one centred column, max 480px, no card: the page itself is the message.

| Part | Class | Not found (below 500) | Server error (500 and above) |
|---|---|---|---|
| Top-row title (tab title "<title> · Polycarpic") | `.breadcrumbs` | Page not found | Something went wrong |
| Mark | `.page-status-mark`: 64px tile, `--radius-xl`, `--accent` fill, `--accent-foreground` icon, faint `--border` rings behind it that fade out (decoration, `aria-hidden`) | Lucide `signpost` | Lucide `circle-alert` |
| Code line | `.page-status-code`: mono, 12px, caps, `--muted-foreground` | Error 404 | none |
| Heading (`h1`) | `.page-status-title`: `--font-heading`, 30px (24px on a phone), semibold | There’s nothing at this address | This page didn’t load |
| Body | `.page-status-body`: 15px, `--muted-foreground` | The link may be mistyped or out of date, or the page has moved. Nothing in your books has changed. | Something went wrong on our side, not in anything you did. Try again in a moment. |
| Way on | `.page-status-actions` | **Go to Dashboard** (`btn-default`, to `/dashboard`) | **Try again** (`btn-default`, Lucide `rotate-cw`; reloads the same address), then **Go to Dashboard** (`btn-outline`) |

The heading is the message, not a repeat of the top-row title; this is the one place a screen carries an on-page heading beside its title (§ Header → "Breadcrumbs are the only place a page's title renders"), because an error has no content of its own to sit under the title. On a phone the column starts 48px under the large title and the buttons stretch to full width, 44px tall, stacked in the same order.

**Signed out** (`#signed-out`; a public or optional-session route that fails, since every other path sends a signed-out visitor to sign-in first): the bare layout (`.auth-form-pane.page-status-bare`), the wordmark top-left (`.auth-logo`), no sidebar or top row, and the not-found block without its last sentence ("Nothing in your books has changed." assumes an account), with **Sign in** as the way on. A server error signed out shows the server-error block with Try again only.

**Static fallback** (the framework's `error.html`, when the shell itself cannot load): the bare layout with the server-error block and **Try again** only; no script, and the status number is the only variable.

**Focus and announcement.** After the navigation, focus goes to the `h1`, as on any new page (§ Phone shell).

### Sidebar information architecture

"I kind of feel like the transactions, Ledger entries, General Ledger, Custodial Accounts, and security views are mixed together. Needs some conceptual clean up." (From the Principal's sidebar interview.) The underlying issue is a **flow-vs-state conflation**: three pipeline stages (imported transaction → draft → posted journal entry) stacked on one screen, and two different concept layers (the GL abstraction vs. a physical custodial account) sharing one screen behind a silent toggle. The IA separates them.

**Eight flat sidebar items, no nesting, plus one avatar-popover entry (Settings).** The icon-rail collapse works because every item is flat.

| # | Nav item | Absorbs | What it is |
|---|---|---|---|
| 1 | **Dashboard** | — | Cross-cutting summary — net worth, cash flow, tax, allocation snapshot. |
| 2 | **Transactions** | transactions and import status | The time-ordered transaction feed: one `Tabs` row in urgency order — Exceptions, For review, Posted — one stage visible at a time, each tab carrying a **count badge** so every stage's load stays visible while another is open. It opens on For review, the bank-feed review/match inbox (see § Transactions workflow); a non-zero Exceptions count does not take the default, its badge turns `destructive-soft` instead. An **account filter** at the right end of the tab row scopes all three at once, badges included; the sidebar lands on **All Transactions** (every custodial account), and the popover lists the custodial accounts as Custodial Accounts names them. Every row carries a muted **source line** under the payee — `landmark` icon + `<account> · <institution> via <provider>`, or `pen-line` icon + "Manual journal entry" — omitted where it only repeats the filter; with one account selected, Posted shows only the rows whose own leg posts to it. Row Date is the transaction date, never the time an entry was logged. Posted is transaction-scoped: every posted transaction is a row and carries its entry's Journal ID; an entry built from several transactions appears as several rows with one ID; the GL Journal entries card is the entry-grained view (§ Transactions workflow). Posted rows lead with the **Journal ID** (§ General Ledger: tree & register), which opens the **journal entry popover**. Import stats/status and the Sync Transactions / New journal entry actions live here; there is no separate "Import" item. Not the chart of accounts; see General Ledger for that. |
| 3 | **General Ledger** | the GL side of accounts | One `Tabs` row at the top of the content shows one section at a time: **Chart of accounts**, **Balance sheet map**, **Journal entries**. It opens to the chart-of-accounts **tree** (category → nature class → custodian sub-account, balances, a custodial marker naming the physical account behind a sub-account). Clicking an account opens that account's **register** — a separate page, breadcrumbed back to the tree — showing every line that hit it, in date order, with a running balance; each line expands to its full journal entry, and its Journal ID links to the GL card. The **Journal entries** tab lists every posted entry header for the entity by date, with page size, date range and sort. The register is account-scoped and running-balance-shaped; Transactions is transaction-scoped and time-ordered — genuinely different questions, not two views of one screen. |
| 4 | **Custodial Accounts** | the physical side of accounts, and securities | The physical-account view — one card per account, grouped by Institution or Account type, each showing **market value (EOD prices), book value (GL cost basis) and cash balance side by side, left to right, with Unrealized**, plus reconciliation status against the GL; a totals card sums the three figures across accounts. Each account that holds securities has a **lots sub-card**: a pull-down per security showing its lots and short/long/total current gain or loss, summed per security and per account. Provider connections are made, synced and unlinked on Connections, a section of this screen (§ Custodial Accounts: lots & provider setup). Link health (expired token, lost access, stale) shows as a badge on the card and a banner on Transactions. Sync here pulls positions and balances. |
| 5 | **Allocation** | allocation vs. target | A dedicated actual-vs-target page. |
| 6 | **Tax** | the tax liability view | Per entity and jurisdiction: pending liability, the safe-harbor gap and its status tier, next due date, the custodial prepaid-tax account, the year's installment timeline, and the "Post your payment" action (never "Pay"). The Dashboard's Pending tax liability card links here (§ Allocation, Reports & Settings → Tax; flow 5.4). |
| 7 | **Reports** | — | Balance Sheet, Income Statement, Cash Flow — the Dashboard's empty-state pattern (§ Component inventory) until POLY-M5 ships statements. |
| 8 | **Entities** | — | Entity list, memberships, invite, and create — every entity beyond the user's own Person entity is created here (§ Entities & membership). |
| — *(avatar-popover item, not a sidebar item)* | **Settings** | import scheduling | Batch-import schedule and options, plus app-level preferences. Reached from the avatar popover. No sidebar nav item is active on this screen. |

There is no "Securities" item (lots live in Custodial Accounts' sub-card; allocation is its own page) and no "Import" item (setup is a Custodial Accounts action; stats live on Transactions; scheduling lives in Settings).

---

## Financial semantics

### Delta coloring (gains, losses, income vs. expense)

| Situation | Token | Notes |
|---|---|---|
| Positive delta | `--positive` | Pair with a `+`/up-arrow, never color alone. Both references put the delta **on the signed figure itself**, not on the row (Monarch: `↑ $23,542.96 (3.5%)` next to the net-worth figure; Origin: signed-% pill on the ticker row) — adopt that placement, not a separate delta column |
| Negative delta | `--destructive` | Pair with a `−`/down-arrow, same placement rule |
| Neutral / no change | `--muted-foreground` | |

### Status tiers (three, not more)

| Tier | Token | Product examples |
|---|---|---|
| Normal / on track | `--positive` or plain `--foreground` | Safe-harbor gap < 0 (prepaid ahead of the requirement); reconciliation clean; import fully matched |
| Caution | `--warning` | Safe-harbor gap ≥ 0, due date more than 14 days out (gap = 0 is exactly at the safe-harbor line, nothing in hand beyond it, so never on track); an unmatched transfer leg aged inside the Cash-in-Transit exceptions window; a manual entry and an imported transaction that match; a stale/expired provider link that still has cached data to show |
| Danger / overdue | `--destructive` | Safe-harbor gap ≥ 0 with the due date within 14 days or passed; exceptions-threshold breach; reconciliation break |

### Entity, account, and category badges — label + icon, not per-category hue

Meaning by label/icon/variant weight, not a dedicated hue per category.

| Category | Variant | Icon (Lucide, indicative) |
|---|---|---|
| Entity type — Person / Trust / Business (base); Household / Holding (parent) | `secondary` | `User` / `Landmark` / `Building2` / `Home` / `Layers` |
| Account — GL / Custodial | `outline` | `BookText` / `Landmark` |
| Tab count | `secondary`; **`destructive-soft`** on Exceptions when non-zero | none |
| Transaction — Draft / Posted / Reversed / **Corrected** | `secondary` / `outline` / `outline` italic / **`outline` + `brand-2`-tinted dot** | `Clock` / `Check` / `RotateCcw` / `Pencil` |
| Role — Owner / Manager / Viewer | `default` / `secondary` / `outline` | — |

Badges stay monochrome. Charts that need a hue per identity use the categorical palette (§ Foundations → Categorical palette).

### Correcting a posted entry — "Correct entry," not "edit" or "reverse"

The user-facing action and the underlying mechanism are two different claims. "The UI never offers an edit affordance on a posted row, only reverse" describes the *mechanism* correctly, but it is not what the user should be told to click.

- **Import is the immutable baseline.** An imported bank transaction is never altered after import, and the user never corrects an import row directly.
- **Nothing reaches the GL without a confirmation step.** Between import and posting, a draft is fully editable — category, tax-treatment tag, counterparty, amount allocation — as flow 5.3 describes. This is where a user fixes a mistake *before* it is load-bearing.
- **After posting, the user-facing action is "Correct entry," not "edit."** Clicking it does not mutate the posted row — under the hood it posts a full reversal of the original entry plus a new corrected entry (reversal-only, PRD §5) — but the user is never shown "reverse" as a verb for this, and never asked to construct the reversing entry themselves.
- **A corrected row carries a badge** (see table above) distinguishing it from a plain Posted or a standalone Reversed (e.g. a reversal with no replacement) row.
- **Click-through reveals the mechanism.** Opening a corrected entry's detail view shows the full underlying pair — the original entry's lines rendered shaded/struck-through, the reversal lines, and the new corrected entry, each block labelled with its Journal ID — so the double-entry trail stays fully auditable (Overview principle: "every number earns trust") without the top-level row ever using the word "reverse" as the primary affordance.
- **Auto-posted rows get the identical treatment.** A row posted by a recurring rule rather than a manual confirm shows the same `Posted` badge plus a small `posted by rule — <rule name>` attribution line underneath it, and offers the exact same **Correct entry** action as any other posted row. There is no separate "edit" affordance for a rule-posted row, and no different correction mechanism — actor attribution (user / auto-post rule / system job, PRD §5) changes who gets credited, never how a mistake gets fixed.

See flow 5.3 (§ User Flows) for the decision diagram and `styled-screens/transactions.html` for the built row action, badge, and click-through state.

---

## Transactions workflow

The product specification for the Plaid bank-feed → journal-entry pipeline (starting point: the Principal's sidebar interview). Governs the **For review** tab on Transactions — see § Sidebar information architecture for where this sits in the nav, and flow 5.3 for the full decision diagram.

**Layout:** a high-density list of unposted bank transactions, one row each. A row never expands in place: **Review** opens the review dialog (§ Reviewing and posting imported drafts), and a row that already passes every check also offers **Post**, which posts it as one entry from the list.

**The two lines every review starts with:**
- **Line 1, the locked leg.** Always the custodial cash side, debit on inflows, credit on outflows, named by the row's own custodial account. Locked because it represents verified bank reality; never editable, in the review dialog, Split or Group.
- **Line 2, the suggested offset leg.** Always the opposite side from Line 1. The system scans historical rules and the Plaid category to pre-fill an educated guess (e.g. Accounts Receivable, Software Expense, Custodial Clearing). Shown in the review dialog as a search dropdown the user can override; a row no rule matches shows "No account yet" until one is chosen. The control shows the chosen account as a full path, and the dropdown lists paths (§ General Ledger: tree & register, Account path).

**Flow A — Split (one raw row → one multi-line entry).** For a transaction that covers more than one thing (e.g. one $1,200 check to a vendor for $800 of consulting and $400 of equipment). In the review dialog the manager adds lines under the locked bank line, each with its own account, debit or credit, amount and memo; sides may mix. A live difference disables Post until debits equal credits — never a partial or over/under split (§ Reviewing and posting imported drafts → The lines).

**Flow B — Group (many raw rows → one entry).** For compressing many micro-transactions into one summary entry (prevents GL bloat). The user checkbox-selects rows in the primary table; a floating bulk-action bar appears; **Group into 1 entry** opens the **same journal-entry modal** used everywhere else, with one locked bank line per grouped transaction, never merged, and the manager's own lines under them. **This is one of the system's two many-to-one draft→entry relationships;** the other is a same-date matched transfer, whose two legs post into one entry. Every other posting path (manual entry, simple match, Split) is one draft (or one manual action) to one entry.

**The journal-entry modal, one component reused everywhere.** Header (date, memo) + legs (side, account, amount) — a near-full-screen `Dialog`, not a drawer, because entering legs needs most of the screen. Each leg's account control shows a full path and lists paths, as in the Split grid. The same modal serves manual **"+ New journal entry"**, **"Correct entry"** (§ Correcting a posted entry, above), **Split**, **Group into 1 entry**, and the review of an imported draft — only the pre-fill differs per entry point.

**Posting gate:** a transaction cannot leave For review unless **all** of the following hold —
1. Σ debits = Σ credits (balanced).
2. The accounting equation holds, per entity (Assets = Liabilities + Equity).
3. The entry date matches the bank date — or, for a date mismatch, the Cash-in-Transit clearing rule applies.
4. The posted draft links to exactly one journal entry. Several drafts may share that entry: a group, or a same-date matched transfer.
5. Every securities line has its lot write and a security with an asset class. A trade in an unmapped security therefore stays in For review.

Any gate failure keeps the item in For review — there is no partial post and no silent failure. Post removes the row from For review once the gate passes.

**Posted is transaction-scoped: every posted transaction is a row and carries its entry's Journal ID; an entry built from several transactions appears as several rows with one ID; the GL Journal entries card is the entry-grained view.** Each row mirrors For review's: the bank transaction as imported, its payee, source line and signed amount, under the Journal ID. A group and a same-date matched transfer each show one row per transaction with one ID; the rows sit together, because an entry has one date and same-date rows order by Journal ID. A status-column line names the shape (`grouped — 1 entry`, `matched transfer — 1 entry`). A split stays one row, with Category reading `Split` over its categories. A transfer whose legs land on different dates is two entries through Cash in Transit, so its rows carry two IDs. **Correct entry** on any row of a multi-row entry corrects that one entry, and every row of it then carries the corrected entry's ID and the `Corrected` badge. A reversal is part of the correction its Corrected row rolls up, so it is a Journal entries row and not a Posted row; an opening balance is a Posted row (§ Journal entries by hand). The Posted badge counts rows; the Journal entries card counts entries, and the two numbers differ by design. The filter trigger right-aligns its popover at the row's end.

**Manual entries are Posted rows.** On All Transactions, an entry from the New journal entry modal is one row with its own Journal ID, however many legs it has, and its Amount is the entry's sum of debits, unsigned, because it has no bank sign. With one account selected it is one row for the leg on that account, signed like a bank row: a debit to a cash account reads +. It cannot exist outside a compliant journal entry, so it takes the same rules as every other row, Correct entry included. Its source line reads "Manual journal entry" with `pen-line` in place of `<account> · <institution> via <provider>`.

**Account filter on Posted: leg-level, one rule for every row.** With one account selected, Posted shows only the rows whose own leg posts a debit or credit to that account; All Transactions shows everything. An imported row's own leg is its transaction's cash leg, so a transfer shows only that account's row and its counterpart row does not appear, whether the transfer is one entry or two. A manual entry with a leg on the selected account shows as one row for that leg. A manual entry with no custodial leg, such as an accrual, shows only on All Transactions. The source line is omitted where it would repeat the trigger; a Manual journal entry line stays.

**Row Date is the transaction date.** Date on Posted and on the Journal entries card is the date the user entered on the entry, never the time it was logged. The New journal entry modal's Date field is that date, so a backdated entry sorts by it on both lists, while its Journal ID still orders by posting. The audit trail (actor, logged-at) lives in the Journal ID popover and the GL entry view, not in the list.

**Possible-duplicate warning.** Adjust balance is the one way a hand line reaches a linked account (§ Entries on linked accounts), so it is where the check runs. While the dialog is open, its linked leg is compared with imported transactions on the same account that are For review or Posted: a candidate has the same amount and direction and a date within one day of the entry's Date, either side; the window is fixed, with no setting. A candidate shows a caution-tier warning (`.je-dup-warning`, `--warning`, `triangle-alert`) in the sticky footer, above the actions, naming it: "Looks like **Sep 12 · Stripe Payout +$1,500.00** on Primary Checking, For review. An entry by hand and the import would count the same money twice." The nearest date is named, and a For review candidate wins a tie. The check reruns as Date, direction or amount change, and the warning clears when nothing matches.

- **Match to that transaction instead** is the default action. It discards the adjustment and opens that row's review dialog. For a Posted candidate the action reads **Open that entry** and opens its Journal ID popover, as there is no review left to fill.
- **Post anyway** takes the post button's place, so Enter cannot slip past the warning. It posts the adjustment like any other. Nothing is kept on its row: the warning is advice in the dialog, and nothing on the server refuses a duplicate.

New journal entry, Correct entry, Split and Group do not check: none of them can put a line on a linked account.

**Mirror on For review.** The same rule and window run on For review: an imported transaction that matches a posted adjustment, whichever arrived first, shows a caution line on its row: "Looks like adjustment JE-000246 · Sep 11 · +$1,500.00". The Journal ID opens that entry's popover. An adjustment already linked to an import is no longer a candidate. The review dialog shows the same line with the adjustment's reason. To keep one of the two, the manager opens the adjustment's popover from the line and uses Correct entry; Post keeps both.

**Journal entry popover.** Clicking a Journal ID on Posted opens a `Popover` anchored to the ID, not a navigation, so an entry can be read without leaving the list. Header line: Journal ID with copy (always visible here), transaction date, actor, "logged <timestamp>", status badge. Body: every leg, in `.trail-row` markup with its side and its account's full path, then the correction trail if any: the original and its reversal, since the entry's own legs are already above. Footer: **Correct entry** on a manual journal entry, an opening balance, a reconciliation adjustment or a corrected entry. An imported entry's popover has no footer. The popover has no General Ledger link. It is non-modal: an outside click or Esc dismisses it and focus returns to the ID. A long trail scrolls inside the popover and the footer stays visible. The popover is where Posted shows the actor and the logged time, as the list has neither. **View correction** on a Corrected row is a separate control: it expands the trail in place. The account register keeps its ID as a link (see Journal ID links).

**Cross-entity transfers.** A transfer between two entities the user manages posts one entry per entity, and the draft carries one choice, shown as two option cards (`RadioGroup`) above a preview with one block per entity. **Contribution / distribution** is preselected. **Due-to / due-from** is the alternative. Each card says in plain language what it does to both balance sheets, and the due-to / due-from card says repayment is expected:

- *Contribution / distribution:* "The money has moved for good, and nobody owes anybody. <Sender> records a distribution: its cash and its equity each fall by <amount>. <Receiver> records a contribution: its cash and its equity each rise by <amount>."
- *Due-to / due-from:* "This is a loan, and repayment is expected. <Sender> swaps <amount> of cash for money it is owed, so its total assets and equity stay the same. <Receiver> gains <amount> of cash and owes the same amount, so its equity stays the same. Both balances stay open until it is repaid."

The preview's legs follow the choice, and each entity's cash leg stays locked. Pairing and posting need Manager on both entities; without it the row offers no Post and says which entity needs a Manager. A later change of mind is a Correct entry. Transfers inside one entity are unchanged and carry no choice.

**Trade drafts.** A brokerage draft splits by nature before posting: one locked cash leg, then one line per security under its nature account (`Assets › Marketable securities › Schwab brokerage`), each with a note naming the security, quantity and lot action. The line's class comes from the security's mapping, so it is not editable on the row; changing it means changing the mapping. A trade in a security with **no mapping** stays in For review with a caution line ("ARKK has no asset class yet, so this trade cannot post."), Post disabled, and a **Map security** form in its review dialog (Asset class: the four fixed classes; Sub-category). Mapping is per security, so it clears every waiting trade in that security at once and removes it from Allocation's unmapped gap. Allocation's gap row and the known-delta badge on Custodial Accounts both link to this row.

**"show N" selector:** each of the three tabs (Exceptions, For review, Posted) has its own limit selector — a user with a large Posted history isn't forced to render all of it; Posted is paged, Exceptions and For review show their full (usually small) count by default.

**Permissions:** New journal entry, Sync, Split, Group into 1 entry, Post, Post N entries, Save draft, rule creation and removal, Map security, the transfer treatment choice and the rule auto-post opt-in are Manager/Owner actions — a Viewer sees none of these affordances anywhere on this screen (SECURITY §4.2.1 matrix, ARCH §2.4 permissions table).

### Reviewing and posting imported drafts

Drawn in `styled-screens/import-review.html`, every state at desktop and at phone width (760px and below). An imported bank transaction is a **draft**: a proposed journal entry that waits on **For review** until a manager or owner **posts** it to the ledger. Nothing on this page posts without a person pressing Post.

**Typography of the texts.** On screen, every apostrophe in this section's texts is typographic (’, U+2019) and every quotation mark that is part of a text is typographic (“ ” around a payee or rule name, U+201C and U+201D). This section writes them straight (' and ") for ease of editing; the straight quotation marks that open and close a quoted text are not part of it. A test comparing on-screen words uses the typographic characters, as the drawings do.

**Tabs.** Transactions shows **For review** and **Posted**, each with its count badge, For review first and open by default. "For review" is the bookkeeping-software name for this inbox (QuickBooks uses it); "pending" is avoided because a bank uses it for a charge that has not settled. The card's line under the tabs is the gloss: "Imported bank transactions wait here as drafts until a manager or owner posts them to the ledger. Each is posted to a category: an income or expense account in the General Ledger."

**The draft row.** One row per bank transaction, newest bank date first; within a date, in the order imported, then by payee and amount. Saving a draft never moves its row. Left to right: a checkbox (managers and owners), the bank date and payee over the source line (`landmark` + "Primary Checking · Bank Y via Plaid"), the offsetting line, the signed amount, then the actions. The offsetting line is its side tag ("DR" / "CR") and the account's path, with one line under it:
- filled by a rule: `zap` + "Rule: Blue Bottle Coffee";
- filled by the bank's category, mapped by the entity (§ Categories and tax treatments): `tag` + "Suggested by the bank's category";
- under a filled category, its tax treatment in muted 11px ink ("Not deductible"), between the path and the source line;
- saved with a changed account: `pencil` + "Changed from rule (Expenses) · Use rule's account" (the link puts the rule's choice back, for managers and owners);
- no suggestion and nothing saved: "No category yet" in italic ink, with why: "No suggestion: no rule for this payee, and the bank's category isn't mapped yet." or "No suggestion: no rule for this payee, and the bank sent no category." (a viewer sees the same). It is work to do, not an error, and carries no warning colour.
- a row that can't be posted, in place of the rule line, in muted ink, with Review only: "$0.00 from the bank, so it can't be posted."; "Primary Checking isn't linked to an account in Family Trust's books yet, so it can't be posted." (`unmapped_account`); "Visa — Bank Y has no liability account in Family Trust's books, so it can't be posted." (`card_account_missing`); "From a crypto exchange, so it can't be posted here." ("…a tax authority account…"; `unsupported_account`); "Only US dollars can be posted; this is in EUR."; or, where the reason is not known, "Can't be posted yet."

**Row actions.** **Review** (outline) opens the review dialog. A row that already passes every check with one line of the manager's (a rule or a saved one-line draft supplies the account) also offers **Post** (filled), which posts that row as one entry without opening the dialog; its accessible name says what it posts: "Post Sep 12 · Office Supply Co., −$84.20 to Expenses". A row that needs an account, a saved split and a $0.00 transaction offer Review only. A viewer gets **View** in place of Review, and no Post. On a phone the row folds to two lines (date, payee and amount; then the offsetting line), Review becomes a 40px chevron button with the same accessible name, and Post stays a 40px text button beside it.

**Select all.** Above the rows, a checkbox "Select all 6" selects every row loaded on the page; it is indeterminate while some are selected.

**How many rows load.** For review loads at most 500 rows, newest bank date first, so select all covers at most 500. With more waiting, a muted line sits above select all: "Showing the first 500 of 640 waiting. The rest appear here as these are posted." Posted shows the latest 100, with "Showing the latest 100 of 231." under the last row. Neither tab has a paging control.

**A rule** fills in the offsetting account for transactions from one payee, the bank-rule pattern of QuickBooks and Xero. It only pre-fills, for viewers and managers alike; the draft still waits for a person to post it. A rule is named by its payee and matches that payee exactly, as the bank names it. Its stored pattern is lower-cased, and the screen shows that pattern as stored, in quotes, never re-capitalised: "Rule: “blue bottle coffee”", "Filled by the rule for “blue bottle coffee”.", "Remove the rule for “blue bottle coffee”?". The drawings show the payee's own capitals; where the payee of the transaction the rule was made from is available, the screen shows that instead. There is no rules page: a rule is created and removed in the review dialog.

**The review dialog** is the journal-entry modal (§ Transactions workflow), pre-filled from the draft, at 800px (`.confirm-modal` in a `.modal-layer`). Title **Review and post**; the subtitle names the bank date, payee, amount and account, then "Journal ID assigned at posting". Top to bottom:
- **Date**, read-only with a `lock` icon: the bank date, "The bank date. Every line posts on it." An imported entry has the bank's date (G3).
- **Memo**, pre-filled with the payee, editable.
- **Lines**, a grid with the columns Account, Line memo, Debit and Credit (below).
- **Under the manager's line**, when the entry has one bank line and one line of the manager's, one of:
  - a rule filled it: `zap` + "Filled by the rule for "Office Supply Co."." and **Remove this rule**;
  - the account was changed on a row a rule filled: `pencil` + "Changed from the rule's account, Expenses, for this transaction only. The rule itself stays as it is." and **Use the rule's account**, then a second line: "To send every "Office Supply Co." transaction to Assets › Suspense instead, remove the rule first, then tick "Always use …" here or on another of its transactions." with **Remove this rule**. A rule is never repointed in place: the tick box appears only on a row no rule filled;
  - no rule filled the row and an account is chosen (including right after its rule was removed): the tick box **Always use Income for "Stripe Payout"**, with "Matches transactions from exactly this payee, as the bank names it, on any of Family Trust's accounts. Other transactions from this payee waiting for review pick it up too, and you can still change any of them." The rule is created when the draft is saved or posted, and the footer hint says so.
- **Under the lines**, when the manager's lines are more than one on a rule-filled row: `pencil` + "Split from the rule's one line (Expenses), for this transaction only. The rule itself stays as it is." and **Use the rule's account**, which puts back the rule's single line. With no rule and more than one line: "A rule fills one account for the whole amount, so "Always use …" is offered only when the entry has one line of yours."
- **Removing a rule** is confirmed in place, never in a second dialog: "**Remove the rule for "Blue Bottle Coffee"?** This transaction and 1 other waiting for review will lose the account it filled in, and each will need one chosen. Posted entries don't change." with **Keep rule** and **Remove rule** (destructive outline). With no other row waiting: "**Remove the rule for "Blue Bottle Coffee"?** This transaction will lose the account it filled in, and will need one chosen. Posted entries don't change."
- **Bank details**, a closed disclosure for every role: the bank's description (the payee in full, as the bank sent it), the bank reference, or "None from the bank" where the bank gave none, and the import time, in the mono face. It has no memo line. The raw bank record itself is shown nowhere.
- **Checks before posting**, with "6 of 6 pass" at the right: one line per check, an icon and words, live as the dialog changes (`aria-live="polite"`); two columns on a wide screen, one on a phone. A passing check is `circle-check` in `--positive`; a failing one is `circle-x` in `--destructive`, takes the full width and carries one sentence saying what to do. Screen readers hear "Passes:" or "Not yet:" first.
- **Footer**, sticky at the dialog's foot: a hint on the left, then **Cancel** (ghost), **Save draft** (outline) and **Post**. Save draft keeps changed lines or memo without posting, balanced or not; it is `aria-disabled` with "Nothing to save yet" until something changes. Post is `aria-disabled` until every check passes, and its description is the hint, first match wins: "Choose a category for line 2 to post." ("…for lines 2 and 4…", "…for lines 2, 4 and 5…"); a line that is not a category line (a transfer's other side) says "Choose an account for line 3 to post."; "Debits and credits must match to post."; "$0.00 from the bank, so it can't be posted." (the row line's words)

**The lines.** Two sets in one grid (`.ml-box`, a `role="table"` with a header row Account, Line memo, Debit, Credit):
- **Bank lines, locked**, first: one per bank transaction in the entry, never merged, each with `lock` + "Line 1", the custodial account's path (shortened to "Assets › … › Bank Y checking" on a wide screen, in full on a phone), the payee as its memo, and its own amount in the Debit column (money in) or the Credit column (money out), all in muted ink. Under them: "From the bank, so it can't be changed." ("…one line per transaction, so they can't be changed." for several). They are never controls.
- **The manager's lines**, numbered on from the bank lines: an account control (postable accounts as paths), a line memo (optional), and a Debit and a Credit field; typing in one empties the other, so a line has one side. Sides may mix: a $3,000.00 paycheck deposit is a bank debit of $3,000.00, an Income credit of $4,000.00 and an Expenses debit of $1,000.00. Each line has a remove button (`x`, "Remove line 3") while there are two or more. **Add line** (ghost, `plus`) adds an empty line under the last.
- **Total and difference**: a dashed rule, "Total" with the debit and credit sums under their columns, then one line, live (`aria-live="polite"`): `circle-check` "Debits equal credits" in `--positive`, or `circle-x` "Difference $100.00: debits are $100.00 short" in `--destructive`.
- **Opening state.** One transaction opens with its saved lines, or else one line of the manager's for the whole amount on the opposite side, its account from the rule or empty. A group opens with each transaction's own lines, in the order of its bank lines: all the saved lines of a saved split, one line from a rule, or one empty line where there is neither. The note under the lines says "Each transaction's own lines to start. Change, remove or add lines; only debits and credits have to match."
- **At least one.** An entry always has at least one line of the manager's: the last one has no remove button.
- **Limits.** At most 50 lines of the manager's per entry; at 50, Add line is `aria-disabled` with "An entry holds at most 50 of your lines." An amount is dollars and cents above $0.00; anything else marks its field invalid with "Enter an amount above $0.00, in dollars and cents."
- **Phone.** The header row hides; each line stacks: its label and remove button, then Account, Line memo, and Debit beside Credit, each with its own small label; a bank line shows its one amount as "Credit $1,200.00". Fields are 40px high.

**The checks and their gates.** The gate numbers are ARCH §3.2a's and are never shown; this table ties each on-screen line to its gate for qa and the architect.

| Gate | Line when it passes | When it fails, in the dialog |
|---|---|---|
| G1 | Debits equal credits | Debits are $100.00 short of credits. Change an amount or add a line. ("Credits are … short" the other way) |
| G2 | Every line has an account in Family Trust's books | Line 2 needs an account. Choose where this $1,500.00 came from. ("went to" for money out; "Lines 2 and 4 need an account." for several) / That account isn't in Family Trust's books. Choose another account. |
| G3 | Dated Sep 12, the bank date (a group: "…the bank date of all 3 transactions"; two: "…the bank date of both transactions") | These transactions are from more than one bank date. Group transactions from one date at a time. |
| G4 | Not posted already | Alex Rivera posted it at 9:52 AM as JE-000217. (a former member reads "Another manager") |
| G5 | Bank line matches the bank: $84.20 out of Bank Y checking (a group: "Bank lines match the bank: 3 transactions out of Bank Y checking") | The bank line no longer matches the bank's amount. Close and open the transaction again. / Unlinked bank account (`unmapped_account`): "Primary Checking isn't linked to an account in Family Trust's books yet. Link it on Custodial Accounts, then post." with the bank line's account cell reading "Not linked yet" in italic. / Unsupported account type (`unsupported_account`): "Transactions from a crypto exchange can't be posted here." ("…from a tax authority account…") / Card with no liability account (`card_account_missing`): "Visa — Bank Y has no liability account in Family Trust's books, so nothing from this card can be posted. Its transactions wait here and nothing is lost. Whoever runs this Polycarpic server can add the account." as the failing check "Bank line has an account to post to", the bank line's account cell reading "No liability account" in italic, Post disabled with "Nothing from this card can be posted until it has a liability account." |
| G6 | You can post in Family Trust (you're a manager) | You can view Family Trust but not post in it. An owner can change your role. |

Only G1 and G2 can fail while the dialog is open: the date and the bank line are locked, the account list holds only the entity's accounts, and only managers and owners open it in its posting form. The others fail when the server checks at commit, as a refusal (below).

**The account list** holds the entity's postable accounts as paths: its categories (§ Categories and tax treatments) and Assets › Suspense. The realized-gains accounts are never offered: lot sales fill them, never an import (ARCH §3.6).

**Saved drafts.** Save draft stores the changed lines and memo of a single transaction for every member who can read drafts, until the row is posted. When the save succeeds, the dialog closes, the list reloads with the row in its saved state, a toast says "Draft saved · Amazon −$42.18" (no action), and focus returns to that row's Review button.
- **One line of the manager's:** the row shows the saved account with its "Changed from rule" line and keeps its row Post; Post selected posts it like a rule-filled row.
- **More than one (a split):** the row reads "Split · 2 lines" in the account column, with no side tag, its total in the amount column, the "Changed from rule" line when a rule filled it, and "A split posts from Review." It has Review and no row Post. Post selected skips it and names it with the rows that need review ("Acme Consulting is a split, which posts from Review."). A split saved out of balance reads "Out of balance by $100.00. Review it to finish." in place of that last line. A viewer's split row has neither line; out of balance, it reads "Out of balance by $100.00." with no instruction.

**Selecting several rows** brings up the bulk bar. Each button names how many entries it makes, and a line under the bar says what each does:
- **Post 3 entries** (filled): "each transaction becomes its own entry." It counts only rows that pass every check with one line of the manager's; the others (no account, a split, $0.00) are named in a caution line under the bar ("**2 need review and will stay in the list:** Stripe Payout needs an account; Acme Consulting is a split, which posts from Review.") and are left in the list. The clauses, joined by semicolons in list order: "<payee> needs an account", "<payee> is a split, which posts from Review", "<payee> is $0.00, which can't be posted", "<payee> is out of balance", "<payee> isn't linked to the books yet" (`unmapped_account`), "<payee> is on a card with no liability account" (`card_account_missing`), "<payee> is from a crypto exchange" or "…a tax authority account" (`unsupported_account`), "<payee> can't be posted yet".
- **Group into 1 entry** (secondary): "all 3 become one entry dated Sep 12; you review it before it posts." It opens the dialog and never posts from the bar.
- **Clear.**

Group into 1 entry is `aria-disabled`, with the reason in a caution line it is described by, when the selection spans more than one bank date ("**These are from two bank dates, Sep 11 and Sep 12.** An entry has one date, so group transactions from one date at a time.") or holds more than 200 transactions ("**A group holds at most 200 transactions, and 240 are selected.** Clear some to group the rest, or post them as separate entries."). Post N entries is unaffected by either.

**The group dialog** is the same dialog with more than one bank line, titled **Group into 1 entry**, subtitle "3 transactions from Sep 12 · Primary Checking". Each grouped transaction is its own locked bank line with its own amount; the manager's lines start as each transaction's own lines (§ The lines) and can be changed, removed, merged by hand or added to. The memo starts as the payee when every grouped transaction has the same one ("Blue Bottle Coffee"), otherwise as "3 transactions, Sep 12" ("<N> transactions, <Mon D>"); the drawing shows it after the manager has typed "Coffee, Sep 12". A group posted with an empty memo gets the same text as its entry description. There is no "Always use …" tick box in a group. The footer has no Save draft, and its hint says "A group posts from here; it isn't saved as a draft." Each grouped bank transaction later shows on Posted as its own row with the entry's one Journal ID.

**Posting many.** The browser sends a long selection in parts of up to 100 rows, one after another. The person sees one bar: "Posting 138 entries… 100 of 138 done" (`role="status"`), the rows it skipped named under it before it starts ("**2 skipped and staying in the list:** Stripe Payout needs an account; Acme Consulting is a split, which posts from Review."), under it "Keep this page open until it finishes. Each transaction posts as its own entry; you get one summary at the end.", and the rows dimmed and inert. No spinner.

**Posting that stops part-way.** The browser stops at the first part the server refuses as a whole (too many requests, a role change, or any other error) and sends nothing after it; it never retries on its own. Rows already posted stay posted, and the rest count as not attempted, stay in the list and stay selected. The result banner says how far it got and why it stopped, then what to do:
- too many requests: "**Posted 100 of 140 entries, JE-000220 to JE-000319. Posting stopped:** too many requests in the last minute. The other 40 were not attempted; they are still here and stay selected. Wait a minute, then post them." (drawn as `#post-many-stopped`);
- a role change: "…**Posting stopped:** you can no longer post in Family Trust. The other 40 were not attempted." with no bulk bar after it;
- any other error: "…**Posting stopped:** the server didn't answer. The other 40 were not attempted; they are still here and stay selected. Try again."
When the first part is the one refused, the banner opens "**Nothing was posted.**" and gives the same reason.

**The result of Post N entries** is a status banner at the top of the list, not a toast, because it can carry reasons a person acts on: "**Posted 3 of 6 selected, JE-000216 to JE-000218.** 3 are still here and stay selected:" then one line per row left, by payee and reason, and **View posted**. The reasons: "changed since you loaded the page. Review it again.", "needs an account.", "a split, so it posts from Review.", "$0.00, so it can't be posted.", "already posted by Alex Rivera as JE-000217." (current members by name; a former member reads "another manager"), "not attempted: posting stopped because your role changed.", for a row the server returns as needing review, that check's own words where it names one ("doesn't balance. Review it to fix the lines.", "needs an account.", "has a bank line that no longer matches the bank. Review it again.", "isn't linked to the books yet.") and otherwise "a check didn't pass. Review it to see which.", and for a row the server failed on, "not posted: something went wrong on our side. Post it again." Every row left, a failed one included, stays selected, so pressing Post again tries the ready ones once more. When nothing posted the banner opens "**Nothing was posted.**" with the same lines. It stays until dismissed or the next post.

**Posting one.** The dialog's Post reads **Posting…**, `aria-disabled`, while the request runs; Cancel, Save draft and every field are disabled and the dialog is `aria-busy`. On success the dialog closes (a row's own Post skips the dialog), the row leaves For review, the counts move, and a toast at the bottom right (full width less 12px on a phone) says "Posted as JE-000216 · Office Supply Co. −$84.20" with **View**, which opens the Posted tab. Focus moves to the next row's Review button.

**A server refusal** keeps the dialog open and posts nothing. A destructive-tier note at the top (`.post-refusal`, `circle-alert`, `role="alert"`) says what happened and that nothing was saved, the failing check turns to `circle-x` with its fix, the fields lock, and the footer offers only **Close**: "**Not posted.** Alex Rivera posted this transaction at 9:52 AM as JE-000217, so it is no longer waiting for review. Nothing from this dialog was saved." Closing reloads the list. A refusal on another gate uses that gate's fix line after "Not posted.". When the server does not answer: "**Not posted.** The server didn't answer, so nothing was saved. Try again." and Post comes back. When it answers with an error the page did not expect: "**Not posted.** Something went wrong on our side, so nothing was saved. Try again, and reload the page if it happens again." (Save draft: "Not saved."; Remove rule: "Not removed."), fields live. A refused row Post shows the same sentence in the toast's place, in the destructive tier, with Review.

**Other refusals** use the same note at the top of the dialog, opening with what did not happen ("Not saved.", "Not posted.", "Not removed."), then why, then what to do; nothing in the request is written (a rule is created only together with its save or post). Where the person can fix it in the dialog, the fields stay live and the buttons come back; where the dialog is out of date, the footer offers only **Close**, which reloads the list.

| When | Text | Then |
|---|---|---|
| Save draft: changed by someone else since it was opened | **Not saved.** This transaction was changed since you opened it, so your changes weren't kept. Close and open it again to see the latest. | Close only |
| Save draft: posted meanwhile | **Not saved.** Alex Rivera posted this transaction at 9:52 AM as JE-000217. | Close only |
| Save draft or Post: memo refused | **Not saved.** A memo can be up to 500 characters with no hidden formatting characters. Edit the memo, then save again. The memo field shows the same line as its error. | Fields live |
| Save draft or Post: the account is not available | **Not saved.** That account isn't available in Family Trust. Choose another account for line 2. | Fields live; line 2's control is marked invalid |
| Rule tick: the entity has 200 rules | **Not saved.** Family Trust has 200 rules, the most it can hold. Untick "Always use …" to save without a rule, or remove a rule from another transaction first. | Fields live |
| Rule tick: a rule for this payee was just made | **Not saved.** Another manager just made a rule for "Stripe Payout". Close and open the transaction again; the rule fills it in. | Close only |
| Rule tick: the payee has nothing to match | **Not saved.** The bank gave this transaction no payee name to match, so it can't have a rule. Untick "Always use …" to save or post without one. | Fields live |
| Remove this rule: the rule changed meanwhile | **Not removed.** The rule for "Blue Bottle Coffee" changed or was removed since you opened this. Close and open the transaction again. | Shown in the confirm block, in place of its question; Close only |
| Post: a line goes to a bank account the entry's transactions don't come from | **Not posted.** Line 3 goes to a bank account this transaction doesn't come from. Choose another account. | Fields live; line 3's control is marked invalid |
| Save draft or Post: more than 50 lines | **Not saved.** An entry holds at most 50 of your lines. Remove some, then try again. | Fields live |
| Post a group: one of its transactions changed or was posted | **Not posted.** Philz Coffee changed since you opened this group, so nothing was posted. Close and select the transactions again. Where the server does not say which: "**Not posted.** A transaction in this group changed since you opened it, so nothing was posted. Close and select the transactions again." | Close only |
| Post: the bank transaction is $0.00 | **Not posted.** The bank sent this transaction as $0.00, and an entry needs an amount, so it can't be posted. | Close only; the row's line reads "$0.00 from the bank, so it can't be posted." and offers Review only, and the dialog's Post stays disabled with the same words as its hint |
| Post: the bank account isn't linked to a ledger account (`unmapped_account`) | **Not posted.** Primary Checking isn't linked to an account in Family Trust's books yet, so nothing was posted. Link it on Custodial Accounts, then try again. | Close only |
| Post: the card has no liability account (`card_account_missing`) | **Not posted.** Visa — Bank Y has no liability account in Family Trust's books, so nothing was posted. Its transactions wait in For review. | Close only |
| Post: the account type has no bank line (`unsupported_account`) | **Not posted.** Transactions from a crypto exchange can't be posted here, so nothing was posted. ("…from a tax authority account…") | Close only |
| Any action: too many requests | **Not saved.** (or Not posted. / Not removed.) Too many requests in the last minute. Wait a minute, then try again. | Fields live; no automatic retry |

Where Post sent the request, "Not saved." reads "Not posted." The texts name who acted only where the server says so (a G4 refusal); a former member reads "Another manager".

**A viewer** sees the list with no checkboxes, no select all, no bulk bar and no Post, **View** in place of Review, and above the rows: `eye` + "You can view drafts in Family Trust. A manager or owner reviews and posts them." View opens the dialog titled **Draft**: the lines grid as text (no fields, no Add line, no remove), the rule or split line without its links, Bank details, the same note, and **Close**. No checks, no Save draft, no Post. Nothing a viewer reads on the list or in the dialog tells them to do what only a manager or owner can: a line that would ("Choose one when you review", "A split posts from Review", "Review it to finish", a link that changes the draft) is dropped or ends at the fact, and the note above the rows says who acts.

**The Posted tab** is read-only: one row per posted bank transaction, newest bank date first; within a date, the newest entry first (highest Journal ID), then by payee and amount, so the rows of one entry stay together, with Date, Payee (and its source line), Account, Posted by, Journal ID and Amount. Account names the account when every one of the manager's lines in the entry uses the same account, however many lines there are (a group or a split all to Expenses reads "Expenses"), and reads "Split · 2 lines" (the number of the manager's lines) when they use more than one account. On For review a saved split still reads "Split · 2 lines" whatever its accounts, because it posts from Review only. The Journal ID is plain text here. Rows of one entry share its Journal ID and sit together, with no rule between them. Managers and owners see the poster's name (current members; a former member reads as such); a viewer sees "A manager". No correcting, reversing or filtering here. On a phone each row stacks: date and Journal ID, payee and amount, account, "Posted by …".

**Loading, empty and caught up.**
- *Loading:* four skeleton rows in the row's own grid and a skeleton dot in each tab badge; the panel is `aria-busy` and announces "Loading drafts".
- *The list didn't load* (For review or Posted, whichever tab is open): the skeleton rows give way to one line in the panel, `circle-alert` in `--destructive` ink, in `role="alert"` so it is announced: "**Couldn't load the transactions waiting for review.** Nothing was changed. Try again." ("…the posted transactions." on Posted), with **Try again** (outline) beside it. A tab badge whose count did not load shows no number. Try again reads the list again: the skeleton comes back (`aria-busy`, "Loading drafts" or "Loading posted transactions") and focus stays on the panel, then moves, once the rows arrive, to select all (a manager), the first row's View (a viewer), or the posted list itself on Posted (`tabindex="-1"`); if it fails again the same line returns with focus on Try again. A failure always shows this line, never a skeleton that stays.
- *No imports yet:* `inbox` in a soft disc, "No imported transactions yet", "When a linked bank account syncs, its transactions arrive here as drafts. You review each one and post it to the ledger.", and **Go to Custodial Accounts**. A viewer gets the heading, "When a linked bank account syncs, its transactions arrive here as drafts. A manager or owner reviews each one and posts it to the ledger.", and no button.
- *All caught up:* `circle-check-big`, "All caught up", "Every imported transaction has been posted. New ones arrive here after the next sync.", the last import time in muted ink, and **View posted transactions**, which opens the Posted tab.

**Keyboard and focus.** Opening the dialog puts focus on line 2's account control, or on Post when every check already passes. Enter posts when Post is enabled; Esc is Cancel, except while posting. After a refusal, focus goes to Close. The page behind the dialog is inert.

---

## Categories and tax treatments

Drawn in `styled-screens/chart-of-accounts.html` (General Ledger › Chart of accounts), `styled-screens/rules.html` (Transactions › Rules, its Bank categories section) and in the categories states of `styled-screens/import-review.html`, every state at desktop and at phone width (760px and below). Flow: `index.html` 5.20. The typography rule of § Reviewing and posting imported drafts applies: this section writes straight quotation marks and apostrophes; the screens use typographic ones.

**Words.** A **category** is an income or expense account. On the General Ledger page it is always called an account, in every button, title, error, menu and toast; the Tax treatment field says once, "An income or expense account is what Transactions calls a category." Transactions and Rules call it a category. A **group** is one of the four top-level numbers. A **tax treatment** is the fixed tag on a category, named by the standard tax term. "The bank's category" is what a provider sends; it is never called a category of the entity's. "Map" is the verb for pointing a bank's category at one of the entity's.

**Where it lives.** Categories are managed on the General Ledger's **Chart of accounts** tab, its landing tab (`/general-ledger?entity=`): the full tree of all five classes, with Add account anywhere in it and an actions menu on each category and each account added by hand (§ Accounts added by hand). The tab shows no balances and no register links; `general-ledger.html` draws the full page with both. Its other two tabs, **Balance sheet map** and **Journal entries**, show a card in place of their content: "**Balance sheet map** Not available yet. Each account's balance is on Custodial Accounts." + **Open Custodial Accounts**; "**Journal entries** Not available yet. Every posted entry is on Transactions, in the Posted tab, with its Journal ID." + **Open Posted**. Bank categories is the first section of **Transactions › Rules** (`/transactions/rules?entity=`), a page reached from a subnav under the Transactions title: **Transactions** (For review and Posted), **Rules**. Rules holds one section per way a category gets suggested, each with an `h2` and its own line; the payee rule list joins it as the next section.

**The four groups.** Fixed names and numbers, not renamable, never posted to, shaded rows in the list: 4000 Income; 5000 Investment and income-producing expenses; 6000 Deductible personal and itemized expenses; 7000 Non-deductible living expenses. A category with categories under it still takes postings.

**The list.** One table in number order (text order of the number, which is tree order): Number (mono, muted, left-aligned, so 1100 and 1100-001 start at the same edge; depth indents the name, never the number) | Account | Tax treatment (quiet outline badge) | action. A class or group row, the four nature parents (1100 to 1400) and 2100 Credit cards carry **Add account** (ghost, `plus`, accessible name "Add an account under 4000 Income"); a category row and an account added by hand carry the actions menu (`ellipsis` icon button, tooltip "Actions", accessible name "Actions for 7450 Misc."), § Accounts added by hand. A category under a category is indented one step. 4100 Realized gains, short-term and 4200 Realized gains, long-term are kept up by the books from lot sales: they carry a `lock` with "Kept up by the books from your lot sales; it can't be renamed." and no actions menu, and are not offered as a parent. 7990 **Uncategorized expenses** holds what was posted to the single Expenses account before categories existed: no tax treatment (a dash), a `lock` with "Holds expenses posted before the expense accounts existed. Nothing new posts here, and it can't be renamed.", not offered in any picker. A row has the actions menu exactly when it is a category or an account added by hand. Above the groups, the other three classes: 1000 Assets, 2000 Liabilities, 3000 Equity as shaded rows like a group's, then their accounts with no tax treatment: the system's own (the nature parents, Credit cards, Cash in Transit, Suspense, Opening Balance Equity) in muted ink, an account added by hand in regular ink with its actions menu; a custodial sub-account (1100-001) is indented and carries its custodial account's name as an outline badge with `landmark`. Page line: "Every account in <entity>'s books, in number order. A manager or owner adds an account anywhere in it. Each income and expense account carries a tax treatment; a bank, brokerage or card account also has a card on Custodial Accounts." (Custodial Accounts a link) with **Add account** (filled) beside it.
- Empty (an entity type with no template: bare groups): the class accounts with no custodial sub-account, then the groups. Page line: "Every account in <entity>'s books, in number order. A manager or owner adds an account anywhere in it. Its income and expense accounts, which transactions are sorted into, start empty: add them under the four groups." Under each group: "No accounts yet. Add one to sort transactions into it." (viewer: "No accounts yet. A manager or owner adds them.").
- Viewer: no buttons and no actions menus; an inactive account still shows its Inactive badge; note "You can view <entity>'s chart of accounts. A manager or owner adds and changes its accounts."
- Loading: skeleton rows in the table's shape, `aria-busy`, "Loading accounts" for screen readers.
- Under the table, a disclosure **What each tax treatment means**: "Each income and expense account carries one tax treatment, chosen from the list for its group. It says how a tax return treats the money, and Tax reads it to estimate what you owe." then the table below, by group.
- Phone: number and name on one line, the treatment under the name, the action at the right; "Add account" on a row becomes its `plus` icon with the same accessible name; the actions menu opens under its button, right-aligned.

**Tax treatments.** One per kind the tax calculation treats differently; the list grows only with a release. No form or line numbers.

| Group | Tax treatment (on screen) | Gloss (on screen) |
|---|---|---|
| 4000 Income | Ordinary income | Taxed at your regular income tax rates: wages, self-employment income, rent received and most other income. |
| 4000 Income | Taxable interest | Interest from bank accounts, CDs, and Treasury and corporate bonds. |
| 4000 Income | Tax-exempt interest | Interest from municipal bonds. Reported on the return, but not taxed federally. |
| 4000 Income | Ordinary dividends | Dividends taxed at your regular rates, also called non-qualified dividends. |
| 4000 Income | Qualified dividends | Dividends that meet the holding-period rules, taxed at the lower long-term capital gain rates. |
| 4000 Income | Short-term capital gain or loss | From selling an asset held one year or less. Taxed at your regular rates. |
| 4000 Income | Long-term capital gain or loss | From selling an asset held more than one year. Taxed at the lower capital gain rates. |
| 4000 Income | Section 1256 contracts (60/40) | Regulated futures and broad-based index options, valued at market at year end: 60% is taxed as long-term and 40% as short-term, however long they were held. |
| 4000 Income | Bond discount accretion | The part of a bond's discount, original issue or market discount, that counts as interest this year. |
| 4000 Income | Bond premium amortization | The part of the premium paid above a taxable bond's face value that is used up this year. It reduces the bond's taxable interest. |
| 4000 Income | Not taxable | Money in that isn't income for tax: gifts and inheritances received, loan proceeds, a federal tax refund. |
| 5000 Investment and income-producing expenses | Investment interest expense | Interest on money borrowed to buy investments, such as margin interest. Deductible up to your net investment income if you itemize. |
| 5000 Investment and income-producing expenses | Investment expenses | Advisory, management and custody fees and other costs of earning investment income. Whether they are deductible depends on the tax year. |
| 5000 Investment and income-producing expenses | Rental expenses | Costs of a rental property: repairs, insurance, management, and its property tax and mortgage interest. They offset the rent it earns. |
| 5000 Investment and income-producing expenses | Business expenses | Ordinary and necessary costs of a business you run yourself. They offset its income. |
| 6000 Deductible personal and itemized expenses | Charitable contributions | Gifts to qualified charities. Deductible if you itemize, within limits. |
| 6000 Deductible personal and itemized expenses | Home mortgage interest | Interest on a loan secured by your main or second home. Deductible if you itemize, within limits. |
| 6000 Deductible personal and itemized expenses | State and local taxes (SALT) | Property tax on your home and other state and local taxes you pay. Deductible if you itemize, up to a yearly cap. |
| 6000 Deductible personal and itemized expenses | Medical and dental expenses | Care, prescriptions and health insurance you pay for yourself. Deductible if you itemize, above a share of your income. |
| 7000 Non-deductible living expenses | Not deductible | Everyday living costs. They never reduce your tax. |

**Add an account under an income or expense account** (dialog, 640px; § Accounts added by hand for the rest of the chart). Opened from an income or expense row, or with an income or expense account chosen as Under. Title "Add an account"; under it "In <entity>'s books. Every member sees it." No held-at question: a category is never held at an institution.
- **Name.** Required, 1 to 120 characters; a different case of a sibling's name counts as the same name. Refusals as field errors under Name: empty, "Enter a name for the account."; too long, "Use 120 characters or fewer."; control or hidden direction characters (`bad_name`), "Use letters, numbers, spaces and punctuation only. This name has a hidden character in it."; taken (`duplicate`), "<number> <name> is already under <parent number> <parent name>. Choose another name." No `maxlength`; the server's limit comes back as the field error.
- **Under.** The account picker (§ Accounts added by hand), by number; it starts on the row whose Add account was pressed. Help: "Where it sits in the chart. It takes its class from the account it's under." No match: "Nothing matches "<text>". Search by an account's name."
- **Tax treatment.** Under the label, in muted ink: "An income or expense account is what Transactions calls a category." Then a note with `lock`: "**Can't be changed once added.** The name can. If it turns out wrong, add a new account with the right treatment and use that from then on; past transactions move with Correct entry on Transactions." Then "The treatments that fit <group number> <group name>." and one radio card per treatment of the group (name + gloss). Under a category, its parent's treatment is chosen to start ("Its parent's is chosen to start."). A group with one treatment (7000) shows it as text with "The only treatment for 7000 Non-deductible living expenses." With none chosen, Add account is disabled and the footer says "Choose a tax treatment to add it."
- **Number.** Read-only line: "Given when you add it: the next free number under <parent number>." The user never types a number. Directly under a group it is the next multiple of 50 (7650 after 7600); under one of those, the next number after its last child (7271 after 7270); deeper, or when a block is full, the parent's number plus a suffix (7255-001).
- **Other refusals,** shown above the footer as "**Not added.** …" with the dialog kept open: `range_full`, "<parent number> <parent name> has no numbers left. Add the account under one of its accounts instead."; `bad_parent`, "That place can't hold an account. Choose another."; `bad_tag`, "That tax treatment doesn't fit <group number> <group name>. Choose one from the list."
- Footer: Cancel, **Add account**; while saving "Adding…" disabled. Success closes the dialog, marks the new row (positive tint, until the next change) and toasts "Added <number> <name> under <parent name>" ("Added 7271 Meal delivery under Food, Dining, & Alcohol").
- Refused by the server (role changed): the dialog stays open with "**Not added.** You're no longer a manager in <entity>, so nothing was saved. An owner can tell you why." and Close only.

**Rename account** (dialog, 560px). Name field, with "The new name shows everywhere this account does, posted entries included."; then read-only Number, Under and "Tax treatment: <name> · can't be changed". Footer: Cancel, **Save name**. Errors as Add's Name.

**Bank categories.** Section line: "Banks send their own category with many transactions. Map a bank's category to one of <entity>'s categories, and For review suggests that category for its transactions, naming the bank's category as the source. A rule for the payee comes first. A category is an income or expense account in the General Ledger." <entity> is the entity's name as the entity selector shows it, without its type. Table: **The bank's category** (exactly as the bank sends it, in the provider's own form, such as "FOOD_AND_DRINK_GROCERIES"; the page shows no display label for a provider's code; with "from <provider name>" under it: the provider's display name as Custodial Accounts › Connections shows it, "from Plaid", "from Fake source"; never its key) | **In For review** ("3 waiting", a link to For review; "None waiting") | **Suggest this category** (the category picker; "Not mapped" when none; the list opens with "Not mapped: suggest nothing"). Rows are in the bank category's alphabetical order, since they are not accounts. A choice saves on change and shows "Saved" with `check` beside the picker. If someone else mapped, remapped or cleared that row after the page loaded (`stale`), the row shows their choice, "Not mapped" if they cleared it, with `info` and, in muted ink, "Changed by someone else a moment ago; this is theirs. Choose again to replace it." At 500 mappings: "<entity> has 500 mappings, the most it can hold. Set one you no longer need to Not mapped first." Only a category that can be posted to is offered. If the server refuses the account as not a category that takes postings (`bad_account`: a group, a class, 7990 or an account outside the categories, none of which the picker offers), the picker goes back to what is saved, the list is read again, and a line under it in destructive ink says "Not saved. <number> <name> can't be used as a category, so this row still suggests nothing. Choose another category." ("…still suggests <number> <name>…" when the row was mapped before). Any other failure leaves the picker on what is saved and shows a line under it in destructive ink: the server didn't answer, "Not saved. The server didn't answer, so this row still suggests nothing. Choose again to retry."; an error the page did not expect, "Not saved. Something went wrong on our side, so this row still suggests nothing. Choose again, and reload the page if it happens again." ("…still suggests <number> <name>…" when the row was mapped before). Under the table: "A change applies to transactions waiting in For review that have no rule and no account you chose, and to every import after it. Posted transactions keep their category." Viewer: the mapped category as text, "Not mapped" muted, and "You can view how <entity> maps the bank's categories. A manager or owner changes it." Empty: "**No bank categories yet** They appear here once an import brings in a transaction the bank has categorized. Connections are on Custodial Accounts › Connections." Phone: each row stacks name, count and picker.

**The category picker.** One searchable combobox wherever a category is chosen: the review dialog's line 2 (placeholder "Choose a category…"), Under, and each Bank categories row. A search field ("Search by name") over a listbox; each option shows the check when chosen, the number (mono, muted, left-aligned in a fixed-width column so the names line up), the name, its group path in muted ink, and its tax treatment. Typing matches any word of the name, case-insensitive; results stay in number order. Line 2 also lists the entity's other postable accounts (Suspense, a transfer's accounts) by their own numbers, with no treatment. The Under picker lists every account that can hold another (§ Accounts added by hand). Keyboard: arrow keys move, Enter chooses, Esc closes and returns focus to the button.

**The suggestion in the review dialog.** Under line 2, in the line's note row:
- from a rule: as § Reviewing and posting imported drafts;
- from the bank's category: `tag` + "**Suggested by the bank's category.** Bank Y calls this "FOOD_AND_DRINK_GROCERIES", which <entity> maps to 7255 Groceries." + **Change the mapping** (managers and owners; to Bank categories), then "Tax treatment: Not deductible", then the rule tick ("Always use Groceries for "Whole Foods Market"", help "A rule for this payee, on any of <entity>'s accounts. It comes before the bank's category.");
- none: `tag` + "**No suggestion.** No rule matches this payee, and Bank Y's category for it, "GENERAL_MERCHANDISE_SUPERSTORES", isn't mapped to one of <entity>'s categories." + **Map it on Bank categories**; or "No suggestion. No rule matches this payee, and the bank sent no category." The accounts check (G2) then says, as its detail, "Line 2 needs a category. Choose what this $61.08 was for." With more than one line, or in a group, it names the lines by their numbers in the dialog: one line, "Line 3 needs a category. Choose what its $24.10 was for."; two, "Lines 3 and 4 need a category. Choose what each was for."; three or more, "Lines 2, 3 and 5 need a category. Choose what each was for." Post stays off until every line has one.
- after a category is chosen by hand: "Tax treatment: <name>" and the rule tick.
A row filled by the bank's category offers Post on the row like a rule-filled one: the mapping is the entity's own choice, and the source is named. If the mapping, a rule or the category changed since the page loaded, the server posts nothing (`changed`) and the toast's place shows, in the destructive tier with **Review**: "**Not posted.** Whole Foods Market changed since you loaded the page, so nothing was posted. Review it again." (`import-review.html#row-post-changed`); Post selected names the row with "changed since you loaded the page. Review it again." as for a rule-filled row.

**Posted.** The column is **Category**: the path, and under it the tax treatment in muted 11px ink. A split shows "Split · 2 lines" with its lines' treatments joined by " · ". An account that is not a category (Suspense, a transfer's other account) shows its path alone. The Journal ID popover adds "<number> · <tax treatment>" under each category leg.

**A card with no liability account** (`card_account_missing`; a tax authority or crypto exchange stays `unsupported_account`). A card's bank line posts to the card's liability account. A card that has none can't post: the row says "Visa — Bank Y has no liability account in <entity>'s books, so it can't be posted." with Review only; the dialog's failing check is "Bank line has an account to post to" with "Visa — Bank Y has no liability account in <entity>'s books, so nothing from this card can be posted. Its transactions wait here and nothing is lost. Whoever runs this Polycarpic server can add the account."; Post is disabled with "Nothing from this card can be posted until it has a liability account."; Save draft stays.

## Accounts added by hand

Drawn in `styled-screens/chart-of-accounts.html` (General Ledger › Chart of accounts), every state at desktop and at phone width. Flow: `index.html` 5.20. A manager or owner adds an account anywhere in the chart, in any class; a feed is never required. The typography rule of § Categories and tax treatments applies.

**Words.** **Add account** is the one control, wherever it sits. An account **held at a bank, brokerage or card issuer** is a custodial account; the word "custodial" shows only in that dialog's title, as on Custodial Accounts. **Inactive** is the accounting term for an account closed to new entries that keeps its history; its gloss is in the confirmation and in the badge's tooltip. **Remove** takes out an account nothing has used; it is never "delete" or "archive". **Entries** are posted journal entries.

**Where Add account is.** The page button; each class row (1000, 2000, 3000) and group row (4000 to 7000); the four nature parents (1100 to 1400) and 2100 Credit cards; and "Add account under it" in the actions menu of each category and each account added by hand. Not under a custodial sub-account (its custodial account owns it), an inactive account, or an account the system posts to by its role: 1500 Cash in Transit, 1900 Suspense, 3100 Opening Balance Equity, 4100, 4200 and 7990.

**The held-at question.** The first field of **Add an account** (dialog, 640px; title "Add an account"; under it "In <entity>'s books. Every member sees it."), asked when it opens from the page button, 1000 Assets, 2000 Liabilities, one of the nature parents 1100 to 1400, or 2100 Credit cards. From any other row the question is not asked and the answer is No. Label "Is it held at a bank, brokerage or other financial institution?"; two radio cards:
- **Yes** "A checking, savings, brokerage, crypto exchange or credit card account that an institution holds. It gets a card on Custodial Accounts, its type decides where it sits in the chart, and you enter its transactions by hand until a connection's account imports into it."
- **No** "Cash on hand, a crypto wallet you hold yourself, a home, a vehicle, a loan or mortgage, money owed to or by you, equity, or an income or expense account. You choose where it sits. It can't be linked to a connection later."
- Under the cards, a note with `info` that is hard to miss (bordered, the first sentence in bold): "**A loan or mortgage is No, even from a bank or lender.** There is no loan type for a connection to import into. Add it under 2000 Liabilities." Opened from 2000 Liabilities or 2100 Credit cards, a help line comes first: "A card from an issuer is Yes, even if you will enter it by hand."
- What is chosen to start: from the page button, nothing; the footer says "Choose Yes or No to go on." and Continue is disabled. From 1100 Cash and cash equivalents, Yes; No stays available, for cash on hand. From 2100 Credit cards, Yes; No makes a plain liability under Credit cards, such as a store charge account, which can't be linked to a connection later. From 1000, 2000, 1200, 1300 and 1400, No. From 1400 a help line comes first: "A crypto wallet you hold yourself is No; an exchange such as Coinbase is Yes." Held yourself, it sits under 1400 and counts in Allocation as Alternative investment assets, as cash on hand does under Cash.

**Yes.** Under the cards: "Next: its name, institution, type and last 4. Polycarpic places its accounts in the chart." Footer: Cancel, **Continue**. Continue replaces the dialog with **New custodial account**: the same component, fields, R-41 warning, refusals and route as Custodial Accounts' (§ Custodial Accounts: lots & provider setup, `custodial-accounts.html#create`). The account type places it, not the row. Account type offers only the types that sit where it was opened: from the page, every type but Tax authority (which makes no account in the chart and stays on Custodial Accounts), with the type help "Sets where it sits in the General Ledger. A credit card is money owed."; from 1000 Assets, Checking, Savings, Brokerage and Crypto exchange; from 1100, Checking, Savings and Brokerage; from 1000 or 1100 the type help is "Sets where it sits in the General Ledger."; from 1200 or 1300, Brokerage, with the type help "Only a brokerage from here. Its cash sits under 1100 Cash and cash equivalents, and its securities get their account under 1200 or 1300 when it first holds some."; from 1400, Crypto exchange, with the type help "Only a crypto exchange from here, such as Coinbase. A crypto wallet you hold yourself is No: add it under 1400 Alternative investment assets."; from 2000 Liabilities or 2100, Credit card, with the type help "Only a credit card from here: money owed, under 2100 Credit cards. A loan or a mortgage is added under 2000 Liabilities instead." Opened from the chart, its two lines that name its page say instead:
- subtitle "An account a bank, brokerage or card issuer holds for <entity>. It gets a card on Custodial Accounts and its own accounts here, placed by its type, and a connection's account can import into it.";
- Institution help "The bank, brokerage or card issuer that holds it, for example Bank Y. Custodial Accounts groups accounts by it."
On success the dialog closes, the new sub-account is marked (positive tint, until the next change) and the toast says "Added <name> under <number> <parent name>. Its card is on Custodial Accounts." ("Added Bank Z checking under 1100 Cash and cash equivalents. Its card is on Custodial Accounts."; a brokerage names 1100, where its cash sits). Cancel closes both; nothing is saved.

**No.** Name, Under, a line saying where it counts, Number; with an income or expense account as Under, Tax treatment as § Categories and tax treatments, and no Allocation line.
- **Name.** Required, 1 to 120 characters, unique among the accounts under the same parent only; a different case counts as the same name. The same name under another parent is allowed with no warning: the path shown with every name tells them apart. Refusals under Name: empty, "Enter a name for the account."; too long, hidden characters and taken as § Categories and tax treatments ("<number> <name> is already under <parent number> <parent name>. Choose another name.").
- **Under.** The account picker: every account that can hold another, by number. It lists the class and group rows, the nature parents, 2100 Credit cards, the categories and the accounts added by hand; never a custodial sub-account, an inactive account or one the system posts to by its role. Each option shows the number, the name and its path in muted ink: the names of the accounts above it joined by " › " ("Assets › Cash and cash equivalents"); a category also shows its tax treatment. It starts on the row whose Add account was pressed. From the page button it starts empty, with "Choose where it goes…" and the footer hint "Choose where it goes to add it." Search field "Search by name", list label "Search accounts"; no match, "Nothing matches "<text>". Search by an account's name." Help: "Where it sits in the chart. It takes its class from the account it's under."
- **Where it counts.** A muted line with `info`, under Under, by the class and place of the account chosen:
  - under 1100, 1200, 1300 or 1400, or an account below one of them: "Counts in Allocation as <nature parent name>." ("Counts in Allocation as Cash and cash equivalents.");
  - any other asset: "Outside Allocation, which shows cash and investments only. A home, a vehicle or money owed to you goes here.";
  - a liability: "Money owed: a loan, a mortgage or a bill to pay.";
  - equity: "The owners' stake: what they put in and take out."
- **Number.** "Given when you add it: the next free number under <parent number>. It starts at a zero balance." The user never types a number.
- Footer: Cancel, **Add account**; while saving "Adding…" disabled. Success closes the dialog, marks the new row and toasts "Added <number> <name> under <parent name>" ("Added 1100-004 Cash in the safe under Cash and cash equivalents").
- Other refusals, above the footer as "**Not added.** …" with the dialog kept open: `bad_tag` as § Categories and tax treatments; `range_full`, "<parent number> <parent name> has no numbers left. Add the account under one of its accounts instead."; `bad_parent`, "That place can't hold an account. Choose another."; the role changed, as § Categories and tax treatments, with Close only.

**The actions menu.** On each category and each account added by hand; a menu (`more-menu`, 288px, right-aligned under its button). On an account that takes postings it opens with `notebook-pen` **New journal entry on this account** and, on an asset or liability, `flag` **Set opening balance**, then a divider (§ Journal entries by hand). Then, in order:
1. `plus` **Add account under it** (not on an inactive account);
2. `pencil` **Rename**: **Rename account** (dialog, 560px). For a category, as § Categories and tax treatments, with its tax treatment read-only; for an account added by hand: Name, with "The new name shows everywhere this account does, posted entries included."; read-only Number and Under; Cancel, **Save name**; errors as Add's Name. If the server says it can't be renamed (`not_editable`): "**Not renamed.** This account is kept by the books or belongs to a custodial account, so it can't be renamed here.";
3. a divider;
4. `archive` **Make inactive**, or on an inactive account `archive-restore` **Make active**;
5. `trash` **Remove**, in destructive ink.
An action the account can't take stays listed, `aria-disabled`, in muted ink, with its reason under it in 12px (its `aria-describedby`). The server says which actions each row can take; the page picks the reason from the rows under it:
- Remove, with accounts under it: "Accounts sit under it. Remove them first."
- Remove, otherwise: "It has been used: by entries, a transaction in For review, a rule or a bank's category. Make it inactive instead." (on an inactive account: "It has been used, so it stays in the books.")
- Make inactive, with an active account under it: "Accounts under it are active. Make them inactive first."
- Make inactive, otherwise (an asset, liability or equity account holding a balance): "It holds a balance. It can be made inactive at zero."
An income or expense account with no active account under it can always be made inactive.

**Remove** (dialog, 480px). Title "Remove <number> <name>?"; "Nothing has used it. Removing it takes it out of the chart for good; to put it back, add it again." Footer: Cancel, **Remove** (destructive); while removing "Removing…" disabled. Success: the row goes and the toast says "Removed <number> <name>". If the server refuses, nothing is removed, the dialog shows the destructive result box with Close only, and the page then reads the chart again:
- used after the page loaded (`in_use`): "**Not removed** <number> <name> was used after this page loaded, by an entry, a transaction in For review, a rule or a bank's category. An account that has been used stays in the books; you can make it inactive instead.";
- an account added under it (`has_children`): "**Not removed** An account was added under <number> <name> after this page loaded. Remove that account first.";
- `not_editable`: "**Not removed** This account is kept by the books or belongs to a custodial account, so it can't be removed.";
- role changed: "**Not removed** You're no longer a manager in <entity>, so nothing was changed. An owner can tell you why."

**Make inactive** (dialog, 480px). Title "Make <number> <name> inactive?"; "An inactive account stays in the chart, its register, reports and exports, with its past entries unchanged. It leaves the lists you choose accounts from and takes no new entries. You can make it active again at any time." Then: "A rule or a bank's category that points to it suggests nothing while it is inactive, and a transaction in For review that uses it needs another account before it posts."
Footer: Cancel, **Make inactive**; while saving "Saving…" disabled. Success: the row turns inactive and the toast says "<number> <name> is inactive. It's out of the account lists and takes no new entries." If the server refuses, the dialog shows "**Not made inactive** …" with Close only:
- `has_balance`: "<number> <name> holds a balance now. An asset, liability or equity account can be made inactive only when its balance is zero.";
- `has_children`: "<number> <name> has active accounts under it now. Make them inactive first.";
- `not_editable`: "This account is kept by the books or belongs to a custodial account, so it can't be made inactive.";
- role changed: "You're no longer a manager in <entity>, so nothing was changed. An owner can tell you why."

**Make active.** No confirmation. The toast says "<number> <name> is active again." Refused (role changed): the toast's place shows, in the destructive tier, "**Not changed.** You're no longer a manager in <entity>. An owner can tell you why."

**An inactive account in the chart.** It keeps its place in number order. Its number and name are in muted ink, followed by a muted badge **Inactive** whose tooltip is "Takes no new entries and is left out of the account lists. It stays in reports, its register and exports." A category keeps its tax treatment badge. Viewers see the same row with no menu. It is absent from every picker: Under, the review dialog's account line and Bank categories. A reversal of an old entry can leave an inactive asset, liability or equity account holding a balance; it stays inactive.

**Why a rule or a mapping went quiet.** A rule or a bank's category that points to an inactive account suggests nothing, and each place that would have shown the suggestion says why:
- Bank categories (`rules.html#bank-inactive`): the row keeps showing the account with its Inactive badge, and under the picker, in muted ink, "<number> <name> is inactive, so this suggests nothing. Choose another category, or make it active on the Chart of accounts." (Chart of accounts a link).
- For review: a rule whose account is inactive is dropped before the rules are ranked, so a weaker matching rule, or else the bank's mapping, suggests instead, with no note. Only when neither is left (`import-review.html#suggest-inactive`): in the dialog, the bank's category: "**No suggestion.** No rule matches this payee, and <bank>'s category for it, "<code>", is mapped to <number> <name>, which is inactive, so it suggests nothing." + **Change the mapping** (managers and owners); the rule: "**No suggestion.** The rule for this payee points to <number> <name>, which is inactive, so it suggests nothing. Choose a category for this line." On the row: "No suggestion: the bank's category is mapped to an inactive category." or "No suggestion: the rule for this payee points to an inactive category."
- A saved draft whose line names an account made inactive since keeps it; Post is refused by the accounts check with its existing text, and the line's picker no longer offers that account.

## Journal entries by hand

Drawn in `styled-screens/journal-entry.html`, every state at desktop and at phone width (760px and below). Flow: `index.html` 5.22. A manager or owner posts a balanced journal entry by hand on accounts that take postings, so an account no feed fills (a boat, a loan, cash on hand, a payable) carries a balance; gives one account its opening balance in one step; and corrects a posted entry by adding entries, never by editing one. The typography rule of § Categories and tax treatments applies.

**Words.** Each term is the bookkeeping standard, glossed where the user first meets it:
- **Journal entry**, the standard term for what a person posts by hand, as against an imported transaction, which arrives with one side from the bank. Titles, buttons and menu items are sentence case across the product ("Add an account", "Set opening balance"), so the dialog title, the Transactions button and the menu item read **New journal entry** ("New journal entry on this account" in the menu), and a hand entry's source line on Posted reads "Manual journal entry". **Correct entry** keeps its name: "entry" there already means the journal entry its dialog names by Journal ID. It is offered on manual journal entries, opening balances, and reconciliation adjustments (§ Entries on linked accounts).
- **Normal balance**, the standard term for the side that raises an account: debit (Dr) for assets and expenses, credit (Cr) for liabilities, equity and income. Glossed in the plain-words disclosure and in the tooltip on Dr or Cr. It is written in the line's sentence, never as a badge.
- **Debit** and **credit**, the column names and the words on every line (below). They are not renamed: "money in" and "money out" are wrong for a loan, a boat or an expense, and every statement, register and export the user reads elsewhere says debit and credit.
- **Opening balance** and **Opening Balance Equity**, the names QuickBooks and Xero use for an account's starting balance and the equity account that takes its other side.
- **Correct entry**, the existing action (§ Correcting a posted entry), and **reversal**, the standard term for the entry that cancels the original. "Reverse" is never the name of a button.

**Debit and credit, in plain words.** Three layers, none of which asks the user to know the rule:
1. **What each line does**, under it, in muted 12px. With an account chosen it reads the account's normal balance alone: "Normal balance Dr". With an amount too, the normal balance, a middle dot, then what the line does: "Normal balance Dr · What you own in Cash in the safe goes down by $450.00." "Dr" or "Cr" is in mono, foreground ink, an `abbr` titled "debit: a debit raises it" ("credit: a credit raises it"); it comes from the account's `normalSide`. The sentence after the dot follows the account's class and the line's side:

| Class | Debit | Credit |
|---|---|---|
| Asset | What you own in <name> goes up by <amount>. | What you own in <name> goes down by <amount>. |
| Liability | What you owe on <name> goes down by <amount>. | What you owe on <name> goes up by <amount>. |
| Equity | <name>, part of the owners' stake, goes down by <amount>. | <name>, part of the owners' stake, goes up by <amount>. |
| Income | Income in <name> goes down by <amount>. | Income in <name> goes up by <amount>. |
| Expense | Spending in <name> goes up by <amount>. | Spending in <name> goes down by <amount>. |

   A person who knows only what they meant ("I paid the loan from the safe") reads whether each line says it, and moves the amount to the other column when it doesn't. The four patterns, in full: debit-normal going up "Normal balance Dr · What you own in Sailboat goes up by $500.00."; debit-normal going down "Normal balance Dr · What you own in Cash in the safe goes down by $450.00."; credit-normal going up "Normal balance Cr · What you owe on Car loan goes up by $1,000.00."; credit-normal going down "Normal balance Cr · What you owe on Car loan goes down by $407.50." (expense, income and equity as the table). The normal balance comes first, so a line reads: this account rises on a debit, and this line lowers it.
2. **A closed disclosure** above the lines, `info` + "Debit and credit, in plain words": "Every entry moves an amount between accounts, so each line is a **debit** or a **credit**, and the two sides must add up to the same total." Then two bullets: "**Debit** raises what you own (cash, a boat) and what you spend, and lowers what you owe." and "**Credit** raises what you owe (a loan), what you earn and the owners' stake, and lowers what you own." Then: "Each account carries its **normal balance**, Dr or Cr: the side that raises it. What you own and what you spend are Dr; what you owe, what you earn and the owners' stake are Cr." Then, muted: "Each line says, under it, what it does to its account."
3. **The balance**, live under the lines and in the footer (below), so "the two sides must match" is always in view.

**Where it starts.**
- **Transactions:** **New journal entry** (`btn-default btn-sm`, `plus`) at the right of the For review / Posted tabs, on both tabs, for managers and owners. It opens the dialog with two empty lines.
- **Chart of accounts:** the actions menu of every account that takes postings gains, first, `notebook-pen` **New journal entry on this account** (the dialog opens with that account on line 1) and, on an asset or liability account, `flag` **Set opening balance**; a divider follows, then the menu of § Accounts added by hand. An inactive account's menu offers neither. A custodial cash or card sub-account's menu is its card's (§ Custodial accounts and their feeds); a securities sub-account has none.
- **After Add account:** the "Added …" toast for an asset or a liability carries **Set opening balance** as its action.
- **Correct entry** is the only control in the footer of the Journal ID popover on Posted of an entry posted by hand, an opening balance, and a corrected entry (the live end of a chain). An imported entry offers none, and the popover has no link to the General Ledger until its Journal entries tab exists. An entry has no action that only reverses it: to take a mistaken entry out, a manager corrects it.

**Where it is seen and corrected: Posted.** Posted lists every entry a person posted, not only those built from imported rows: an entry from New journal entry is one row with source line `pen-line` "Manual journal entry", and an opening balance one row with `flag` "Opening balance" and "Opening balance · <account name>" as its payee; each carries its Journal ID, its date, Posted by and the unsigned sum of debits. A correction rolls into one Corrected row carrying the corrected entry's ID; its popover lists the corrected legs, then the original (struck, "Original entry JE-000232 (Sep 14) — reversed") and the reversal ("Reversal of JE-000232: JE-000240 (Sep 14)"). **Posted by** names the poster for a manager or owner, reads "A manager" for a viewer and "A former member" for someone who has left, as for imported rows.

**A viewer sees no post control, and nothing explains its absence.** No New journal entry, no menu item, no Correct entry; a manual entry's row and popover read as any other. Why: SECURITY §4.2.1 gives these actions to managers and owners only, and the rest of Transactions and the chart already hide manager actions from a viewer (§ Transactions workflow, Permissions); a disabled button would teach a viewer nothing they can act on, and the page's role is shown once, by the existing viewer note.

**The New journal entry dialog** is the journal-entry modal (§ Transactions workflow) with no bank line: `.confirm-modal.je-entry`, 800px, the footer sticky. Title **New journal entry**; subtitle "In <entity>'s books · Journal ID assigned at posting". Top to bottom:
- **Date**, a date field, today to start, capped at the person's local today: no later date can be chosen. Help: "The day it happened. Entries list by this date." Empty: "Choose a date."; a later date typed in: "Choose today or an earlier date." Each under the field, on blur and at Post.
- **Description**, required, up to 500 characters, the entry's one memo; it is the Description column on Journal entries and the payee cell on Posted. Empty at Post: "Enter a description."; too long: "Use 500 characters or fewer."; a hidden control or direction character: "Remove the hidden formatting characters." Each under the field; nothing is cut.
- **Lines**: the eyebrow, a count at the right when the entry passes 10 lines ("23 of 50"), the disclosure, then the lines grid of § Reviewing and posting imported drafts (`.ml-box`, header row Account, Line memo, Debit, Credit, sticky while the dialog scrolls) with every line the manager's:
  - **Two lines to start**, both empty, neither removable: an entry has at least two. From 3 lines up, each line has its remove button.
  - **Account**: the account picker (below), placeholder "Choose an account…"; the chosen value reads number + name, and nothing more: the normal balance is in the line's sentence. Each option in the list shows "Dr" or "Cr" as plain text in its tag column (mono 12px, muted, no badge, title "Normal balance: debit"), so the side that raises an account can be read before it is chosen. Neither is ever a line's side, which the Debit and Credit columns show.
  - **Line memo** optional, up to 500 characters; too long: "Use 500 characters or fewer."; a hidden control or direction character: "Remove the hidden formatting characters." Each under the memo field (the line's error row, as an amount's); nothing is cut; **Debit** and **Credit**: typing in one empties the other, so a line has one side. Amounts are US dollars and cents, typed unsigned in the column of their side; there is no currency control and no sign.
  - **Add line** adds an empty line under the last. When the entry is off, the new line starts with the difference on the side that balances it, and no account. At 50 lines Add line is `aria-disabled` with "An entry holds at most 50 lines." beside it.
  - A line's amount that is not dollars and cents above $0.00 marks its field invalid with "Enter an amount above $0.00, in dollars and cents." under the line.
  - **Total and difference** as the review dialog: "Debits equal credits" in `--positive`, or "Difference $10.00: credits are $10.00 short" in `--destructive`; with nothing entered, muted: "Debits and credits must add up to the same total."
- **Footer**: on the left, the **running balance** over the hint: `circle-check` "Balanced · $450.00" (`--positive`), `circle-x` "Off by $10.00" (`--destructive`), or "Debits $0.00 · Credits $0.00" (muted); then **Cancel** (ghost) and **Post entry**. Post entry is `aria-disabled` until the entry can post, described by the hint, first match wins: "Choose a date to post." (empty); "Choose today or an earlier date to post." (later than today); "Enter a description to post."; "Shorten the description to post." (too long or hidden characters); "Choose an account for line 3 to post." ("…for lines 3 and 5…"); "Enter an amount for line 3 to post."; "Fix the amount on line 2 to post."; "Fix the memo on line 2 to post." ("…on lines 2 and 4…"); "Debits and credits must match to post."

**The account picker** is the category picker (§ Categories and tax treatments) over every account that takes postings by hand, by number, each with its path in muted ink, searched by name or number. It never lists an inactive account, an account that holds other accounts the books keep (1100 to 1400, 2100), an account the books post to themselves (1500 Cash in Transit, 3100 Opening Balance Equity, 4100 and 4200 realized gains, which lot sales fill, 3200 Reconciliation adjustments and 7990), a custodial sub-account on the days its feed covers (it is listed with the days it takes by hand, § Custodial accounts and their feeds), or an account under 1200 or 1300, whose securities lines need a lot. 1900 Suspense is listed. The list holds asset, liability, equity, income and expense accounts alike. A line under the list says so: "A bank, brokerage or card account is listed for the days its feed doesn't cover, which each one shows. Not listed: inactive accounts, securities accounts, and accounts the books keep for themselves." A search whose only match is unlisted says why and where to go, in place of "Nothing matches":
- inactive: "Nothing to choose for "childcare". 7460 Childcare is inactive, so it takes no new entries. Make it active on the Chart of accounts to use it." (Chart of accounts a link);
- kept by the books: "Nothing to choose for "opening". 3100 Opening Balance Equity is kept by the books, so it takes no entries by hand. To give an account its starting balance, use Set opening balance in its menu, on the Chart of accounts or, for a bank, brokerage or card account, on its card in Custodial Accounts.";
- Cash in Transit: "Nothing to choose for "transit". 1500 Cash in Transit is kept by the books, so it takes no entries by hand. Its entries come from transfers as they post.";
- the realized-gain accounts: "Nothing to choose for "realized". 4100 Realized gains, short-term and 4200 Realized gains, long-term are filled by lot sales, so they take no entries by hand." (one of them alone: "{number} {name} is filled by lot sales, so it takes no entries by hand.");
- the adjustments account: "Nothing to choose for "reconc". 3200 Reconciliation adjustments is kept by the books, so it takes no entries by hand. It is the usual other side of Adjust balance, on Custodial Accounts.";
- another account kept by the books: "Nothing to choose for "{query}". {number} {name} is kept by the books, so it takes no entries by hand.";
- an account under 1200 or 1300: "Nothing to choose for "{query}". {number} {name} holds securities, whose entries come with their lots, so it takes no entries by hand.";

**Inactive accounts where they still appear.** An inactive account is never offered, but it can still be named, with no badge wherever the text already says it is inactive: on an original's line in Correct entry, the line keeps the account (number and name only) and is marked invalid with "Inactive: it takes no new entries. Choose another account." in place of its sentence; Post correction is disabled with "Choose another account for line 3 to post."; in the picker's "why not listed" text, "7460 Childcare is inactive, so…". On a leg in a Journal ID popover, where no text says it, the leaf is followed by "(inactive)" in muted 12px (`.leg-inactive`), titled as the chart's badge: "Takes no new entries and is left out of the account lists. It stays in reports, its register and exports."

**Phone (760px and below).** The dialog fills the screen (no scrim margin, no radius). The grid stacks as the review dialog's, with one addition so a long entry stays workable: **a finished line folds** to one 44px row, its number, "DR" or "CR", the account's number and name, and the amount, with `chevron-down`; tapping it opens the line in place. A line folds when focus leaves it with an account and an amount; the line being edited, a line with an error and a line with no account or amount stay open. The footer keeps the running balance and Post entry in reach at every scroll position, so a 50-line entry is 49 folded rows and the line in hand. The folded row's accessible name reads the line in full: "Line 3: Credit $450.00, 1100-004 Cash in the safe. Edit".

**Cancel with something entered** is confirmed in place, above the footer, never in a second dialog: "**Discard this entry?** Nothing has been posted. The lines you entered are not kept." with **Keep editing** (outline) and **Discard** (destructive outline). With nothing entered, Cancel closes at once. The X and Esc do what Cancel does.

**Posting.** Post entry reads **Posting…**, `aria-disabled`, while the request runs; Cancel and every field are disabled and the dialog is `aria-busy`. On success the dialog closes, the row appears on Posted marked (positive tint until the next change) and a toast says "Posted as JE-000232 · Car loan payment, September $450.00" with **View**, which opens its Journal ID popover. The row's source line reads `pen-line` "Manual journal entry", its category cell "3 lines" over the accounts' names, and its amount the unsigned sum of debits (§ Transactions workflow, Manual entries are Posted rows).

**Server refusals.** Nothing is saved. The note at the top of the dialog (`.post-refusal`, as § Reviewing and posting imported drafts). The code is the route's; the text is exact:

| Status, code | Text (New journal entry and Correct entry) | Then |
|---|---|---|
| 400 `invalid`, 422 `unbalanced` | **Not posted.** An entry needs 2 to 50 lines whose debits and credits match. Check the lines, then try again. | Fields live. In Set opening balance, 400 takes the unexpected-error text |
| 422 `inactive_account` | **Not posted.** {number} {name} was made inactive after this form opened, so nothing was saved. Choose another account for line {line}. | Fields live; line {line} marked invalid with "Inactive: it takes no new entries. Choose another account." and its picker no longer offering it |
| 422 `not_postable` | **Not posted.** {number} {name} can't take entries by hand, so nothing was saved. Choose another account for line {line}. | Fields live; line {line} marked invalid with "Can't take entries by hand. Choose another account." |
| 422 `future_date` | **Not posted.** The date is after today. Choose today or an earlier date. | Fields live; met only by a page left open past midnight, since the date field is capped at today |
| 403 `forbidden` | **Not posted.** You're no longer a manager in {entity}, so nothing was saved. An owner can tell you why. | Close only; closing reloads the page |
| 404 `not_found` | **Not posted.** {entity} isn't available to you now, so nothing was saved. Close to reload the page. | Close only. The words never say why: a locked entity answers as one the user never held (§ Access & account safety, Locked entities), and the reload shows the locked item if that is the cause |
| 409 `already_corrected` | **Not posted.** {who} corrected {journalId} at {time}, so it can't be corrected again and nothing was saved. Close to see the latest entry. ({who} and {time} from the answer's `by` and `at`; "Another manager" for a former member.) | Close only; closing reloads Posted |
| 409 `already_corrected`, bare answer (no `by` or `at`) | **Not posted.** {journalId} was corrected after this form opened, so it can't be corrected again and nothing was saved. Close to see the latest entry. | Close only; closing reloads Posted |
| 409 `opening_exists` | **Not posted.** {number} {name} got an opening balance from another manager after this opened, {journalId}, so nothing was saved. To change it, use Correct entry on that entry. | Close only |
| 422 `not_correctable`, 500 | **Not posted.** Something went wrong on our side, so nothing was saved. Try again, and reload the page if it happens again. | Post comes back |
| 429 `too_many` | **Not posted.** Too many requests in the last minute. Wait a minute, then try again. | Fields live; no automatic retry |
| No answer | New journal entry: **No answer.** The server didn't answer, so we can't tell whether it was posted. Check Posted before you try again. Set opening balance: **No answer.** The server didn't answer, so we can't tell whether the opening balance was posted. Check Posted before you try again. Correct entry: **No answer.** The server didn't answer, so we can't tell whether the correction was posted. Check Posted before you try again. | Fields stay; the post button comes back; the Posted list behind the dialog reloads. The post button is disabled on first activation, before the request is sent, for Enter as well as a click |

In Set opening balance and Correct opening balance, `inactive_account` and `not_postable` drop the last sentence ("Choose another account…") and are Close only; every other text is as above. Correct opening balance opened on an account made inactive since shows the `inactive_account` text on opening, Close only, with Post correction disabled: the account is fixed, so there is no other to choose.

**Correcting a posted entry.** **Correct entry** opens the same dialog titled **Correct entry**, subtitle "Manual journal entry · <date> · posted by <actor> · Corrects JE-000232", pre-filled with the entry's date, description and lines. Above the fields, an `info` note: "**JE-000232 stays in the books.** A posted entry is never edited. Posting adds two entries, each with its own Journal ID: a reversal that cancels JE-000232 line for line, and this corrected entry in its place. JE-000232 is then marked Reversed, and the entry's history shows all three." Under the lines, "Posting adds", a two-item list: `rotate-ccw` "A reversal of JE-000232, dated <its date>: its lines with debit and credit swapped." and `pen-line` "This corrected entry, dated as above." A line whose account or amount differs from the original carries a `brand-2` dot after its label (title "Changed from JE-000232"; "changed" to a screen reader). The button is **Post correction**, `aria-disabled` until something differs from the original: "Change a line, the date or the description to post a correction." It posts both entries or neither. The reversal's description is "Reversal of JE-000232", the Journal ID and never a key. Success closes the dialog; the row on Posted takes the corrected entry's ID and the Corrected badge, and a toast says "Corrected JE-000232: reversed by JE-000240, replaced by JE-000241" with **View**, which opens its popover. Refused because the entry was corrected meanwhile: `already_corrected` above, drawn as "**Not posted.** Alex Rivera corrected JE-000232 at 9:52 PM, so it can't be corrected again and nothing was saved. Close to see the latest entry." The other refusals are New journal entry's. An entry already reversed, a reversal and an imported entry offer no Correct entry, and no action only reverses an entry: the route takes a reversal with a replacement, never alone.

**Set opening balance** (dialog, 560px, `.conn-dialog.je-opening`). Offered on an asset or liability account that takes postings by hand, a custodial account included (§ Custodial accounts and their feeds); never on equity, whose starting stake is an entry of its own, or on income and expense, which start each year at zero. An account takes one live opening balance: once it has one, its menu lists Set opening balance `aria-disabled` with the reason "It has an opening balance, JE-000198. To change it, use Correct entry on that entry.", and a second sent meanwhile is refused (`opening_exists`). An account that already has entries may still take one. Title "Set opening balance"; subtitle the account's number, name and path ("1000-001 Sailboat · Assets").
- **Balance**, an amount, dollars and cents above $0.00. Help for an asset: "What it was worth on that date. For a home, a vehicle or a boat, what you could sell it for."; for a liability: "What you owed on that date." Invalid: "Enter an amount above $0.00, in dollars and cents." Under the help, live, in the line sentence's form: "Normal balance Dr · What you own in Sailboat starts at **$45,000.00**." For a liability: "Normal balance Cr · What you owe on Car loan starts at **$12,000.00**." While the amount is empty or invalid: "Normal balance Dr" alone.
- **As of**, a date, capped at today as New journal entry's. Help: "The day its balance starts in the books. Entries on it should come after this date." The help is advice; an earlier entry on the account is not refused.
- **This posts one entry**: the two lines, read-only, in `.cl-grid` with their DR/CR tags and paths, the amount filled in as it is typed ("—" while empty). An asset is debited and Opening Balance Equity credited; a liability the other way round.
- Under it, `info`: "**Opening Balance Equity** is the standard account for starting balances. It takes the other side, so the books balance from the first day without a second account to choose."
- Footer: Cancel, **Post opening balance**; while posting "Posting…". Success closes it, marks the account's row and toasts "Opening balance posted as JE-000233 · Sailboat $45,000.00" with **View**, which opens its row on Posted (above). Its description is "Opening balance · {account name}", the name at posting; a later rename does not change it. Refusals are as the table above.

**Correct opening balance.** Correct entry on an opening balance's popover opens the Set opening balance dialog titled **Correct opening balance**, subtitle "Opening balance · {date} · posted by {actor} · Corrects {journalId}". Above the fields, the note of Correct entry with "this corrected opening balance" in place of "this corrected entry". **Account** is read-only (`lock`, number, name and path): the account is fixed; the live line under Balance gives its normal balance. Balance and As of are pre-filled and editable; the read-only lines are headed "The corrected opening balance". **Post correction** is `aria-disabled` until the amount or the date differs: "Change the balance or the date to post a correction." Success: the row on Posted takes the new ID and the Corrected badge, and the toast says "Corrected JE-000233: reversed by JE-000243, replaced by JE-000244" with **View**, which opens its popover.

**Who posted it.** The popover's header line, the Journal entries card's Actor column and the register's block labels name the person who posted a manual entry, an opening balance and each entry of a correction, as for an imported one.

## Entries on linked accounts

Drawn in `styled-screens/linked-entries.html`, every state at desktop and at phone width (760px and below). Flow: `index.html` 5.23. A linked account is a bank, brokerage or card account whose entries come from a feed. A manager or owner plugs a difference between it and the bank with **Adjust balance** and gives it one **opening balance** dated before its imports start. An adjustment carries a required reason. New journal entry lists a linked account only for the days its feed doesn't cover (§ Custodial accounts and their feeds). The typography rule of § Categories and tax treatments and the dialog rules of § Journal entries by hand (posting, refusal note, no-answer text, the synchronous disable of the post button) apply.

**Words.** Each label is glossed with its industry term where the user first meets it:
- **Adjust balance**, the action, and **reconciliation adjustment**, the industry term for what it posts, which the dialog's subtitle and the Posted source line carry. **3200 Reconciliation adjustments**, an equity account beside Opening Balance Equity, is the usual other side; the manager may choose another account instead.
- **Opening balance** and **Opening Balance Equity**, as § Journal entries by hand.
- **Reason**, the field on Adjust balance: why the books need the entry.

**Where it starts.**
- **Custodial Accounts card.** Each card gains an actions menu (`ellipsis` icon button, tooltip "Actions", accessible name "Actions for Primary Checking", right of the badges; a 288px `more-menu` right-aligned under it): `scale` **Adjust balance** and `flag` **Set opening balance**. Set opening balance is listed `aria-disabled` with its reason when it cannot be used: "It has an opening balance, JE-000101. To change it, use Correct entry on that entry.".
- **Chart of accounts.** A linked cash sub-account (1100-001 Bank Y checking) gains the actions menu with the same two items and the same disabled reasons; a linked securities sub-account has none, its lines needing lots.
- **Adjustments by hand**, a details row on any card with one: "2 this year, net −$52.18 · the last on Aug 2, "Interest the feed rounded down."". Why: a feed that keeps drifting shows as a growing count, not one plug at a time.
- A viewer sees no card menu and no Adjust balance; the rows and the popovers read as for anyone else. An entity with no custodial accounts has no card, so neither action shows; the empty state says they appear on each card once it exists.

**Adjust balance** (dialog, 560px, `.conn-dialog.je-opening.je-linked`, the footer sticky). Title **Adjust balance**; subtitle the ledger account's number and name, the custodial account's name, mask and institution, then "a reconciliation adjustment" in italic: "1100-001 Bank Y checking · Primary Checking ··1234, Bank Y · *a reconciliation adjustment*". Top to bottom:
- **Change**, two option cards (`RadioGroup`, `.treatment`, side by side; stacked on a phone), neither chosen on opening: **Decrease the balance** "The books hold more in Bank Y checking than the bank reports." and **Increase the balance** "The books hold less in Bank Y checking than the bank reports." On a card account the words follow what is owed: **Decrease what you owe** "The books show more owed on Visa — Bank Y than the card issuer reports." and **Increase what you owe** "The books show less owed on Visa — Bank Y than the card issuer reports."; the line sentence reads "Normal balance Cr · What you owe on Visa — Bank Y goes down by **$12.00**."
- **Amount**, dollars and cents above $0.00, empty on opening. Help: "The difference to plug, in dollars and cents." Under it, live, the line sentence of § Journal entries by hand: "Normal balance Dr · What you own in Bank Y checking goes down by **$37.18**." Invalid: "Enter an amount above $0.00, in dollars and cents."
- **Date**, from the account's feed start (the bank feed's start date, `min`) to today (`max`, as New journal entry's); on an account with no feed, any day to today (§ Custodial accounts and their feeds). Help: "The day the difference arose, if you know it; otherwise today. From Mar 3, 2025, its feed start: a difference before then belongs in the opening balance or in entries by hand." Earlier than feed start: "Choose a date on or after Mar 3, 2025."; the footer hint "Fix the date to post." follows "Enter a reason to post."
- **Reason**, required, a two-line text area, 1 to 500 characters. Help: "Why the books need it, for whoever reads them later. It is the entry's description: on Posted under the row's name, and in its history." Empty at Post: "Enter a reason."; too long: "Use 500 characters or fewer."; a hidden control or direction character: "Remove the hidden formatting characters." Nothing is cut.
- **This posts one entry**: the two lines, read-only (`.cl-grid`), the amount filled in as typed. Line 1 is the linked account, line 2 the other side, in that order whatever the direction. Decrease lowers the linked account's balance: a credit on a bank or brokerage account, a debit on a card; the other side takes the opposite. Increase the other way round. Until a direction is chosen the side column reads "—".
- **Other side**, under Amount: the account picker of New journal entry (§ Journal entries by hand), set to 3200 Reconciliation adjustments, which leads its list; then every account New journal entry lists. Its foot: "3200 Reconciliation adjustments first, then every account New journal entry lists. Not listed: bank, brokerage and card accounts; inactive accounts; and the other accounts the books keep for themselves." Help: "Line 2 of the entry. Reconciliation adjustments unless you know where the difference belongs, for example interest or a fee the feed missed." A search that finds only an unlisted account answers as New journal entry's does.
- `info`, while the other side is 3200: "**3200 Reconciliation adjustments** is an equity account the books keep for differences between a feed and its account. A difference no one can explain is neither spending nor income, so it changes the owners' stake, and every adjustment adds up in one place."
- **A staged draft on the account** shows a caution above the fields: "**1 staged draft on Primary Checking isn't posted yet:** Sep 13 · Comcast −$42.00, in For review. If it explains the difference, post it instead." with "Open it in For review". With more than one, it names the oldest and counts the rest: "**2 staged drafts on Primary Checking aren't posted yet:** Sep 13 · Comcast −$42.00 and 1 more, in For review. If one of them explains the difference, post it instead." with "Open them in For review" ("and 2 more" for three, and so on). It is advice; Post adjustment stays available.
- On a **brokerage**, the dialog adjusts its cash sub-account only, and says so under the subtitle: "This changes the brokerage's **cash** only. Its holdings come with their lots, which import from Custodian X."
- **Footer**: the hint, **Cancel**, **Post adjustment**, `aria-disabled` until it can post, first match wins: "Choose decrease or increase to post."; "Fix the amount to post."; "Enter an amount to post."; "Enter a reason to post."; then New journal entry's date hints. With a duplicate candidate the footer holds the warning and its actions (§ Transactions workflow, Possible-duplicate warning). While posting: **Posting…**. Success closes the dialog and toasts "Adjustment posted as JE-000245 · Primary Checking −$37.18" with **View**, which opens its popover.

**On Posted.** An adjustment is one row: "Balance adjustment · Primary Checking" as its name, composed from the entry and its linked line, the source line `scale` "Reconciliation adjustment", the reason under it in regular weight, the category cell the other side's path (Equity › Reconciliation adjustments), Posted by, its Journal ID, and its amount signed like a bank row (−$37.18), because it has one leg on a linked account. Its popover lists the two legs in line order, the linked account first, then "Reason" and the text, then **Correct entry**. A viewer's popover has no footer and reads "A manager" as the poster.

**Set opening balance on a linked account** is the dialog of § Journal entries by hand, opened from the card's menu, with these differences: subtitle "1100-001 Bank Y checking · Primary Checking ··1234, Bank Y"; Balance help "What Bank Y showed at the end of that day." (a card: "What you owed on the card at the end of that day."); **As of** capped at the day before its feed start, with the help "A day before Mar 3, 2025, its feed start, so the opening balance and the imports never count the same money." A later date typed in: "Choose a date before Mar 3, 2025, its feed start." under the field, and the footer hint "Choose a date before Mar 3, 2025 to post." One live opening balance per account, as for any account. On Posted it is a row with `flag` "Opening balance · Primary Checking" as its source line and "Opening balance · Bank Y checking" as its payee.

**Server refusals.** Nothing is saved; the note at the top of the dialog, as § Journal entries by hand, whose texts apply with "the adjustment" or "the opening balance" in the no-answer sentence. Added:

| Code | Text | Then |
|---|---|---|
| `before_feed` (Adjust balance and Correct adjustment) | **Not posted.** Primary Checking's feed start moved to Mar 10, 2025 after this form opened, so an adjustment must be dated on or after that. Choose a later date. | Fields live; Date marked invalid with "Choose a date on or after Mar 10, 2025." and its `min` moved |
| `before_feed` (Set opening balance) | **Not posted.** Primary Checking's feed start moved to Feb 20, 2025 after this form opened, so its opening balance must be dated before that. Choose an earlier date. | Fields live; As of marked invalid with "Choose a date before Feb 20, 2025." and the cap moved |

**Correct adjustment.** Correct entry on an adjustment's popover opens the Adjust balance dialog titled **Correct adjustment**, subtitle "Reconciliation adjustment · {date} · posted by {actor} · Corrects {journalId}". Above the fields, the note of Correct entry with "this corrected adjustment" in place of "this corrected entry". The linked account is fixed: it is the subtitle's, and line 1. Change, Amount, Other side, Date and Reason are pre-filled with the original's and editable. The reason is pre-filled, not retyped: it stays required, so it cannot be left empty, and it is the corrected entry's description; edit it when the correction changes why. A field that differs from the original carries the `brand-2` changed dot after its label, as in Correct entry. **Post correction** is `aria-disabled` until a field differs: "Change the direction, amount, other side, date or reason to post a correction." It posts the reversal and the corrected adjustment, or neither; the reversal is a reconciliation adjustment too. Success: the row on Posted takes the new ID and the Corrected badge, and the toast says "Corrected JE-000245: reversed by JE-000249, replaced by JE-000250" with **View**. Refusals are Adjust balance's, with `already_corrected` as in Correct entry.

**An import dated on or before the opening balance** is refused at posting: an opening balance counts everything up to the end of its day. Its For review row cannot be selected, Review and Post are disabled, and its caution line reads "Dated on or before this account's opening balance, JE-000101 (Mar 2, 2025), which already counts it, so it can't post. To post it, use Correct entry on the opening balance with an earlier date." An opening posted after the page loaded can still meet a post in flight; the server then answers `before_opening` with no entry named, and nothing is saved:
- **Review and post** (409): the refusal note, Close only: "**Not posted.** Primary Checking has an opening balance dated on or after this transaction, which already counts it, so nothing was saved. To post it, use Correct entry on the opening balance with an earlier date." Closing reloads the list, and the row then carries its caution line.
- **A row's Post:** the same sentence in the toast's place, in the destructive tier, with no action.
- **Post selected** (a row back as needing review, `before_opening`): its banner line reads "dated on or before the account's opening balance, so it can't post. Its line in the list says how to fix it." The other rows post as usual. The banner counts the row among those still here but not as selected, because when the list re-reads the row can no longer be selected and drops out of the selection. Its count clause, after "**Posted 2 of 5 selected, JE-000220 to JE-000221.**": every row left can stay selected, "3 are still here and stay selected:" (one: "1 is still here and stays selected:"); none can, "3 are still here:" (one: "1 is still here:"); some can, "3 are still here and 2 stay selected:" (one: "and 1 stays selected:"). Drawn: `#review-before-opening-refused`, `#post-selected-before-opening`.

**Phone (760px and below).** The dialogs keep their 560px layout at full width with 12px margins; the option cards stack, and the sticky footer wraps its hint to its own line above full-width buttons. The duplicate warning sits in the footer, so it stays in view at any scroll position.

## Custodial accounts and their feeds

Drawn in `styled-screens/custodial-feeds.html`, every state at desktop and at phone width (760px and below). Flow: `index.html` 5.24. A custodial account (a bank, brokerage or card account) takes entries by hand on every day no feed covers it: with no feed at all, before its feed start, and from the day after a feed ends. On the days a feed covers, its entries come from the feed. No day on one account holds both an entry by hand and a posted bank transaction. A feed is a convenience, never a requirement: an account added by hand is usable at once. The typography rule of § Categories and tax treatments and the dialog rules of § Journal entries by hand and § Entries on linked accounts apply.

**Words.** Each coined label is shown beside its standard term where the user first meets it:
- **Feed start**, glossed as "the bank feed's start date" (the term Xero and QuickBooks use): the first day a feed's imported transactions count from. It is picked when the feed is linked and stored with the account; unlinking or relinking never moves it.
- **Kept by hand**, glossed as "manual journal entries": the days an account's entries are entered by hand. The badge on a card with no feed reads **Kept by hand**; its tooltip is "No feed: its entries are entered by hand (manual entries)."
- **Feed, ended**: a feed whose connection was unlinked or whose account was set to Not tracked. The days it covered stay with it.
- **Not offered for posting**: a bank transaction a feed sent for a day kept by hand. It is kept, never deleted, and listed in For review with why, with no Review. This is the standard "excluded" state of an imported bank transaction, named for what the user sees.

**Where its entries come from, on the card.** Every custodial card says it twice:
- **Under the name**, one muted 12px line, visible on the collapsed card: "Feed from Mar 3, 2025 · by hand before it"; "By hand · no feed"; "By hand from Aug 1, 2026 · feed Mar 3, 2025 to Jul 31, 2026".
- **In the details**, first, the row "Where its entries come from" with its gloss ("Its **feed start** (the bank feed's start date) is the first day its imports count from. Before it, and after a feed ends, its entries are kept by hand (manual journal entries). No day is both.") and an ordered list, oldest first, one line per span: a hollow square for **By hand**, a filled `--positive` square for **Feed** (decorative; each line's word says which). A hand span names its opening balance and counts its entries with the latest ("to Mar 2, 2025 · opening balance JE-000101 (Dec 31, 2024) and 14 entries, the latest JE-000118 (Feb 26, 2025)"); a feed span names the provider account and, once ended, its last day and the unlink ("Mar 3, 2025 to Jul 31, 2026 · High-Yield Savings ··8820 at Bank Y via Plaid, unlinked Aug 4, 2026"). An account with no feed adds "No feed. To import its transactions, choose it for an account in a connection on Connections; its feed then starts after its latest entry by hand." An account with nothing posted reads "Nothing posted yet. Set its opening balance, then enter its transactions by hand, or choose it in a connection on Connections to import them." (`#menu-new`).
- **Not offered for posting · 61**, a details row only when the count is above zero, for every member, viewers included: "Bank Y via Plaid sent these for days kept by hand, before Mar 3, 2025, its feed start. They are kept as sent, read-only, and never count in the books. They are also listed in For review with why." (For review a link). Under it, **Show the 61 transactions** (`chevron-down`, `aria-expanded`) opens a read-only list, newest first, 5 rows to start: date, payee, signed amount; then "5 of 61, newest first." and **Show 25 more**. No row has an action. Why: a move or an end must never hide a bank transaction from the people who read the account (`#card-held`).
- **Feed start moved**, a details row only after a move: "From Mar 3, 2025 to Feb 27, 2025 by Mosko, Sep 14, 2026, 10:12 AM: "<reason>". The move is in the account's history too." The latest move shows; every move is in the history.
- A card with no feed carries the **Kept by hand** badge (`badge-outline badge-quiet`, `pen-line`) where a fed card carries its link health. Every custodial card has details, so every card has the chevron.

**The card's actions menu** (§ Entries on linked accounts) by the account's state:
- **Fed:** `notebook-pen` **New journal entry on this account**, with "Dated before Mar 3, 2025, its feed start." under it; `scale` **Adjust balance**; `flag` **Set opening balance** (disabled with its reason once one exists); a divider; `calendar-range` **Move feed start…**, with "Now Mar 3, 2025." under it.
- **No feed:** New journal entry on this account and Set opening balance. No Adjust balance: with no feed there is no bank balance to reconcile against, so the opening balance, entries by hand and Correct entry set its balance.
- **Feed ended:** New journal entry on this account, with "Dated before Mar 3, 2025 or from Aug 1, 2026: the feed covered the days between." under it; Adjust balance, with "Dated Mar 3, 2025 to Jul 31, 2026, the days its feed covered." (reconciling a closed feed's last statement); Set opening balance. An ended feed's start does not move.
- A viewer sees no menu (`#viewer`). With no custodial accounts the page is § Custodial Accounts' empty state (`#ca-empty`).

**Entries by hand on a custodial account.**
- **New journal entry** lists every custodial cash or card sub-account that has a day kept by hand, each option with a muted italic note of the days it takes: "By hand before Mar 3, 2025, its feed start"; "By hand before Mar 3, 2025 and from Aug 1, 2026"; "By hand, no feed". Securities sub-accounts stay unlisted (their lines need lots). The list's foot: "A bank, brokerage or card account is listed for the days its feed doesn't cover, which each one shows. Not listed: inactive accounts, securities accounts, and accounts the books keep for themselves." (`#je-picker`)
- Opened from a fed card, Date's `max` is the day before the feed start and its help reads "The day it happened. Bank Y checking takes entries by hand dated before Mar 3, 2025, its feed start; from then on its feed fills it." A later date typed in: "Choose a date before Mar 3, 2025: from then on Bank Y checking's entries come from its feed."; footer hint "Choose a date before Mar 3, 2025 to post." (`#je-fed-date-error`)
- Chosen in the picker with a date its feed covers, the line is marked under its account: "Bank Y checking takes entries by hand dated before Mar 3, 2025, its feed start. Choose an earlier date, or another account."; footer hint "Choose a date before Mar 3, 2025, or another account for line 1, to post." (`#je-line-in-feed`)
- **Set opening balance** on an account with no feed is the dialog of § Journal entries by hand; As of is capped at today, with the help "The day its balance starts in the books, from a statement if you have one. Entries by hand on it come after this date. If a feed is linked later, it starts after them." (`#opening-unfed`, a card account with nothing posted). On a fed account, As of is capped at the day before the feed start, as § Entries on linked accounts.
- **Adjust balance** is offered only for days a feed covers or covered: from the feed start to today on a fed account, within the ended feed's days on an account whose feed ended. Its offset is 3200 or an account New journal entry lists, never another custodial account.
- Refusals added to the table of § Journal entries by hand (New journal entry, Correct entry, Set opening balance), fields live, the date marked invalid with "Choose a date before <date>.":
  - `in_feed_range`, the feed start moved meanwhile: "**Not posted.** Primary Checking's feed start moved to Feb 27, 2025 after this form opened, so an entry by hand on Bank Y checking must be dated before that, and nothing was saved. Choose an earlier date." (`#je-fed-refused`)
  - `in_feed_range`, the account linked meanwhile: "**Not posted.** Joint Checking was linked to a feed starting Sep 11, 2026 after this form opened, so an entry by hand on Bank Z checking must be dated before that, and nothing was saved. Choose an earlier date, or another account." (`#je-linked-meanwhile`)

**Linking a feed: the feed start.** In New connection's step 2 and in Change accounts…, a provider account set to a custodial account that takes a feed start opens a **Feed start** box under its row (`.feed-start-field`, the row's full width; under the select on a phone). The help line under the list gains: "A tracked account's transactions import into the custodial account you choose, from its **feed start** (the bank feed's start date) on. Before that day its entries are kept by hand."
- **The account has entries by hand:** a date field, starting on the day after its latest entry by hand, `min` that day, `max` today. Help: "After Sep 10, 2026, Joint Checking's latest entry by hand (JE-000231). Bank transactions dated before it are kept but not offered for posting." A date on or before it: "Choose a date after Sep 10, 2026, the latest entry by hand on Joint Checking."; a later date than today: "Choose today or an earlier date."; the footer hint "Fix the feed start for Joint Checking to save." and Save `aria-disabled` (`#link-map-error`, `#link-map-future`).
- **The account has nothing posted:** two choices, **Everything Bank Z sends** (chosen to start; "Starts on the date of the earliest transaction in its first import.") and **From a date** with its date field. Help: "Travel Visa has nothing posted, so any start works. Bank transactions dated before it are kept but not offered for posting." (`#link-map`, `#link-map-date`, `#link-map-none`)
- **A feed ended on the account:** the date field, `min` the later of the day after its latest entry by hand and the day after the ended feed; the help names both: "After Sep 2, 2026, Savings' latest entry by hand (JE-000229). Its earlier feed covered Mar 3, 2025 to Jul 31, 2026; those days stay with that feed. Bank transactions dated before the new start are kept but not offered for posting." (`#change-ended`)
- **The account is fed now:** the select names it as fed ("Primary Checking ··1234 (fed)"), and no other provider account can choose it. On its own row the box reads "Feed start Mar 3, 2025. To change it, use Move feed start on Primary Checking's card."
- **Set to Not tracked from a fed account:** the box turns to a caution note: "**Ends Primary Checking's feed.** It takes entries by hand from Sep 14, 2026, the day after its last import. Mar 3, 2025 to Sep 13, 2026 stay with the feed." (`#change-untrack`)
- **Refused at Save** (`hand_entry_after`, an entry by hand posted meanwhile): the other choices save; above the list, "**Joint Checking was not linked.** An entry by hand dated Sep 12, 2026 was posted on it after this opened, so its feed must start after that. Choose a later feed start, then save again. The other choices were saved."; the field is marked "Choose a date after Sep 12, 2026." with its `min` moved (`#link-map-refused`).

**Ending a feed.** Unlinking a connection or setting an account to Not tracked never moves a feed's days by itself. How the end is set is open (OQ-F1); both outcomes are drawn.

**Unlinking, the end set automatically.** The unlink confirmation of § Custodial Accounts' Connections gains a third consequence in place of "Future imports stop", one per tracked account: "**Primary Checking goes back to entries by hand from Sep 14, 2026,** the day after its last import (Sep 13, 2026). Its feed covered Mar 3, 2025 to Sep 13, 2026; those days stay with the feed and take no entry by hand. A feed linked later starts after its latest entry by hand." (`#unlink-confirm`). Its toast: "Unlinking Bank Y via Plaid. Primary Checking takes entries by hand from Sep 14, 2026." with **See its card**. The card afterwards carries Kept by hand and the ended feed in its list (`#card-after-unlink`). Not tracked in Change accounts reads the same per account (`#change-untrack`).

**The manager picks the end** (only if chosen):
- The unlink confirmation's third point reads "**Primary Checking's feed stays open with no connection.** Its days from Mar 3, 2025 stay with the feed, and it takes no entry by hand dated on or after them, until you end the feed with End feed… on its card." (`#unlink-confirm-pick`); Not tracked reads "**Primary Checking's feed stays open with no account feeding it.** It takes no entry by hand from Mar 3, 2025 until you end the feed with End feed… on its card." (`#change-untrack-pick`).
- The card then carries the caution badge **No connection** (`link-2-off`; tooltip "The feed has no connection, and its end isn't set."), the line "Feed from Mar 3, 2025 · no connection · end not set", and in its list "**Feed, no connection** from Mar 3, 2025 · Everyday Checking ··4417 at Bank Y via Plaid was unlinked Sep 14, 2026. Its days stay with the feed until its end is set." Its menu adds `link-2-off` **End feed…** with "Its days stay with the feed until you set the last one." (`#card-open`, `#menu-open`).
- **End feed** (dialog, 560px, as Move feed start): **Feed**, read-only, "From Mar 3, 2025. Everyday Checking ··4417 at Bank Y via Plaid was unlinked Sep 14, 2026. The latest transaction it sent is dated Sep 13, 2026; the latest posted one, Sep 11, 2026."; **Last day the feed covers**, a date to today, its floor the Principal's choice: the latest transaction sent, any status ("On or after Sep 13, 2026, the date of the latest transaction Bank Y via Plaid sent, so no transaction it sent falls on a day kept by hand.", `#end-feed`), or the latest posted one ("On or after Sep 11, 2026, the date of its latest posted bank transaction. Transactions dated after the day you choose stop being offered for posting.", `#end-feed-posted-floor`, whose What changes first names the rows that stop being offered and says they stay listed on the card and in For review); **Reason**, required, "Why the feed ends, for whoever reads the books later. It is kept with the end on the account's card."; **What changes**: "**Primary Checking takes entries by hand from Sep 14, 2026,** the day after the last day you chose. Mar 3, 2025 to Sep 13, 2026 stay with the feed." and "**The end is kept on its card** with who set it, when, the date and the reason. A later feed starts after it." Footer **End feed**. Below the floor: "Choose Sep 13, 2026 or later: Bank Y via Plaid sent a transaction dated Sep 13, 2026, and no transaction it sent can fall on a day kept by hand." (`#end-feed-blocked`). Refused when a later row arrived meanwhile: "**Not ended.** A transaction dated Sep 14, 2026 arrived for Primary Checking after this opened, so the last day must be on or after it. Choose Sep 14, 2026." (`#end-feed-refused`). Success toasts "Primary Checking's feed ends on Sep 13, 2026. It takes entries by hand from Sep 14, 2026." with **See its card** (`#feed-ended`). Whether it asks for MFA is OQ-F3 (`#end-feed-mfa`).

**Move feed start** (dialog, 560px, `.je-linked` footer). Title **Move feed start**; subtitle the ledger account and the custodial account. Top to bottom:
- **Feed start now**, read-only, with "The first day Primary Checking's imports count from (the bank feed's start date). Entries by hand run to Feb 26, 2025; the first posted import is dated Mar 10, 2025."
- **New feed start**, a date, empty on opening, `min` the day after the latest entry by hand, `max` the first posted import's date (or today, with none). Help: "After Feb 26, 2025, its latest entry by hand, and no later than Mar 10, 2025, its first posted import, so no day holds both." Too early: "Choose a date after Feb 26, 2025: Primary Checking has entries by hand up to then, the latest JE-000118. To start the feed earlier, correct or remove those entries first." Too late: "Choose Mar 10, 2025 or earlier: Primary Checking has posted imports from Mar 10, 2025 (22 to Mar 31). A day kept by hand can't hold a posted bank transaction." (`#move-earlier-blocked`, `#move-later-blocked`)
- **Reason**, required, 1 to 500 characters, as Adjust balance's. Help: "Why the feed should start on another day, for whoever reads the books later. It is kept with the move on the account's card." Empty: "Enter a reason." (`#move-no-reason`)
- **What changes**, once the date is valid, three lines with icons:
  - earlier: `inbox` "**4 transactions Bank Y via Plaid sent, dated Feb 27 to Mar 2, 2025, are offered in For review.** Until now they were kept but not offered." With none: "**Nothing new is offered in For review.** Bank Y via Plaid sent nothing dated Feb 27 to Mar 2, 2025." (`#move-nothing-held`)
  - later: `eye-off` "**3 transactions waiting in For review, dated Mar 3 to Mar 8, 2025, are no longer offered.** They are kept, not deleted, and come back if the feed start moves back."
  - `pen-line` the new last day for entries by hand; `clock` "**The move is kept on its card** with who made it, when, the two dates and the reason."
- Footer: hint, Cancel, **Move feed start** (`aria-disabled` with "Choose a new feed start to move it.", "Fix the new feed start to move it.", "Enter a reason to move it."); while saving **Moving…**. Success closes it and toasts "Primary Checking's feed start is now Feb 27, 2025. 4 transactions are waiting in For review." with **Open For review** (`#moved`).
- Refusals, the note at the top, fields live unless said: `hand_entry_after` "**Not moved.** An entry by hand dated Feb 28, 2025 was posted on Primary Checking after this opened, so the feed start must be after it. Choose a later date."; `import_posted` "**Not moved.** An import dated Mar 6, 2025 was posted on Primary Checking after this opened, so the feed start can't move past it. Choose Mar 6, 2025 or earlier."; `forbidden` as § Journal entries by hand, with "Not moved." and "nothing was changed", Close only; no answer: "**No answer.** The server didn't answer, so we can't tell whether the feed start moved. Close this and read Primary Checking's card before you try again."
- Who may move a feed start, whether owners are told, and whether it asks for MFA are open (OQ-F2, OQ-F3); `#menu-fed-owner-only`, `#move-owners-told` (a fourth What changes line: "**Every owner of Mosko household is told**, Alex Rivera included: a notice with the account, both dates, the reason and who moved it.") and `#move-mfa` draw those options.

**A bank transaction on a day kept by hand** is never offered for posting. It is listed in For review in date order, as an import dated on or before an opening balance is (§ Entries on linked accounts): its checkbox disabled, no Review and no Post, and a reason line (`eye-off`) that is the checkbox's description: "Dated before Primary Checking's feed start (the bank feed's start date), Mar 3, 2025. Its entries for that day are kept by hand, so this isn't offered for posting. Where its entries come from" (the last words a link to the card). After a feed ends, a row dated after its end reads "Dated after Savings' feed ended, Jul 31, 2026. …". The card counts them (`#fr-held`). A row on the page when the feed start moves past it is refused at posting (`in_hand_range`), nothing saved; on reload it carries its reason line:
- **Review and post:** Close only, "**Not posted.** Primary Checking's feed start moved to Mar 9, 2025 after this page loaded, so this transaction falls on a day kept by hand and nothing was saved. Close to reload the list; it stays there with why it can't post." (`#fr-refused-review`)
- **A row's Post:** the toast's place, destructive tier, no action: "**Not posted.** Corner Market falls on a day Primary Checking keeps by hand, since its feed start moved to Mar 9, 2025. It stays in the list with why it can't post." (`#fr-refused-row`)
- **Post selected:** its banner line "Corner Market: dated before Primary Checking's feed start, which moved after this page loaded, so it can't post. Those days are kept by hand; its line in the list says so.", counted as still here and not selected (`#fr-post-selected`).

**Add account, "held at a bank?"** Yes leads to a usable account either way: the Yes card reads "A checking, savings, brokerage, crypto exchange or credit card account that an institution holds. It gets a card on Custodial Accounts, its type decides where it sits in the chart, and you enter its transactions by hand until a connection's account imports into it."; the line under the cards adds "It is ready for entries by hand as soon as it is added, with or without a feed." (`#add-held-yes`). The toast: "Added Travel Visa under 2100 Credit cards. Its card is on Custodial Accounts; it takes entries by hand until a feed is linked." with **Set opening balance** (`#added-custodial`).

**Phone (760px and below).** The cards keep the line under the name; the span list wraps. The Feed start box sits under the row's select at full width, its two choices stacked and the date field full width. The dialogs are § Entries on linked accounts'.

## General Ledger: tree & register

General Ledger is three sections behind one `Tabs` row at the top of the content, one visible at a time: **Chart of accounts** (the default), **Balance sheet map** and **Journal entries**. Each section keeps its card header. The URL hash carries the tab, so Back from a register returns to the tab it left, and a `#je-…` link selects Journal entries.

The Chart of accounts tab is the **chart-of-accounts tree** in a titled card — category → account → sub-account, each row showing its balance. Under Assets the accounts are the four nature classes, the same four that head Allocation: Cash and cash equivalents, Fixed income securities, Marketable securities, Alternative investment assets. Each class has a sub-account per custodian, named for it: institution + account type ("Schwab brokerage", "Bank Y checking"), with the number mask added when one institution holds two of a type ("Schwab brokerage ··4821"); when the second appears, the first takes its mask too, so neither name is ambiguous. A sub-account belongs to one custodial account; a custodial account has one sub-account per class it holds, so a brokerage appears under Cash, Fixed income and Marketable, and its book value on Custodial Accounts is the sum of those rows. Prepaid tax sits beside the classes, with one sub-account per filing year, because it has no nature class. So does **Real estate**, one account per property with no custodian, no lots and no reconciliation, carried at the value the user books: it counts in net worth and the balance sheet, never in Allocation. Clicking an account opens that account's **register** as its own page, breadcrumbed back to the tree.

- **The custodial marker.** A sub-account that belongs to a custodial account carries a small custodial badge (`landmark` icon + the custodial account's name, as Custodial Accounts names it). The sub-account's own name already gives institution and type, so the badge does the other job: it ties the row to its card, and the same badge under several classes shows one account spanning them. It is a cross-reference only, not a second data source; the figure shown is always the GL's own balance. Class rows carry no badge. Not every account has one (Owner's Equity, Cash in Transit never do).
- **The register is account-scoped and running-balance-shaped:** every line that hit this one account, in date order, with a running balance. Each line's chevron expands to its full journal entry in the same `.correction-trail` block as the Journal entries card (every leg, not just the one that hit this account, plus the correction trail where one exists), and its Journal ID links to the GL card. The register has no Actor column, so the block's labels name the actor. The same "every number earns trust" principle as the Dashboard.
- **Distinct from Transactions, deliberately.** Transactions (§ Transactions workflow, above) is transaction-scoped: every posted transaction is a row and carries its entry's Journal ID; an entry built from several transactions appears as several rows with one ID; the GL Journal entries card is the entry-grained view. The register is the opposite cut: one account, every entry that ever touched it. Neither view replaces the other.
- **Journal entries card.** Posted entry headers, not lines, listed by date, newest first; same-date entries order by Journal ID. This is the audit view, so it lists every header: a correction's original, reversal and corrected entry are three rows here, where Transactions' Posted tab rolls them into one Corrected row. Columns: Journal ID, Date, Description, Actor (a user, a rule with its name, or System), Status (Posted, Corrected, Reversed; § Correcting a posted entry), Amount. Amount is the entry's sum of debits, unsigned, because an entry has no single direction. Controls sit in one row at the card top: **date range** (default This month, by ruling: it matches the month-to-date figures in the tree), **sort** (date, amount or Journal ID, each both ways) and the normal **show N** limit; a paged footer closes the card. The title's count reads "<in range> of <all> entries". A chevron opens an entry's legs in the same `.correction-trail` block as the Posted tab, a Corrected row showing its whole chain. Reversal rows name each other by Journal ID. **Correct entry** sits in the opened block of a live Posted entry; an entry already reversed, and the reversal itself, offer none. Viewers see no Correct entry.
- **Journal ID.** The exact reference for a posted entry: a short per-entity display number, `JE-000214`, assigned at posting: gapless, serialized per entity, never reused (the mechanism is ARCH's). A reversal and a corrected entry each take their own number. It is distinct from the entry's UUID key, which is never shown, and the data model has to add it (ARCH keys every row by UUID). It leads every view of posted work (Journal entries card, Transactions' Posted tab, account register), in the mono face, with a Lucide `copy` control on row hover or keyboard focus, always visible on touch; a corrected row carries the corrected entry's ID. It also labels each block of an opened entry, and the journal-entry modal shows it read-only: a new entry reads "Journal ID assigned at posting", Correct entry shows the ID being corrected, and the "entry posted" toast names the new number. The ID orders by posting; Date is the entry date, so a backdated entry sorts differently on the two.
- **Account path.** A leg always names its account by full path, root to leaf: "Assets › Marketable securities › Schwab brokerage", "Expenses › Office Expense". The path comes from the chart of accounts, so it has as many segments as the account's depth. This holds wherever a journal entry's legs are listed: the Journal entries card, Transactions' Posted expansion and correction trail, the journal entry popover, the account register expansion, the review dialog, the Split grid and the journal-entry modal. Two accounts with the same leaf name stay distinct, and the leg shows where it sits on the balance sheet. Ancestors and separators are `--muted-foreground`, the separator is the breadcrumb's `chevron-right`, and the leaf keeps the row's ink so it reads first; on a struck or locked row the leaf follows that row. An account control shows the chosen account as a path and its list holds postable accounts only, as paths. In plain text, such as a `title` or a native `<option>`, the separator is `›` (U+203A). The tree and the treemap show the leaf alone, because their position already gives the path.
- **Leg side.** A leg's debit or credit is not part of its path: "DR" or "CR" sits in its own fixed column before the path (`.leg-side`: 2.5ch, mono, uppercase, `--muted-foreground`), 8px from it, so every path in a block starts at the same x and the side can be scanned down the column. The column is the same wherever legs are listed, as above, and a struck or locked row applies its treatment to it too. The review dialog labels a leg "Line 1" beside the same tag. The tag is an `<abbr>` titled "Debit" or "Credit", so hover and assistive tech get the full word. Where a line is edited, in the journal-entry modal, the side is the column its amount sits in, Debit or Credit, as in the lines grid (§ Reviewing and posting imported drafts); a folded line on a phone shows the tag again (§ Journal entries by hand).
- **Account path at narrow widths.** Below 320px of row width the middle segments collapse to "…", keeping root and leaf: "Assets › … › Schwab brokerage". A two-segment path has nothing to collapse. The full path stays in the tooltip and the accessible name.
- **Journal ID links.** On the account register the ID is a link to that entry's row on the Journal entries card (`general-ledger.html#je-000212`). On Transactions' Posted tab the ID opens the journal entry popover instead (§ Transactions workflow): Posted reads an entry in place, while the register is already inside the ledger. Arriving selects the Journal entries tab, highlights the row and opens its legs, and the card widens its date range if the entry falls outside it. The card itself shows the ID as text, since the row is the destination. The ID is also searchable: an exact `JE-000212` in search resolves within the active entity to the same row. No search surface is drawn yet (§ Header), so this states the intent for whichever surface ships.
- **Reversed entries stay listed, muted.** The Journal entries card lists Reversed originals and their reversals by default, with no filter to reveal them, because it is the audit view. Both rows render in `--muted-foreground`, badge included, and the Reversed original's description is struck through; a row's secondary line is not struck, so "reversed by" stays readable. The Journal ID keeps full ink on both rows: it is the reference. The corrected entry that replaces them is live and renders normally.

See `styled-screens/general-ledger.html` and `styled-screens/account-register.html`.

### Treemap prototype — balance sheet map

A nested treemap of the chart of accounts, prototyped on the Balance sheet map tab of `styled-screens/general-ledger.html` (static layout from one squarified pass; the build would use LayerChart's `Treemap`). Nesting is category → nature class → custodian sub-account, area is |balance|, and every tile links to its register. A class with one custodian draws as one tile labelled with the class, since the leaf alone would repeat across classes; its accessible name carries the full path.

**What the prototype settles:**
- **Balance sheet only, two equal halves.** Assets on the left; Liabilities + Equity on the right. The accounting equation makes the halves equal in area, so the map shows the equation itself: a reader sees at once that the halves balance. Income and Expenses are period flows, not balances; on one area scale with balances they are invisible (month-to-date $2,400 against $362,745) and they would break the equal halves. They are not on this map. An income-statement counterpart (Income | Expenses + net income, also equal halves) belongs with Reports if it is wanted.
- **Colour by element, from the categorical slots.** Assets `--cat-1`, Liabilities `--cat-2`, Equity `--cat-3` (the accounting-element assignment, § Categorical palette), each label in its slot's dark `-foreground` ink: 12.15 / 6.40 / 8.23:1 in light mode, 14.72 / 7.76 / 9.97:1 in dark. Tiles keep a 1px `--cat-edge` hairline and a 2px `--card` gap (§ Categorical palette → the waiver). The slots are distinct hues, validated all-pairs, so colour separates the elements; the halves and their captions still carry the meaning, and colour is never alone.
- **Credit-balance accounts are fine.** Liabilities and Equity carry credit-normal balances; |balance| gives them positive area on their own side.
- **Labels are fixed-size HTML, clipped by container query:** the value hides under 96×38px, the name under 64×22px; an unlabelled tile names itself on hover, focus and to assistive tech (full path in its accessible name). Text inside a scaled SVG `viewBox` shrinks with the card and is unreadable at 960px, so labels must not scale with the layout.

**What does not work, or needs a rule before build:**
- **Tiny accounts vanish.** On the reference entity, Liabilities are 2.2% of a half and draw as a thin strip; Prepaid Tax is 0.9%. A household ledger is dominated by a home and a brokerage, so the accounts used daily (checking, cards) are the smallest tiles: the map says least about what the user touches most. The card lists every tile below a size floor in a "too small to draw" note with links; a minimum tile size is rejected because it misstates proportions.
- **Contra and wrong-side balances.** A contra account (accumulated depreciation) or a balance on the wrong side of its element (an overdrawn checking account, a card in credit) would add area where it subtracts. Rule: net it into its parent for area, and list it in the note with its sign.
- **Zero balances** have no area and are omitted; the tree stays the complete list.
- **Negative equity** (liabilities above assets) breaks the equal halves: the right half is Liabilities alone and the left is smaller. Proposed: a hatched "deficit" tile in the Assets half, sized to |equity|, so the halves still balance. Not prototyped.
- **Resize.** The prototype positions tiles by percentage of one 900×240 layout, so tiles stretch at 960px; the real component re-lays out on resize. Below ~600px wide the map is unreadable: hide the card under the `md` breakpoint.
- **Accessibility.** A treemap is not navigable as a structure by a screen reader. Tiles are links with full-path names, but the tree remains the accessible primary view; the map is a supplement, never a replacement.
- **LayerChart specifics are unverified:** its tiling method, padding options (for group outlines) and label slot were not checked against the docs page, which renders client-side. Confirm before build.

**Second instance.** Allocation's current-allocation map (§ Allocation, Reports & Settings) reuses this pattern with a class header strip added, because its sub-tiles share their class's fill.

**Recommendation: go, scoped.** Ship the balance-sheet map (Assets | Liabilities + Equity, equal halves, categorical fills, size-floor note) as the Balance sheet map tab on desktop widths; it earns its place by making the accounting equation visible. No-go on a single five-element map of the whole chart of accounts: flows and balances do not share an area scale.

---

## Custodial Accounts: lots & provider setup

"Sub-card in the Custodial view... pull downs of each security to show lots. And for the Allocation vs target to be a dedicated page." Lots live here; allocation vs. target is its own screen (§ Allocation, Reports & Settings).

**Three figures on every account, side by side.** Each custodial-account card shows, in one row, left to right in this order — market value, book value, cash, then the derived Unrealized = market − book. Cash sits last so the row reads as "market and book include cash": the two totals first, the cash already inside them after.

| Figure | What it is | Source |
|---|---|---|
| **Market value · EOD** | Cash plus every lot at the latest end-of-day price | Cash sub-account + lots × daily EOD price feed |
| **Book value · GL** | Cost basis of everything in the account, cash included: the sum of its ledger sub-accounts, one per nature class | General Ledger |
| **Cash** | The account's cash sub-account: a brokerage's sweep cash and money-market funds, which carry no lots; the whole balance of a bank account | The GL's cash sub-account balance; when the custodian reports a different figure, the card's details show it |
| **Unrealized** | Unrealized gain or loss, signed and coloured per § Delta coloring | Derived |

A cash-only account shows the same row with the three figures equal and a `$0.00` delta: the row keeps one shape on every card, so accounts scan as a column. A **totals card** above the account cards sums the same four figures across every custodial asset account for the entity, with the price date ("prices as of <date> close"). Unrealized on an account equals its lots sub-card's total unrealized gain; the two figures must agree.

**Group by Institution or Account type.** A `Tabs` toggle sits under the totals card and above the groups, labelled "Group by": **Institution** (the default) · **Account type**. Institution is the default because a provider link belongs to an institution: its sync, token and re-auth reach every account there, so a broken link reads as one group. Account type is the accountant's cut, seeded Checking, Savings, Brokerage, Crypto exchange, Credit card. The choice is remembered on this device (a cookie), so it holds across reloads and visits in this browser; another device opens on Institution until the choice is made there. Institutions sort by market value, largest first; account types keep that fixed order, and a type with no accounts draws no group. A **group header** is a label on the page background, not a card: name, account count, then summed market value, book value and cash, in the card's order. On a narrow screen the figures wrap to the next line as whole label-and-value pairs; none is cut off. The cards under it are unchanged, and the totals card does not change with the grouping.

**A credit card is a liability.** Its card keeps the row's shape: market value and book value both show what is owed, as a negative in plain ink (`−$1,204.00`, not a loss, so no `--destructive`); cash and Unrealized show a dash, because neither applies. In a group header the negative nets into market and book value, and cash stays the cash of the group's asset accounts. The totals card sums asset accounts only, which is the figure Allocation reads, and a line under it states what is owed on credit cards and the net.

**Per-account card:** a chevron and the account and institution names on the left (the account's own name, its mask when one is on file, then the institution in `--muted-foreground`; the second label is the institution for every account type, credit cards included, and the type shows only as the group header under Account type); two badges on the right, in a fixed order; the three-figure row below. The first badge is link health, the second reconciliation against the GL (clean / stale / break, per the status tiers — the danger tier surfaces on the Dashboard too, per flow 5.5). Link health comes first because a reconciliation is only as current as the link behind it. A card rests collapsed to its header and figures, so status reads at a glance and costs one row. The chevron (the `.alloc-disclosure` idiom, a `Collapsible`) opens the card's **details**: first reconciliation, the custodian's figure against the GL in words and the link to any staged drafts; then, on an account that holds securities, the lots sub-card with its pull-down per security. Each card opens on its own. Allocation's holdings popover links here and arrives with the cards of the accounts it lists open. Allocation's totals read these same figures: market and book across asset accounts. A difference explained exactly by the account's staged drafts is a **known unposted delta**, not a break: the header carries a muted `Known delta` badge (clock icon, `--muted` fill, no status hue) naming the draft count and amount and linking to those drafts in For review on Transactions, and the details show the custodian's figure and the same link.

**The lots sub-card (only on accounts that hold securities):**
- One row per security, collapsed by default — a pull-down (chevron) reveals its individual lots.
- Each lot shows market value, book value (the same left-to-right order as the account row), and its own short-term or long-term unrealized gain/loss.
- The security's own row shows its summed book/market/gain across all its lots.
- The account's lots sub-card totals short, long, and total unrealized gain/loss across every security; the total equals the card's Unrealized figure. There is no separate book-vs-market chart.

**Connections** live on their own page, Custodial Accounts › Connections, reached by the section row **Accounts · Connections** under the top bar (`styled-screens/connections.html`; rules and words in `index.html` flow 5.19):
- One card per connection: the provider, "Linked <date> by <who>", one state badge (Connected, Syncing, Needs attention, Last sync failed, Unlinking, Unlinked), the last sync and its result with a link to For review, and each provider account with the custodial account it imports into, or **Not tracked**. Sync now, Change accounts… and Unlink… close the card.
- **New connection** is a two-step dialog: choose a provider (radio cards grouped Banks, cards and brokerages · Files · Test data; a search field past six), then choose where each account goes. Connecting and unlinking ask for Confirm it's you.
- **Unlink** says what happens before it runs: access is revoked at the provider, what was imported stays in the books, future imports stop. The card shows Unlinking while the worker revokes, then moves into the collapsed **Unlinked** group, a read-only record with its accounts; it is never cancelled, synced or relinked. A revoke the provider keeps refusing shows as a caution box on the card.
- The **import schedule** is one per-entity select in Settings (Every 6 hours, the default; Every 12 hours; Daily; Off); Connections states it in one line under the cards and links there.
- **Sync** on this page (the More menu) also pulls balances and positions, not only transactions; **Import file** is its counterpart for an account with no live connection.

**Link health** (expired token, lost access, stale) is a badge on the custodial-account card here, and a banner at the top of Transactions — one state, shown in both places a user would reasonably look for it.

**Permissions:** New connection, Change accounts, Unlink, Sync now and the import schedule are Manager/Owner actions, and a manager unlinks only connections they linked; a Viewer sees none of them (same posture as Transactions' posting actions, ARCH §2.4 permissions table).

**The number mask.** On every card, the account's name is followed by its mask, `··` and the last 4 in `--font-mono`, regular weight, at `--muted-foreground` (`··4821`), whenever one is on file; an account with none (a wallet, a manual account entered without a number) shows none. The derived GL sub-account names carry the mask by a different rule, only when one institution holds two of a type (§ General Ledger: tree & register). The mask is the only part of an account number any page shows, to every role; no page has a field for the full number, and a form that takes the mask takes exactly 4 characters, labelled for the last 4.

**Nothing to show yet.** Each part of a card appears only when its source exists, and the card keeps its order without it:
- **No provider link:** no link-health badge; a card with no feed carries **Kept by hand** instead, and every card has details, since each says where its entries come from (§ Custodial accounts and their feeds). **Nothing to reconcile against:** no reconciliation badge. **No details** (no reconciliation figure, no lots): no chevron, and the title starts at the card's edge. A card with none of the three is its header (name, mask, institution) and its figure row.
- **No prices** (no price feed or no lots for the account's holdings): all four figures stay, so the card keeps one shape when prices arrive. An account holding only cash shows market value = book value = cash and a `$0.00` Unrealized. An account holding anything but cash (any non-cash nature-class sub-account with a balance) shows a dash for market value and Unrealized, and so does any group header or total that includes one. The totals card then adds the line "Prices are not available yet, so market value and Unrealized show only for accounts that hold cash alone.", and its owed line ends "net book value". Book value and cash are ledger figures and always show. With no asset account at all (an entity holding only credit cards), the totals card's four figures are `$0.00`, since nothing is missing a price, and it carries no prices line; its owed line reads "Assets only. Owed on credit cards −$1,204.00, net −$1,204.00." With no market value anywhere, institutions sort by book value, largest first.
- **A credit card** reads the same with or without badges: market and book value show what is owed as a negative, cash and Unrealized a dash.

**An entity with no custodial accounts.** The totals card keeps its chrome and title, "All custodial accounts", with no count, no figures, no group-by toggle and no groups. One `.empty-state` paragraph: "No custodial accounts yet. Each bank, brokerage or credit card account this entity holds gets its own card here, with its book value and cash." For an owner or manager, while the page has no create control, it ends "Adding accounts from this page is not set up yet." (the empty-state convention: no milestone, no button). For a viewer it ends "An owner or manager of this entity adds them." When creating custodial accounts exists, the owner's and manager's sentence becomes the way to it.

**The viewer's page** is the same page with no More menu: every action on Custodial Accounts lives there, and the More control renders only when the page has an action (§ Header). Card details and lots still open, read-only. A page with no action built shows every role the viewer's page.

See `styled-screens/custodial-accounts.html`: two cards are open, Primary Checking for reconciliation and Brokerage for its lots sub-card with one security pulled down, and the section row leads to Connections. The URL hash selects the other states: `#empty`, `#empty-viewer`, `#no-prices` and `#viewer`; `?dark` renders any of them dark.

---

## Allocation, Reports & Settings

**Allocation.** A dedicated page in two cards: the current allocation as a treemap, then actual vs. target. Both aggregate by asset class across every custodial account for the entity — not a new data source, a different aggregation. The four classes are the ledger's nature classes, so the top level has two readings and each ties to its own total: market (lots by the security's class, plus cash) ties to Custodial Accounts' market value, and book (the nature accounts) ties to its book value and the General Ledger tree. The page shows the market reading. No nominal/inflation-adjusted toggle: allocation is a contemporaneous snapshot of today's holdings, so a CPI-U restatement adds no information (the toggle, PRD §4.10, lives on time-series views). The hierarchy has three levels: tier, class, sub-category. Tiers and the four classes are fixed, because the ledger is organised by them; the target editor offers no way to add or remove a class. Sub-categories are a per-security mapping outside the ledger, seeded with defaults and editable: add, rename and remove live in the editor, under each open class (Current: Cash and cash equivalents → Cash, Money market. Non-Current: Fixed income securities → Treasuries, Corporate, Municipal; Marketable securities → US Large cap, US Mid/Small cap, Intl Developed, Intl Emerging; Alternative investment assets → Digital Assets). Geography stays in the sub-category name, so the hierarchy keeps one chevron depth. **Money market** under Cash reads the provider's reported position for each custodial account, the rest of that account's cash balance is Cash, and the two always sum to the ledger cash; a reported figure above the cash balance shows as a reconciliation gap, never as negative cash, and a manual or file custodial account, which reports no positions, shows all its cash as Cash. Real estate and the other accounts with no nature class are outside Allocation altogether: no tile, no class, no target. A tier is a label with its share, never a colour. Every asset class has its sub-categories behind a chevron pull-down (the lots sub-card's disclosure pattern). The Actual vs. target card's class rows expand the same way, each sub-row with its own actual / target and drift badge. The target editor is two-level: class targets must total 100%, and each class's sub-targets (whole-portfolio percent) must sum to that class's target, shown per class as a positive soft "Sub-targets sum to N%" badge or a neutral outline "N pt unassigned"; Save stays disabled until both levels reconcile. Each tile, class or sub-category opens the holdings behind it in place. Flow 5.6.

- **Current allocation map.** The top card, so the shape of today's holdings reads before any comparison: the second instance of the treemap pattern (§ General Ledger → Treemap prototype), with the same tile, label, gap and hairline rules. Nesting is tier → asset class → sub-category; area is share of market value, and the card states the total, which is Custodial Accounts' market-value total. The tiers are two columns sized to their share and 8px apart, each captioned above the map in plain text with its percent, as the balance sheet map captions its halves; here the widths follow the data rather than being equal. Each class is one rectangle in its fixed slot, 1–4 (§ Categorical palette), and a sub-category takes its parent's slot, so a class reads as one block with hairline divisions. Because a class's sub-tiles share a fill, a **class header strip** (`.tm-head`) names it: class, percent and, where it fits, dollars. The strip sits inside the class rectangle, so class areas are exact and sub-tiles compare within their class; the percent labels compare across classes. Every labelled tile shows name and percent, and dollars where they fit. A strip too narrow for its name takes two lines. A class with one sub-category draws as a single tile, the strip alone. A tile too narrow for its name, and the sub-category of a single-tile class, is listed in the note under the map with its link, percent and dollars.
- **Unmapped holdings are a visible gap.** A position the custodian reports whose security has no class mapping is in no class and in no lot, so it would otherwise vanish. It is never excluded silently: a gap row closes the Actual vs. target card (name, what was reported, dollars, a `warning-soft` "Map N securities" badge) and the note under the map names it. The figure sits outside the page total until mapped, and the row links to the staged trade in For review, which holds the mapping action (§ Transactions workflow). With nothing unmapped the row and the note's sentence are gone.
- **Identity and detail.** A legend names the four classes, and every class is also named on its strip, so colour is never alone. The mock's hover layer is the native `title`; the build's tooltip shows full path (Non-Current › Fixed income securities › Municipal), percent, dollars, target and drift. The Actual vs. target card is the map's table view, with the tiers as group headers: every percent and target is there, and it is the accessible primary view, the map a supplement. Under the `md` breakpoint the map card hides, as the balance sheet map does.
- **Holdings popover.** A class spans accounts, so no single Custodial card can show it, and the drill stays on the page: each tile, class name and sub-category name is a button that opens a read-only shadcn `Popover` anchored to it, the target editor's 520px surface. Non-modal; Esc or a click outside closes it, with no guard because nothing can be lost. Below the `md` breakpoint it opens as a full-width `Dialog`. **Header:** name, tier path, actual percent and dollars, target, drift badge. **Body:** the holdings behind that figure, grouped by custodial account, largest first, with the account's share of the figure. Each account group is the Custodial card's `.lots` block, so a security row and its lots pull-down are the same component: ticker, quantity, market, book, unrealized. A cash sub-category lists one cash balance per account, and Digital Assets the wallet; a row with no lots has no chevron. **Footer:** the aggregate market, book and unrealized, which equal the figure it opened from, and one link, Open Custodial Accounts, which arrives with the cards of the accounts listed open. Viewers can open it. The styled screen renders it open for Cash as a reference below the cards, with a sample holding that has lots beneath it.
- **Target editor popover.** A `settings` (gear) icon button at the top right of the Actual vs. target card (`aria-label="Edit target allocation"`, `aria-haspopup="dialog"`) opens the editor in a shadcn `Popover` anchored to it, right edges aligned. Non-modal, so the bars stay readable while targets change; it holds about eight inputs, so it takes the `.je-popover` surface at 520px with a scrolling body, tier headers over its classes, and the Save rule, Total, Cancel and Save target stay in the footer. Cancel or Esc closes it and discards the edits; a click outside closes it only when nothing has been edited, so a stray click cannot lose them. Focus moves to the first input on open and returns to the gear on close. Below the `md` breakpoint it opens as a full-width `Dialog`. Viewers get no gear. The styled screen renders it open, as a reference below the card.

**Reports.** A nav item **from day one**: "its own sidebar item from day one... built in POLY-M5 (Statements); until then it shows the Dashboard's empty-state pattern." Three statements — Balance Sheet, Income Statement, Cash Flow — behind the same `Tabs` pattern used elsewhere. Before M5, every tab uses the empty-state convention (real card chrome, "Not set up yet," no milestone/version naming) rather than being hidden or disabled — the nav item itself is never gated on the feature shipping. **Between closes** the Balance Sheet and NAV add one computed line, "Estimated tax since last close", with an `outline` `Estimate` badge, above Net assets, and "Last closed through <date>" sits under the statement. The line covers every unfiled year, is not a ledger balance, and stays out of the trial balance. Both arrive with tax, so statements before that render without them. Assets list the four nature classes, then Real estate and Prepaid tax beside them. A parent's consolidated Balance Sheet carries the roll-up's lines: the four classes, **Other assets** (the no-class accounts, at book), liabilities and net worth.

**Settings.** Batch-import scheduling ("all the option selections for batch scheduled imports") plus general app preferences. Two scopes that must not be conflated: **per-entity** (import schedule, CIT exceptions threshold, duplicate-detection window, which also governs manual-entry duplicate warnings, and the reporting-period close cadence, monthly by default or quarterly, shown only on a taxpayer entity — a Household's schedule doesn't touch a Person entity; and **Export this entity** for owners, with its fingerprint receipt) and **per-user** (theme, default entity on login, reduced motion; **Sign-in and multi-factor authentication**; **Delete your account**). The last three are specified in § Access & account safety. Viewers can view this page, but the Manager/Owner-only settings (schedule, import options, close cadence) are read-only for them — same posture as every other write action in this system (ARCH §2.4 permissions table).

**Settings landing and its sections.** Settings is one area with its own sections, each at its own address under `/settings`. Account menu → Settings opens its first section, Sign-in, by linking straight to `/settings/second-step` with the current entity kept; it does not go through `/settings`, whose redirect keeps only the `link` key and would drop the entity. `/settings` itself redirects to the same page. Every section page reads the same way: the top bar's page title is "Settings" (the page's one `h1`, on every `/settings/*` path); the content opens with the section row (`.subnav`, `<nav aria-label="Settings">`) of links, one per section, the current one marked `aria-current="page"`; then the section's own heading (`h2`) and content. The content area carries no second "Settings" heading. The sections, in order: **Sign-in** (`/settings/second-step`; its heading stays "Sign-in and multi-factor authentication") and **Sessions** (`/settings/sessions`). The row is links, never the `.tabs` segmented control, which switches a view in place; each section has its own URL, so Back, a bookmark and a reload all keep the section. On a phone the row scrolls sideways rather than wrapping. The landing is Sign-in because it is where the set-up interstitial, the link notices (`?link=`) and the account's security controls already live. A section added later (Profile, Preferences, the per-entity cards above) joins the row after Sessions; the landing stays Sign-in. Screen: `settings.html#sections`.

**Settings › Export** (`styled-screens/export.html`, flow 5.18). A per-entity Settings section, owners only, also opened from General Ledger's More menu (Export this entity…). Three cards: Export (an intro line, named counts in a `dl.export-contents` strip (accounts, journal entries, raw imports, drafts, then the total records; a row per kind appears only when its table exists), the format line (one JSON Lines file), a `btn-default` Export button), Last export (the `.receipt` with the ledger fingerprint short form, Copy and the entries posted since) and Check an export (a `.file-drop` area, then the chosen file as `.file-picked` and one `.check-result` panel). A viewer, manager, non-member or locked owner gets Page not found at the address. The owners' email is `styled-screens/export-email.html`. Components:
- **Ledger fingerprint panel** (`.fp-panel`): a `--primary`-tinted panel; eyebrow "Ledger fingerprint", the Journal ID in mono, an outline `v1` version badge, Copy; the 64 characters as `.fp-groups`, eight groups of eight in `--font-mono`, four to a line (two at 760px and below); the gloss under it in `.fp-gloss`. Copy copies "JE-000214 v1 <64 characters>" on one line. With no posted entries the badge reads "None yet" and the panel says why.
- **Progress** (`.export-steps`): three steps, done (`--positive` tick on a tint), current (a `--primary` ring and a determinate `.progress-track` with a "n of N records" line), pending (muted). The list is a polite live region. No spinner.
- **Keep it** (`.keep-list`): three numbered points on `--secondary` counters.
- **Check result** (`.check-result`): an icon, a heading and a body; `--ok` (`--positive`, circle-check), `--bad` (`--destructive`, circle-x), `--caution` (`--warning`, triangle-alert). Colour never carries the outcome alone. The comparison (`.fp-compare`) sets the file's short form with a Match or Differs badge; the ledger's own fingerprint is never shown, because the server does not return it. A result takes focus; a mismatch is `role="alert"`.
- **Words.** Always "ledger fingerprint", glossed at first sight as "a code computed from every posted entry up to JE-…, in order (a SHA-256 hash chain)". The file's own hash is "File checksum (SHA-256)", in a closed `details`. Another entity's export is never named. The re-check is described as a quick look run by this server; the file and the owners' email are the record that doesn't depend on it. File names are `polycarpic-<entity uuid>-<UTC time>.jsonl`, never the entity's name; they wrap anywhere at phone width.

See `styled-screens/allocation.html`, `styled-screens/reports.html`, `styled-screens/settings.html`.

**Tax.** Its own sidebar item, after Allocation; also reached from the Dashboard's Pending tax liability card. One view per entity, with a tab per jurisdiction the entity files in (data-driven, never only Federal) and a tax-year selector. Top card: the status tier badge and a one-line reason, then the two figures side by side, each with its own arithmetic underneath, so they are never read as one sum: **Pending liability** = annualized tax to date − custodial prepaid balance; **Safe-harbor gap** = required payments to date (the lesser safe-harbor basis, cumulative to the latest installment) − the same balance. The tier follows the gap (§ Status tiers). The one action is **Post your payment**, which leads to the imported bank transaction on Transactions — the app never moves money. Below it, for a taxpayer entity, the **Reporting-period close** card; then the year's installments on a track (paid / short / due, label + icon, never colour alone) and the custodial prepaid-tax account card with its GL balance and a link to its register. See `styled-screens/tax.html`.

- **Reporting-period close.** One card per jurisdiction tab. It always shows "Last closed through <date>". At period end a job raises a close-due notification and the card takes a `warning-soft` `Close due` badge; nothing posts until the user confirms. The card shows the arithmetic (annualized tax to date at period end, − accrued through the last close, = true-up), the entry's two legs, and **Confirm <jurisdiction> close through <date>**. The amount is before prepaid, because prepaid stays a separate asset. A fall in the estimate reverses the legs. One entry per jurisdiction, so each tab closes on its own. A skipped period needs no catch-up, and a back-dated import lands in the next close's true-up. A wrong close is fixed by closing that period again, never by Correct entry, so the posted entry offers none. Year end is simply the last close; filing is a separate step. Who closes: an individual, a non-grantor trust, a C-corp or a parent set to Joint filers. A pass-through or grantor entity shows one line in place of the card, "Income here is allocated to its owners, who accrue the tax."
- **Income allocated to you.** A Person holding units in pass-through entities gets a card listing each entity, its classification, the Person's units of the total, and the income allocated year to date by the cap table on each entry's date (a change mid-year splits the year), which is already inside annualized tax to date. It shows totals only and links to no register, because the Person's owner may hold no membership on the entity.

---

## Entities & membership

**Every user owns a default base entity from account creation.** Creating an account also creates a **Person** entity named after the user (`<Name> (Person)`, e.g. "Mosko (Person)"), with the user as its owner. It is the base unit for the user's personal custodial accounts. There is therefore no signed-in state without an entity: sign-in always lands on a dashboard.

- **Landing entity on sign-in:** the last-viewed entity, else the user's own Person entity. Accepting an invitation lands on that entity's dashboard once it takes effect.
- **Any entity may hold accounts.** A base entity (Person, Trust, Business) has no children; a parent may also own accounts directly, so a joint checking account lives in the Household. Further entities are created from Entities.
- **Parent entities roll up whole entities.** A parent (Household; Holding for a holding structure) includes whole entities, base or parent to any depth, never individual accounts, and shows consolidated figures: its own accounts plus everything beneath it, each entity counted once however many paths reach it. An entity may belong to more than one parent (a Business in a Household and in a Holding).
- **Agreeing to a parent accepts its later placement.** Placing a parent inside another parent asks no one beneath it for approval. Every owner beneath is notified: "<entity> is now included under <parent>, because <inner parent> was placed inside it.", then the consent text (§ Access & account safety → Consent text). The notification routes to that entity's Included under list.
- **Adding to a parent.** An owner of both ends reaches it from **Add to a parent** (`layers`) at the foot of an entity's Included under list. It opens a confirmation, "Include <entity> in <parent>?", whose body is the consent text, then one line: a later parent above sees the same totals and the owner is told; the link can be removed from Included under. Buttons: Cancel, **Include in <parent>**.
- **A new member on a parent above.** When an invite to a parent is sent, any role, every owner of every entity beneath it gets one notice per person: "<person> was invited to <parent> as a <role>. <parent> includes your entities <entity>, through <path>, …", the consent text, and **See included under**. A later role raise sends none.
- **Included under.** Every entity card lists the parents above it, read-only and by name only: a direct link carries a `Direct` badge and, for an owner of the entity, **Remove**; an indirect one names its path ("through The Moskos"), because a Person's owner leaves a Holding by leaving the Household inside it. The parent's owner can remove the same link; removal is immediate and needs no confirmation from the other side.
- **Tax classification.** A settable field on every entity's card. Base entities: Individual; Trust, non-grantor or grantor; Business, pass-through or C-corp. Parents: **Joint filers** (the parent accrues its own payable at close) or **Pass-through to members**, the default for a new Household or Holding. A taxpayer entity has a reporting-period close (§ Allocation, Reports & Settings → Tax).
- **Members and cap table.** Every entity card carries one list of its members and holders, two columns: **Access** (Owner / Manager / Viewer, or None) and **Units**, each with its percent of the total. Membership says who may do what; the cap table says who owns how much, and neither derives from the other: a 0-unit Manager keeps the books, and a holder may have no access at all. Order: owner-access members, then other members, then holders with no access, then **Outside owners** (the total less every holder, computed and never typed: real owners the app doesn't track, whose share allocates to no one), then the **total units**. A holder is a Person, Trust or Business, never a parent. A Person holder with no access is offered **Invite as viewer**, in the row and in the save that adds it; an entity holder gets no offer, because membership belongs to people. A Person's own table is implicit, itself at all units, and its card says so with nothing to edit.
- **Founder and pending rows.** The entity's founding owner carries an outline `Founder` badge beside Owner, and the founder alone sees "Founding owner: you" with **Transfer founder** on the card. On a multi-owner entity a requested invite is a members-list row (email, role, outline `Pending approval` badge with `clock`, "Invite requested by <name> · awaiting <names> · expires <date>"), shown to owners only. The section heading carries the count ("2 pending"). § Access & account safety.
- **Former holder.** A purged holder's row reads "Former holder (purged <date>)", italic, with Access None and its units marked "counted in Outside owners"; Outside owners includes them from the purge date and its sub-line says so. Nothing of the purged entity is shown. Owners may type a label, shown as "Your label: <text>" with **Edit label**; the label is a cap-table edit, so on a multi-owner entity it goes through approval. A former holder can never be added again, and the editor offers no units input for it.
- **Editing the cap table.** Owners only; every member reads it, and an owner of a holder sees that holder's row and the total, never the other rows. **Edit cap table** turns the units and the total into inputs, adds **Add holder** (the members' own Persons first, then the editor's other Persons, Trusts and Businesses; anyone else is invited as a member first or stays in Outside owners) and an **Effective from** date. On a multi-owner entity the save becomes a request: **Save change** reads **Request change**, and the proposed split shows as a dashed `.cap-pending` line under the table (split, effective date, who it waits on, expiry, **Withdraw** for the requester) until it applies; while it is open, **Edit cap table** is omitted. Save adds a dated change and never rewrites an earlier date, so income keeps the split in force on its own date; each holder added or changed is notified. **History** lists the changes newest first: the date in force, the split and total, and who recorded it. A correction is a new change at the same date. The creation form shows the table preset to 100 units, all held by the creator's Person from the creation date, for a Trust, Business, Household or Holding.
- **Cap-table refusals.** A failed check saves nothing and leaves the editor open with the entries as typed, the message under the field (destructive-ink text, `aria-describedby`, the input `aria-invalid`): "Can't save: units exceed the total on <date>." · "Can't save: this would make an entity its own holder." · "Can't save: ownership chains deeper than one entity aren't supported yet." No message names an entity the editor cannot see.
- **Access is explicit membership only** (owner / manager / viewer), never inherited through a roll-up in either direction — flow 5.7.

**Gross and economic (POLY-1.1).** Every parent view (Dashboard, Reports and Entities with a parent selected) carries a **Gross / Economic** toggle in the Tabs idiom, Gross by default. Gross is the roll-up as it stands. Economic multiplies every figure by the viewer's weight in its entity: their own Person at 100%, another Person at 0%, any other entity at their units' share plus their share through an entity that holds it; Dashboard and Reports then close on **economic net worth**. It weights exactly the entities the gross view shows for that parent, each once, and adds none, so it reveals nothing the gross view does not. An entity weighing 0% stays listed, at zero, never hidden. On Entities, which shows no money, Economic adds the viewer's weight to each circle.

**The drill-through boundary.** A parent's viewer sees the parent's consolidated figures, and every figure stays clickable. A parent's own accounts open their registers as usual. Drilling into a figure that comes from an included entity the user holds no membership on opens a **boundary panel** in place of that entity's register: the entity's name and type badge, the text "Included from <entity>. You don't have access to that entity's ledger.", and a way back. No number is greyed or made unclickable, and nothing is shown from beyond the boundary beyond the figure the parent already showed.

**The entity switcher** (header entity selector) is always present: every user holds at least their own Person entity. It lists every entity the user holds membership on, base and parent, with each parent's included entities nested beneath it to any depth; an entity in two parents is listed under both. An included entity the user has no membership on is listed with a lock, and selecting it opens the boundary panel.

**Roll-up map (Entities).** A card above the membership list draws every entity the user holds membership on as a **Pack** (LayerChart `Pack`, d3.pack, for frontend-lead): parents as `--muted` circles, nested to any depth, each holding its entities: base entities as `--card` circles, a nested parent as a `--muted` circle inside it; each circle's 3px stroke is its entity type's categorical slot (Person `--cat-1`, Trust `--cat-2`, Business `--cat-3`, Household `--cat-4`, Holding `--cat-5`), edged by a 1px `--cat-edge` hairline, with the type icon and label beside it, so colour is never alone; an entity in no parent sits at top level. A parent holding accounts itself shows "N own accounts" under its name. An entity in several parents is drawn once in each, with an "also in <parent>" chip, across levels; there is no overlap geometry. Each circle shows the type icon and label, name and role badge, and switches to that entity on click; the current entity carries a `--ring` outside a 3px `--card` gap, so it never merges with a green Person stroke. **Circles are equal in size per level:** the map shows structure, not wealth. Sizing by balance would shrink small entities past legibility and would leak magnitude across the access boundary. The membership list below stays the accessible fallback, each card with an Includes line and an Included under list. Dashboard roll-ups may likewise list an included entity under each parent it belongs to.

See `styled-screens/entities.html`.

---

### Invitations and role offers

**More access is always an offer the person accepts.** An invitation to a new member and a higher role for a member are one thing: an owner offers a role on an entity to one email address, and the person accepts it. Lowering a role and removing a member stay the owner's direct actions. Flow: index.html 5.17.

- **Accepting.** **Accept**, signed in as the invited address, then **Confirm it's you** (password and code, a passkey, or a backup code; a check from the last 5 minutes counts). A Google- or GitHub-only account confirms with a passkey, or the code on a sign-in under 5 minutes old, else **Sign in again to confirm**, and comes back to the invitation (below). Without multi-factor authentication, Accept binds the invitation and opens the set-up dialog, whose emailed code is the check; the role takes effect when set-up is done. Opening a link never acts. **Signing in again, and coming back.** When Confirm it's you asks a Google- or GitHub-only account to sign in again, the browser tab keeps where the check was for (Entities, or this invitation as View offer opens it, from a fixed list) and the action still to press; the address carries no action. Sign in shows "**Sign in again to finish.** Use the same account. Nothing has changed yet …" (`login.html#confirm-again`). Signed in as the same account, the person lands back on that page with the same confirmation open and "**You’re signed in again.** Nothing has changed yet." above it (`entities-access.html#lower-returned`, `invitation.html#invite-returned`). Pressing it opens Confirm it's you once, with no password field: the code, a backup code or a passkey (`#lower-returned-you`, `#invite-returned-confirm`); a sign-in does not count as the check. Passing it applies the action. The tab forgets the action once it is used, on Cancel, after 10 minutes, or on a sign-in as another account. If the target changed meanwhile, the page says what it is now and nothing applies.
- **The invitation page** (`/invitation`, `invitation.html`). Login's split layout, pane widened to 520px (`.auth-form-inner--wide`). Signed out: "You’ve been invited to Polycarpic" and two side-by-side cards (`.factor-choice.invite-fork`: I’m new here → Sign up; I have an account → Sign in), naming nothing. Signed in as the invited address: title naming the inviter and the entity, the terms as a description list (`.offer-terms`: Role with its sentence, Your role now for an offer, From, Expires), one line on what Accept asks, **Accept** (primary, full width) and **Decline** (outline), and "Signed in as … Not you? Sign out". An owner offer adds the duties note (`.auth-note`, `info`). One caution note, naming nothing, for every link that cannot be used, including the wrong account, shown only once signed in, with "You’re signed in as …" and Sign out. Signed out, every link, live, dead or garbled, gets the two cards and the page reads nothing; a dead one is refused at Sign up with the same note (`sign-up.html#link-dead`), nothing created.
- **Role sentences.** Viewer: "Sees balances, activity and reports. Cannot change anything." Manager: "Records and edits transactions and accounts. Cannot change who has access." Owner: "Everything a manager does, plus inviting and removing members and closing the entity." The same text on the invitation page, in the Invite and Offer role dialogs and in the emails.
- **Entities screen** (`entities-access.html`). **New entity** (primary, page head) opens a dialog: Name, Type as five cards (`.factor-choice.type-choice`, Person / Trust / Business / Household / Holding, one line each), Tax classification. It opens with no type selected and no Tax classification field; **Create entity** is `aria-disabled`, described by "Choose a type." under the form, until a type is chosen, and Tax classification then appears with that type's default (`#new-entity-start`). Cards are ordered your own Person first, then by name, ignoring case; the switcher uses the same order. Each entity card lists its members (`.member-list` of `.member-row`: avatar, name with an optional `.member-sub` line, role badge, `.member-buttons`, row menu `more-horizontal`). Role badges: Owner `badge-default`, Manager `badge-secondary`, Viewer `badge-outline`; Founder `badge-outline badge-sm`. Owners see an **Invitations** list under its own eyebrow with one status line per address. A viewer sees only their own row.
- **Row menu.** **Offer a role** (`arrow-up`, only roles above the member's), **Lower to …** (`arrow-down`), **Remove from <entity>** (`user-x`, destructive). Lower and Remove confirm once, then open Confirm it's you ("Lowering <member> to <role> on <entity> needs a fresh check.", **Confirm and lower**; "Removing <member> from <entity> needs a fresh check.", **Confirm and remove**, destructive), skipped after a check in the last 5 minutes; Cancel at either step changes nothing and shows nothing. Then the change applies at once, withdraws any open offer to that member, and a `role="status"` line confirms it ("<member> is now a viewer of <entity>." / "<member> was removed from <entity>."). On an entity with two or more owners, Invite member, Offer a role on every row, and owner-row actions are `aria-disabled` with their reason as a visible line; Lower and Remove on a non-owner row stay available. A Google- or GitHub-only account that has to sign in again for the check comes back to Entities with the same confirmation open (§ Invitations and role offers → Accepting, `#lower-returned`). When the member changed while the owner was signing in, nothing applies and the same status line reads "Nothing was changed. <member>’s access on <entity> changed while you were signing in." (or, with no name to show, "Nothing was changed. That member’s access changed while you were signing in; check the list below."), with Lucide `info` in `--muted-foreground`, never the check: the check is kept for a change that applied.
- **Dialogs.** Invite member: Email, Role as three stacked cards (`.factor-choice.role-choice`), the next-step sentence; Send invite → Confirm it's you → "Invitation sent to <address>. It expires after 7 days." (`.inline-confirm`, `mail-check`, `role="status"`). Offer role: the roles above the member's, "They’ll be asked to accept, by email and in Polycarpic. Until then they stay <role>. The offer expires after 7 days."; an owner offer adds the caution note on shared ownership before Send. Withdraw confirms once.
- **Statuses** (owner only, words not colour): Sent · expires <date>; Accepted, waiting for multi-factor authentication; Declined <date>; Expired <date>; Cancelled: the entity now has two owners; Couldn’t join: the new-account limit is reached. A member's open offer: Offered <role> · expires <date>; Accepted <role>, waiting for multi-factor authentication. The offer line is shown to owners, and to the member on their own row; managers and other viewers do not see it.
- **Notices to the owner who sent it** say whether an invitation or a role offer was meant. An invitation names the invitee by address (they are not a member); a role offer names the member as the members list does:

| Event | Invitation | Role offer | Meta | Action |
|---|---|---|---|---|
| Accepted | <address> joined <entity> as a <role>. | <name> accepted your offer of the <role> role on <entity>. | Joined · <date> / Accepted · <date> | none |
| Declined | <address> declined your invitation to <entity>. | <name> declined your offer of the <role> role on <entity>. | Declined · <date> | Open Entities |
| Cancelled (two owners) | Your invitation to <address> for <entity> was cancelled: <entity> now has two owners. | Your offer of the <role> role to <name> on <entity> was cancelled: <entity> now has two owners. | Cancelled · <date> | none |
| Couldn’t join | <address> couldn’t join <entity>: the new-account limit is reached. Ask the person who runs Polycarpic to raise it, then re-invite. | does not occur (a member already has an account) | Couldn’t join · <date> | Open Entities |

- **Finding an offer in the app.** Notifications (`.notif-panel`, opened from the avatar popover; full width less 12px on a phone, as a bottom sheet; on the waiting page, which has no avatar, "Decline one" opens it centred in the viewport at desktop as a modal over a scrim, Esc or a click outside closing it and returning focus to "Decline one"): one notice per open invitation or offer with View offer, Accept, Decline. Banners (`.link-health-banner.second-step-banner`): on the person's own dashboard for an invitation, on the entity's dashboard for a role offer, and for an accepted invitation waiting for set-up. The member's own row: "Offered <role> by <inviter> · expires <date>". Nothing before sign-in.
- **Emails.** Fixed text; the inviter's display name and the entity's name are the only variable parts (plain text, control characters stripped, length-capped, never links). One link, to the invitation page. Wording in index.html 5.17; drawn in `invitation-email.html`.
- **Limits.** Invitations and offers expire after 7 days (an accepted one waiting for set-up does not). One live offer per member per entity. A per-entity cap on live invitations and a per-owner daily send cap answer "You’ve sent as many invitations as you can for now. Try again tomorrow." The new-account cap is checked at account creation: Sign up's `#cap` note, and the owner's "Couldn’t join" status.

## Access & account safety

The moments where the app asks for more than a click: multi-factor authentication, consent to a parent, co-owner approval, the founder, account deletion and export. Every confirmation here is the `.je-modal` dialog surface (title, one-line subtitle, body, Cancel left of the action); every status is an outline badge with a label, so colour never carries it alone. Flows 5.11–5.13.

### Multi-factor authentication

- **Who.** Required for anyone holding any role on an entity, viewer included, except the owner role on a user's own Person while it is unshared (no other member, not linked under a parent). So a member of a shared entity has it, unless an operator has just reset it; until they set it up again they are held at set-up and reach no other page. The first action that needs it stops at **Set up multi-factor authentication first**, below. Methods: an authenticator app (TOTP) or a passkey, plus ten single-use backup codes. Signing in with Google or GitHub exempts no one.
- **The first method is anchored on the account email.** Setting up a user's first method, Sign up included, takes the password and then a code sent to the account's email, because a stolen password alone must not be able to choose the factor. Once a method exists, adding or removing one uses Confirm it's you with the existing method.
- **Set up.** By anyone without it who accepts an invitation: Accept opens the set-up dialog, and finishing it seats them; left unfinished, `/passkey-offer#invitation-waiting` brings it back at each sign-in (§ Invitations and role offers); after a sign-in that used no passkey, as an offer (`passkey-offer.html`, index.html flow 5.16); at the first action that needs it (the interstitial below); and from Settings.
- **"Set up multi-factor authentication first".** A user with no multi-factor authentication whose only role is owner of their own unshared Person signs in and views freely, shared entities included. The Entities page carries a message with **Set up multi-factor authentication**, and the first real action opens the set-up dialog in place of the action's own next step: **Create entity** for a Trust, Business, Household or Holding; the first **Invite member** on their own Person; and any step-up action (export, purge, granting access, linking a bank). Deleting the account takes its own path (§ Account deletion). Title "Set up multi-factor authentication first"; the subtitle names the action and why ("Creating Family Trust makes you its owner. Owners confirm sign-ins with multi-factor authentication, so a stolen password alone can't reach the books."). The body runs in three steps under the same title and subtitle, each headed "Step N of 3 · …" in `card-sub`:
  1. **Your password**, footer Cancel, **Continue**. A user without one is sent to Google or GitHub to sign in again.
  2. **Check your email.** "We've asked for a code to be sent to <masked email>. It can take a few minutes. This confirms it's really you before multi-factor authentication is first set up." The words are the same whether the code was sent or the send cap held it back. A send that failed is told apart, on step 1, by its own line (the set-up dialog's `#email-not-sent`). A 6-digit `code-input` ("Code from the email"), then "This code works for 10 minutes, once, in this window. Didn't get it? Check spam, or send a new code, which asks for your password again." with **send a new code** as a link back to the password step, its field empty (the service checks the password on every send, and the page keeps none); a new code replaces the last one, and sending again always reads the same, whether or not a send was held back (SECURITY §4.1: 3 sends per 15 minutes). A wrong or expired code, or one from another sign-in, sets `aria-invalid` on the field with the `cap-error` line "That code is wrong or has expired. Check the latest email, or send a new code. After 5 wrong tries a code stops working." Footer Cancel, **Continue**. The code is asked for before any QR code or passkey prompt appears.
  3. **Choose your method:** the set-up dialog's method step (the two radio `.fork-card`s; for the app, the QR code with the key typed out and the 6-digit check). Footer Cancel, **Turn on and continue**.
   Ten backup codes follow, shown once, then the action continues with what was entered before it. The set-up counts as the fresh check (password, emailed code and the new method's own proof), so a step-up action runs without Confirm it's you, and the 5-minute window starts from it. Cancel abandons the action with nothing set up and nothing changed. Flow 5.11.
- **Settings → Sign-in and multi-factor authentication** (per user, `#second-step`): the status (`positive-soft` `On` badge with `shield-check`; with none set up, an outline `Off` badge and **Set up multi-factor authentication**, which opens the set-up dialog below; `settings.html#second-step-off`), each method with its added date and **Remove**, **Add passkey**, the backup codes with **Make new codes** (the count left is not shown, because the codes are stored encrypted and cannot be counted), and **Change password** ("Changing it signs you out everywhere else."). Change password opens a dialog titled "Change password", subtitle "Changing it signs you out everywhere else.": **Current password** (`current-password`), **New password** (`new-password`, placeholder "At least 10 characters", help line "Very common passwords aren’t accepted."), **New password again**, footer Cancel and **Change password** (`settings.html#change-password`). Refusals: current password wrong, "That password didn’t work. Check it and try again."; the two differ, "The two passwords do not match.", checked before sending; too short, too long and on the common list, with the words of DESIGN 5.15 Choosing a password (`settings.html#change-password-common`); too many tries, "Too many attempts. Wait a minute and try again." The message sits under the field it concerns, in place of its help line. Done: the dialog closes and the row's help line reads "Password changed. Every other device is signed out." While the user holds any role, viewer included, on an entity other than their own unshared Person, the last method has no Remove; its help line reads "Your only multi-factor authentication method, so it can’t be removed while you share an entity with others. Add another method first." and the row offers **Add passkey** and **Add authenticator app** (`settings.html#last-method`). **Make new codes** asks Confirm it's you, then shows ten new codes once, as at set-up; the old ones stop working. **Add authenticator app** opens the set-up dialog's app steps (the QR code and 6-digit check, then the ten backup codes when the account has none), titled "Add an authenticator app" with the subtitle "A 6-digit code from an app on your phone, for when your passkey isn’t at hand.", no step counter and no method cards; the QR step's button reads **Add the app** (not "Turn on multi-factor authentication", which is already on); it ends on "Your authenticator app is added. It works for sign-in a day after you added it. We’ve emailed you about it." **Confirm it's you** on an account with no password asks for the authenticator code (or a passkey) with a sign-in under 5 minutes old; with an older sign-in it shows "Sign in again to confirm it's you." and **Sign in again**; a wrong code there reads "That code didn't work. Check it and try again." and never mentions a password. **Add passkey**, **Add authenticator app**, **Remove** and **Make new codes** each need a fresh check: in the 5 minutes after a first set-up they run directly, and otherwise they open Confirm it's you. While codes are paused, the authenticator app row carries an outline `Paused` badge with `clock`, its help line says so without any time, and Remove is disabled until the pause ends (SECURITY C-88; `settings.html#second-step-paused`).
- **The set-up dialog** (`second-step-dialog.html`, shown over Settings). One `.je-modal` dialog, 520px wide, opened over whatever page the user is on: from Settings → **Set up multi-factor authentication**, from the Entities message ("Shared entities need multi-factor authentication. Set one up to create a Trust, Business, Household or Holding, or to invite someone to your Person." with **Set up multi-factor authentication**, `entities.html#second-step-first`), and from any action that needs it, which then goes on with the action. There is no set-up page: the sidebar and every page behave as usual behind the dialog, and nothing about an entity can start until it is done. Title "Set up multi-factor authentication" ("Set up multi-factor authentication first" with the action in the subtitle when an action opened it); each step headed in `.auth-step` ("Step N of 3 · …"); footer Cancel (ghost) left of the action, closing the dialog with nothing changed. Focus starts in the first field; Esc is Cancel until the method is on. The states:
  1. **Your password** (`#password`). An account with no password shows no password field anywhere in the dialog: step 1 reads "Confirm it’s you" and "You sign in with Google, so there is no password to type. You signed in a few minutes ago, and that counts as this check." (`#no-password`; the provider named is the one the account is linked to, "Google or GitHub" when both). More than 5 minutes after that sign-in, the step shows the info note "You sign in with Google, so this check needs a sign-in from the last 5 minutes. Sign in again, and this set-up opens straight after." with **Sign in again** (`#recent-sign-in`). If the email with the code could not be sent, step 1 stays, the password is cleared, and a caution note reads "The email with your code couldn’t be sent just now. Nothing was changed. Wait a minute, enter your password and try again." with **Send the code** (`#email-not-sent`). What step 1 shows for each answer to sending the code; only the send-failure answer says a send failed, and no answer names a rule, a count or a time:
     - sent, or held back by a send rule (200), and the per-address cap (429 `mail_capped`): the emailed-code step, as sent;
     - the send failed (502 `mail_send_failed`): `#email-not-sent`, the password cleared;
     - no mailer (503 `mailer_unavailable`): `#no-mail`;
     - the server busy (503 `AUTH_BUSY`): the server-busy note of index.html 5.15, the password cleared and focused, the button held for 3 seconds;
     - any other 429: "Too many attempts. Wait a minute and try again.", the password cleared;
     - a wrong password (403 `invalid_password`): "That password isn't right."; a stale sign-in on an account with no password (403 `recent_sign_in_required`): `#recent-sign-in`;
     - anything else (a 500, no answer): "That didn’t work, and nothing was changed. Try again in a minute.", with no detail.
     On an account with no password, no line mentions one: the emailed-code step's resend reads "Didn't get it? Check spam, or send a new code." and `#email-not-sent` reads "**The email with your code couldn’t be sent just now.** Nothing was changed. Wait a minute and try again." with **Send the code**. Cancel is the same for everyone: an invitee who cancels keeps an invitation waiting, a user with locked entities keeps them locked, and a user with a reset pending is brought back to the set-up page. On a server that cannot send email (`#no-mail`), Continue on step 1 is answered before the password is checked or anything is counted, and the step shows one fixed `.auth-note`: "Codes can't be sent from this server yet, so multi-factor authentication can't be set up. Ask the person who runs Polycarpic." It shows no password field, no retry and no error text; its one button is **Close**. Nothing offers another way to get the code.
  2. **Check your email** (`#email`, `#email-error`): the same words, field and error line as the interstitial. After a reload the masked address is not known again, so the line reads "your account email". Resending asks for the password again.
     **Two codes** (`#reset-code`, `#reset-code-error`): while an operator reset is pending, step 2 is headed "Step 2 of 3 · Two codes" and reads "Your multi-factor authentication was reset by the person who runs Polycarpic, so this needs two codes: one we’ve asked to be emailed to <masked email>, and one they read to you on the phone call they make to you." Fields in this order: "Code from the email", then "8-digit code from the call". One **Continue** sends the read-out code first and the emailed code after it (a mailed code confirmed first would be refused); a refused read-out code leaves the emailed code unsent and kept. The read-out field: (`code-input`, numeric, spaces allowed, placeholder "0000 0000"), help "It works for 30 minutes. Only the person who reset your multi-factor authentication reads it to you, on a call they place. Never give it to anyone who asks for it.", then "Didn't get the email? Check spam, or send a new code, which asks for your password again. Not on the call any more? Ask them to call you back and reset your multi-factor authentication again; that gives a new phone code." A read-out code is never resent. Every refusal of it reads "That code didn’t work. It may be mistyped, more than 30 minutes old, or tried too many times. Check it with the person on the call; if it still fails, ask them to reset your multi-factor authentication again."
  3. **Choose your method.** Passkey first, then Authenticator app. Passkey card: "Face ID, your fingerprint or your device PIN. Nothing to type, and it signs you in without a password." App card: "A 6-digit code from an app on your phone, typed after your password." Under the passkey step: "Your device asks for Face ID, your fingerprint or its PIN next. Using a security key instead? It needs a PIN of its own; if it has none, your browser helps you set one." Authenticator app (`#app`): "Your password, again" (absent on an account with no password) (the dialog keeps none from step 1; it unlocks the QR code) and **Show the QR code**; then (`#app-scan`) the QR code, drawn in the browser, the key typed out with **Copy key**, the 6-digit check and **Turn on multi-factor authentication**; after it succeeds the QR and key are gone for good; a wrong check (`#app-error`) reads "That code didn't match. Enter the newest code your app shows; each lasts 30 seconds. If it still fails, check that your phone sets its clock automatically." Passkey (`#passkey`): **Name this passkey** (prefilled from the device, e.g. "MacBook Touch ID") and **Create passkey**; while the browser's prompt is open (`#passkey-wait`) the dialog shows a static `key-round` disc and "Follow your browser's prompt to create the passkey." (`role="status"`, no spinner); a closed or failed prompt (`#passkey-error`) reads "The passkey wasn't created. The prompt may have been closed, or this device can't make one. Try again, or choose Authenticator app."
  4. **Save your backup codes** (`#backup-codes`), headed "Last step": ten codes in `.backup-codes` (`xxxxx-xxxxx`, two columns, an ordered list), **Copy all** and **Download (.txt)**, then the check "I have saved these codes somewhere safe, away from this device."; **Finish** is disabled until it is ticked, and there is no Cancel or Esc here, because the codes are already valid. "This is the only time they are shown." Only the authenticator app path has them. A passkey ends on `#done-passkey`, with no codes and the line "A passkey has no backup codes. To get them, add an authenticator app in Settings."; the passkey step says so before the browser prompt.
  The emailed code opens a 10-minute window. Past it, the dialog restarts at the password (`#restart`): "This set-up took longer than 10 minutes, so for your safety it starts again from your password. Nothing was turned on." Finish ends on `#done`: "Multi-factor authentication is on. From now on, every new sign-in asks for a code from your app." and **Done**; a passkey ends on `#done-passkey`: "Your passkey is set up. Next time, choose **Sign in with a passkey** and use Face ID, your fingerprint or your device PIN. No password needed." and **Done**. **Done** which closes the dialog (Settings now shows `On`) or goes on with the action that opened it. It claims no email.
- **Settings → Sign-in: Google and GitHub.** One row per configured provider, Linked (with **Unlink**) or Not linked (with **Link …**); both run Confirm it’s you; the last way in cannot be unlinked; each link and unlink is mailed to the account. Copy and states: `index.html` flow 5.15; `settings.html#provider-linked` (`/settings?link=ok`), `#provider-link-refused` (`/settings?link=refused`), `#provider-unlink`, `#provider-last`.
- **Locked entities** (`entities-locked.html`). A user with no multi-factor authentication who holds any role on a shared entity, with no operator reset pending, uses their own Person as usual; every shared entity is locked until set-up, and no page redirects. The database tells web only how many are locked, so there is one locked item with the count, never a row per entity. It has a dashed edge, a `lock` icon and the word "Locked", ink `--muted-foreground` at full opacity (no opacity dimming). Selector: the Person, one `aria-disabled` `.entity-row` with `.entity-avatar-locked` ("4 locked entities", "Set up MFA to open them"), then **Set up multi-factor authentication** and Manage entities. Entities: a `.second-step-banner` with the count and **Set up multi-factor authentication**, and one `.entity-card.is-locked` with **Set up MFA**. The roll-up map, when built, draws no locked node and a `.pack-count-locked` line under it. With nothing usable, the selector reads "No entity" and entity pages show a `.page-status` set-up prompt. A locked id in a URL answers as an id the user never held (another entity opens, or Page not found). After Done the data loads again in place and a `.banner-done` status line takes focus. Exact words, accessible names and phone layout: `index.html` flow 5.11, Locked entities.
- **Multi-factor authentication reset** (`second-step-required.html`). While an operator reset is pending, the user lands on Settings → Sign-in and multi-factor authentication inside the app shell and every other page sends them back there; no entity opens, so the selector shows their Person's name, disabled. The message: "**Your multi-factor authentication was reset.** To set up a new one you need your password, a code we email you, and a code the person who runs Polycarpic reads to you on the phone call they make to you. Until then, only this page opens." The panel shows the outline `Off` badge with **Set up multi-factor authentication**, which opens the set-up dialog (`#dialog`), and a **Log out** row: "Set it up later. Signing in again brings you back here."
- **Sign in, multi-factor authentication: `/sign-in/second-step`** (`sign-in-second-step.html`). A bare split page like Sign in, for a user with multi-factor authentication, after the password or Google or GitHub. Every new sign-in asks; a signed-in browser asks nothing more until its session ends, and there is no remember-this-device control. It is reached only past the first step, so its words say nothing about the account that the password did not. States:
  - `#code`, the first view. The page is the same for every caller (SECURITY 4.1): no email, no list of the account's methods, no hint of which one it has, and no wording that says "your" method; so both methods are offered at once, with equal weight, in neutral words. Title "Multi-factor authentication"; subtitle "One more check that it’s really you. Use a passkey, or a code from an authenticator app." Then, as on Sign in, **Use a passkey** (full-width `btn-dark`, `key-round` mark) with its help line under it, tied by `aria-describedby`: "Face ID, your fingerprint or a PIN."; the "or" divider; the field "Code from an authenticator app" (a 6-digit `.code-input`, `autocomplete="one-time-code"`) and **Continue** (full-width `btn-default`); then **Use a backup code** and "Lost every method? The person who runs this instance can reset your multi-factor authentication." No field takes focus on arrival, so neither method is presented as the expected one; Tab order is Use a passkey, the code field, Continue, Use a backup code. A wrong code (`#wrong`) sets `aria-invalid` on the code field with "That code didn't work. Check it and try again." under it. A passkey that fails (`#passkey-failed`: the prompt refused, closed or timed out, or the server refuses it) returns to this view with "That passkey didn’t work. Try again, or enter a code." (`cap-error`, `role="alert"`) under the passkey help line, added to the button's `aria-describedby`; the code field is untouched. Both messages name no cause. The page shows no count of tries left.
  - `#backup`: "Use a backup code", "Enter one of the ten codes you saved when you set up multi-factor authentication. Each works once.", a `mono` text field (`xxxxx-xxxxx`, `autocomplete="off"`), **Continue**, and **Use a passkey or an authenticator app**, back to `#code`. A wrong or used code (`#backup-wrong`) reads exactly as a wrong authenticator code: "That code didn't work. Check it and try again."
  - `#passkey`: the browser's prompt is open; the static `key-round` disc, "Follow your browser’s prompt to use a passkey.", **Use a code instead** (back to `#code`), and "Nothing happened? The passkey may be on another device. Use a security key, or a code from an authenticator app."
  - `#locked`, codes paused (SECURITY C-88: after 10 wrong codes across sign-ins, codes and backup codes pause for 15, 30, 60 … minutes, up to 24 hours). Title "Codes are paused", "Too many wrong codes were entered for this account.", then a caution `.auth-note--caution` with `clock`: "**Codes are paused for this account.** They work again in under an hour. Use a passkey, or try again then." The band is one of three, as the service reports it on the lock refusal, and the note reads exactly: `under_an_hour` "**Codes are paused for this account.** They work again in under an hour. Use a passkey, or try again then."; `a_few_hours` "… They work again in a few hours. Use a passkey, or try again then."; `up_to_a_day` "… They work again within a day. Use a passkey, or try again then."; no band "**Codes are paused for this account.** Use a passkey, or try again later." The note carries no sentence about pauses growing: the band already says when to come back, and a rule about doubling gives the real user nothing to act on. One state for every user: never a clock time, the exact length, the tries left or how many pauses came before, and never whether a passkey is set up. **Use a passkey** is always the primary action; a user without one gets the passkey failure. It adds "If this wasn't you, someone may know your password. Tell the person who runs this instance." (the operator can reset multi-factor authentication and sessions; it points at nothing the user may lack, such as a password change) and **Back to sign in**.
  - `#expired`, the held sign-in ended (10 minutes, or 5 wrong codes on it): "Sign in again", "For your safety, this sign-in stopped after 10 minutes or 5 wrong codes. Nothing was changed.", **Start again**, to Sign in. Every caller without a held sign-in gets this same state, so the page says nothing about whether an account exists or what it has set up.
- **Step-up: "Confirm it's you".** For a user with multi-factor authentication, before export, purge, granting access or changing a role (lowering included), removing a member, accepting an invitation or a role offer, linking or unlinking a bank, answering, forcing or confirming a co-owner request, transferring the founder role, removing a second-step method and deleting the account, unless the user was checked in the last 5 minutes; a first set-up just completed in this session counts as that check. Under the fields, **Use a passkey instead** (`key-round`) and **Use a backup code** (`list-ordered`) are a matched pair of quiet buttons (`.alt-methods`): one baseline, no separator, stacked one per line on a phone. Subtitle names the action ("Exporting Mosko (Person) needs a fresh check. You won't be asked again for 5 minutes."). Body: password, then the 6-digit code; **Use a passkey instead** and **Use a backup code** beneath. A user without a password (Google or GitHub only) is sent to that provider to sign in again, then asked for the code. Cancel abandons the action with nothing changed. Focus starts in the first field; Esc is Cancel. After a refusal both fields are cleared, the single message "That password or code didn't work. Check both and try again." shows above them (`role="alert"`, named by both fields), and focus returns to the password. It names neither: the password does not outlive its own request, and a refused code is of no further use. A wrong backup code reads and clears the same. **Use a backup code** swaps the code field for a `mono` Backup code field. While codes are paused the body is the caution note the caution `.auth-note--caution` with `clock`: "**Codes are paused** after too many wrong codes. Try again later." It names no band: the band belongs to the held sign-in alone, "Use a passkey if you have one; it still works.", and the action is **Use a passkey**. The options follow the user's methods: with an authenticator app, password and code, plus **Use a passkey instead** when a passkey exists; with a passkey only, one line ("Your browser asks for Touch ID, Face ID or your security key.") and **Use your passkey**. A refused or closed passkey prompt keeps the dialog open with "That passkey didn't work. Try again." (`cap-error`, `role="alert"`), the action **Use a passkey** to retry, and, for a user who also has an authenticator app, **Use your authenticator app** as a link above the footer, which swaps to password and code. Like a wrong code, it does not say why the passkey failed. After a pass the action runs as a new request. Settings mounts it on Add passkey, Remove and Make new codes whenever the last check is older than 5 minutes; export, purge and the other step-up actions mount the same dialog. References: `settings.html#step-up-states`.

### Consent text

One fixed block, `.consent-text` (muted panel with a `--ring` left rule), used verbatim wherever an entity joins a parent's audience: the Add to a parent confirmation, the placement notice and the new-member-above notice. `<parent>` is the only variable.

> Members of <parent>, and of any parent above it, see class and category totals for this entity for any period.
> For a small entity, that effectively reveals individual amounts and their dates.
> Nothing else is shown: no payee, memo, account or counterparty.

The wording is a security requirement (SECURITY C-25): no screen paraphrases or shortens it, and a change to it needs a security review. Parent views keep any date range selectable; no date picker snaps to whole months or quarters.

### Notifications

Each is a `.notice` row: icon, a bold first sentence that says what happened, detail, a meta line (kind · date), and at most two actions on the right. They open from the avatar popover's Notifications entry. Copy, with the styled screen's names:

| Notice | To | Text | Actions |
|---|---|---|---|
| Placement | every owner beneath | "**Mosko (Person) is now included under Mosko Holdings**, because The Moskos was placed inside it." + consent text | See included under |
| New member on a parent above | every owner of every entity beneath, once per person | "**Alex Rivera was invited to Mosko Holdings as a viewer.** Mosko Holdings includes your entities Mosko (Person), through The Moskos, and Mosko Consulting LLC." + consent text | See included under |
| Approval request | every other owner | "**Sam Mosko asks to invite jo@example.com to The Moskos as a manager.** The invite is sent once every other owner approves." Meta: "requested Nov 7 · expires Nov 21 unless every owner approves" | Approve · Decline |
| Reminder, day 7 | owners who have not answered | "**Reminder: 7 days left** to answer Sam Mosko's request to …" / "A request nobody answers expires as declined on Nov 21." | Approve · Decline |
| Outcome | every owner | "Your request to … was approved and applied." · "… was declined by Sam Mosko." · "… expired on Nov 21 without every approval." | — (founder: Force removal, below) |
| Requester confirm | the requester | "**Every remaining owner has approved** your request to … One approver stopped being an owner before it applied, so it waits for you to confirm." | Confirm and send · Withdraw |
| Forced | every owner, the target included | "Mosko forced Sam Mosko's removal from The Moskos after Sam Mosko declined." | — |
| Founder transferred | every owner | "Mosko transferred the founder role for The Moskos to Sam Mosko." | — |
| Former holder | each owner of each entity whose cap table named it | "**A holder on Mosko Holdings' cap table was purged.** It now reads "Former holder (purged Oct 2, 2026)", and its 15 units count as outside owners from that date. You may add a label of your own." | Open cap table |

Approve, Decline, Force removal and Confirm each pass through Confirm it's you. Pending requests, an invitee's email included, are shown to owners only.

Two emails go to the account's address, outside Notifications:

| Email | When | Subject | Body line |
|---|---|---|---|
| Code | a first method is being set up without one, or an account with no multi-factor authentication is being deleted | "Your polycarpic confirmation code" | "Enter 482913 to confirm it's you, or open the link below in the same browser. It works for 10 minutes, once. If you didn't ask for it, someone may have your password: change it now." |
| Multi-factor authentication first set up | the first method is turned on | "A second sign-in step is now on" | "An authenticator app was set up as your multi-factor authentication on Nov 8, 2026. If this wasn't you, contact the person who runs this instance." |

The method named is the one set up (authenticator app or passkey). The code email's link only confirms the code in the session that asked for it; neither email carries a link that signs anyone in. Both go to the current, verified address, never to a pending new one.

### Co-owner approval

- **What waits, on an entity with more than one owner:** inviting a member or raising a role (a raise to manager or owner for a member without multi-factor authentication is refused, never held); removing or demoting a co-owner; any cap-table edit, a former holder's label included. Removing a viewer or manager, and lowering or giving up one's own role, act at once. A sole owner acts alone, including adding the first co-owner.
- **Badges.** `Pending approval` (outline, `clock`) on a pending members-list row and on the cap-table pending line; the card heading counts them ("2 pending"). `Founder` (outline, small) beside the founder's Owner badge.
- **Invite dialog.** Email and Role. On a multi-owner entity the subtitle reads "<entity> has two owners, so the invite is sent after <names> approve." (or "approves" for one), the button reads **Request invite**, and the body states the window: "Every other owner has 14 days to answer, with a reminder at day 7; a request nobody answers expires as declined." It also says owners and managers set up multi-factor authentication when they join, and that owners of every entity a parent includes are told when the invite is sent. On a sole-owner entity: no subtitle, **Send invite**.
- **Expiry wording.** A pending row and line always carry "expires <date>"; the reminder says "7 days left"; an expiry reads "expired on <date> without every approval". The requester may ask again; after an expiry, once per 7 days.
- **Force removal.** Offered to the founder alone, on the notice of a declined or expired request to remove or demote a co-owner (**Force removal** or **Force demotion**). Confirmation: "Force Sam Mosko's removal from The Moskos?", subtitle "Sam Mosko declined this request on Nov 9.", body "As the founding owner you can apply it anyway. Sam Mosko loses owner access at once. Sam Mosko and every other owner are notified, and the change is recorded in the audit log. You confirm with your multi-factor authentication." Action `destructive`.
- **Transfer founder.** On the entity card, for the founder alone: "Founding owner: you" with the help line "Breaks a deadlock over removing or demoting a co-owner; no other extra power." and **Transfer founder**. Confirmation: "Transfer the founder role for <entity>", a select of the current owners, "You stay an owner. Every owner is notified." Stepping down is this action; a founder cannot give up owner without it.

### Account deletion

Settings → Delete your account → **Delete account…** opens one dialog of choices, in three steps, and applies nothing until **Delete my account** (`destructive`, unavailable until every entity has a choice, then the check again if the last one is more than 5 minutes old). Flow 5.13.

- **The check first, by path.** A user with multi-factor authentication meets Confirm it's you with it. A user with none gives the password, then a code sent to the account's email (the "Check your email" step of Set up multi-factor authentication first, under the title "Confirm it's you", "Step 2 of 2"; `settings.html#delete-no-second-step`), and sets up no method: a departing user gains nothing from a factor used once. Such a user owns nothing but their own unshared Person, so step 1 is empty, step 2 holds that Person with Purge only (it has no other member), and step 3 lists any entity they view.

1. **Name a successor founder** for each entity the user founded that has other owners: a select among those owners.
2. **Entities only you own:** Transfer to a member (who becomes owner and founder) or Purge, after an export; a purge choice shows `Export ready` and the fingerprint line once its export exists. Transfer opens a select of the entity's members, each with their role; a member without multi-factor authentication is listed disabled as "<name> · needs multi-factor authentication", because the new owner must hold owner in force. With no member eligible, **Transfer to a member…** is disabled and the help line reads "No member here has multi-factor authentication, so purge is the only choice. A member who sets one up appears here when you reopen this dialog."
3. **Entities you leave:** named, with "they are notified that you left".

### Export receipt

Export this entity (Settings, per entity, owners) runs after Confirm it's you and leaves a `.receipt`: a `positive-soft` `Exported` badge, the time, who, and the file name; then **Ledger fingerprint**, in mono, as the last Journal ID and a shortened hash ("JE-000214 · 9f3a1c2e…26d17b04"), the full hash in the title and behind **Copy** (`aria-label="Copy the full ledger fingerprint"`); then one line: "The fingerprint covers every posted entry up to the last one named. Keep the file somewhere other than this server: a later check against it shows whether any entry was changed." An entity with no posted entries has no chain head: the fingerprint line reads "Ledger fingerprint: none, no entries are posted yet", with no Copy, and the closing line reads "The file holds the entity's accounts and settings. The first export after an entry is posted carries a fingerprint." The same fingerprint line, either form, appears on each purge choice in account deletion.

See `styled-screens/entities.html`, `styled-screens/settings.html`, `styled-screens/login.html`, `styled-screens/sign-up.html`.

---

## Component inventory

Map to shadcn-svelte's shipped components; install via `bunx shadcn-svelte@latest add <name>`.

| shadcn-svelte component | polycarpic usage |
|---|---|
| **Card** | KPI/stat cards; containment for every section |
| **Chart** (LayerChart, Area) | **Net-worth hero** — single-line area chart, gradient fill, `--chart-1..5` — direct Monarch pattern |
| **Table / custom grouped-row list** | **Grouped account list** (Monarch pattern) — type group header with group delta, rows with sparkline + relative freshness; also plain Table for the account register, lots, and exceptions |
| **Segmented bar + legend** (custom, tokens-driven) | Allocation actual-vs-target, Assets/Liabilities summary — direct Monarch pattern |
| **Badge** | Entity/account/transaction/role badges, safe-harbor status pill, link-health badge, Origin-style signed-% pill on ticker/delta rows |
| **Tabs** | Entity switcher, nominal-vs-inflation-adjusted toggle on time-series views (Dashboard net-worth chart, Reports; never Allocation), Totals/Percent toggle (Monarch pattern), the Gross / Economic toggle on parent views (POLY-1.1), Reports' statement switcher, Tax's jurisdictions, General Ledger's three sections, Custodial Accounts' group-by toggle, Transactions' three stages with count badges (`.tab` + `badge-sm`: `secondary`, `destructive-soft` on Exceptions when non-zero). General Ledger and Custodial Accounts are two nav items, never a tab pair |
| **Sheet / Dialog** | Transaction detail drawer; new-entity/membership dialog; the New connection dialog and the Unlink confirmation (Custodial Accounts › Connections) |
| **Dialog, near-full-screen** | The journal-entry modal (header + legs) — manual "+ New journal entry", "Correct entry", Split, Group into 1 entry and the review of an imported draft all reuse this one modal |
| **Select / Combobox** | Category, tax-treatment tag, jurisdiction pickers; the suggested-offset-leg search dropdown (review dialog); per-card "show N" limit selector; Journal entries sort selector |
| **Popover + Range Calendar** | Journal entries date range: presets plus one month grid, opened from a select-like trigger |
| **Sidebar** | Primary nav, eight flat items (Settings under the avatar popover) — a dark card in both modes, floating (gutter on every side), collapsible to an icon rail, brand row on top (mark + wordmark + collapse control) + avatar-popover trigger on bottom (opens to the right) — see Sidebar information architecture |
| **Button** | Variants: `default` (primary green fill: the one main action per view), `secondary`, `outline`, `ghost`, `destructive`, and `dark` (a solid `--foreground` fill with `--background` ink: near-black in light mode, near-white in dark). **Rule: never an outline button standing alone on `--background`.** Its `--border` edge is only 1.22:1 on the light page (~1.17:1 dark), so it all but disappears. Outline is for a secondary action set beside a filled one, or inside a card or bar that gives it a surface. A standalone secondary action uses `dark` instead (15.61:1 light / 17.92:1 dark against the page): the OAuth buttons on Login and Sign up, "Continue with Google" and "Continue with GitHub", each with the provider's own glyph. Hierarchy then comes from colour and position, not weight: the dark button is the heavier mass, so the primary stays the only green fill and sits last, after the divider |
| **Skeleton** | Every async fetch boundary |
| **Switch** | Settings' on/off preferences (auto-post matched recurring transactions, reduced motion), `.switch[role=switch]` |
| **Brand app bar** | Every page without the app shell (Home, Get started, Admin): fixed near-black bar, lockup left, the page's trailing items right, a fade below — see Public screens § Brand app bar |
| **Sonner (toast)** | Import batch complete, entry posted, reconciliation break |
| **Progress** | Import batch progress, safe-harbor paid-vs-required |
| **Top row** | Starts right of the sidebar, not full-width, not sticky/bordered, same background token as the content below it: breadcrumb (left); entity selector + separator + "more" menu (right) — see Layout & shell, Header |
| **Separator** | The top row's vertical divider before the "more" menu |
| **Popover / DropdownMenu** | Avatar popover at the sidebar's bottom — Profile, Settings, Notifications, Preferences, Theme (one row), Keyboard shortcuts, Log out last (see Sidebar); the same primitive backs the top row's "more" menu and, without the menu items, the Transactions **journal entry popover** on Posted (header, legs, correction trail, Open in General Ledger) |
| **Breadcrumb** | The top row's "page title > breadcrumbs" — single crumb on most screens, multi-crumb on drill-downs (the account register) |
| **Avatar cluster** | Overlapping initials-on-`--secondary` circles in the entity selector — membership at a glance, max 3 + overflow (see Header) |
| **Landing illustration + feature call-outs** | Home — under the brand app bar: the mountains illustration, then headline, subhead and three feature cards |
| **Split screen login** | Login — theme-aware form pane (full field list: OAuth, email, password + reveal + forgot-password, sign-in, the invite / own-instance account line, legal footer) + always-branded visual pane, stacks on phone width |

**Page actions live in the "more" menu.** Monarch puts a page's actions in its top bar as visible buttons (page title + an outline action + a filled CTA). Here, a page's global actions (Dashboard's Refresh; Transactions' Sync Transactions and New journal entry) live in the top row's contextual "more" menu instead (§ Header), and posting happens on the For review rows: one row, or the selected rows as one entry each, never as an unseen batch "confirm all".

### Icon inventory — Lucide name per control

**Lucide, shadcn's own icon set, everywhere.** `lucide-svelte` is the package (MIT licensed); every icon below is named so Implement pulls the real component (`<PanelLeftClose />`, not a reinvented glyph). The styled screens embed simplified inline SVG stand-ins (same visual shape, hand-authored, not the literal `lucide-svelte` output) — close enough to review, not a substitute for the real package at Implement.

| Control | Lucide name | Notes |
|---|---|---|
| Sidebar collapse (expanded brand row, right-aligned) | `panel-left-close` | Never the hamburger `menu` icon |
| Sidebar expand (collapsed rail, the mark swaps to it on hover/focus) | `panel-left-open` | Tooltip "Expand sidebar" |
| "More" menu trigger | `ellipsis-vertical` | Top row, right-justified |
| Breadcrumb separator; account path separator | `chevron-right` | |
| Dashboard nav | `layout-dashboard` | |
| Transactions nav | `arrow-left-right` | |
| General Ledger nav | `book-text` | |
| Custodial Accounts nav | `landmark` | |
| Allocation nav | `pie-chart` | |
| Allocation: edit target | `settings` | Gear on the Actual vs. target card; opens the target editor popover |
| Tax nav | `receipt` | `landmark` is taken by Custodial Accounts |
| Reports nav | `file-text` | |
| Entities nav | `users` | |
| Avatar popover: Profile | `user` | |
| Avatar popover: Settings | `settings` | |
| Avatar popover: Notifications | `bell` | |
| Avatar popover: Preferences | `sliders-horizontal` | |
| Avatar popover: Theme | `moon` | Light/dark/auto toggle lives behind this item |
| Avatar popover: Keyboard shortcuts | `keyboard` | |
| Avatar popover: Log out | `log-out` | Always last, `--destructive`-styled |
| "More" menu: Refresh (Dashboard) | `refresh-cw` | |
| "More" menu: Sync (Transactions, Custodial Accounts) | `refresh-cw` | Same icon as Refresh — both are "pull fresh data," same verb |
| "More" menu: New journal entry; Connections: New connection | `plus` | |
| "More" menu: Export (General Ledger) | `download` | |
| New journal entry on this account (chart actions menu) | `notebook-pen` | § Journal entries by hand |
| Set opening balance (chart actions menu) | `flag` | § Journal entries by hand |
| Adjust balance (Custodial Accounts card and menu); a reconciliation adjustment's source line on Posted | `scale` | § Entries on linked accounts |
| A reversal, in Correct entry's Posting adds list | `rotate-ccw` | § Journal entries by hand |
| Locked leg indicator (review dialog, Split grid) | `lock` | § Transactions workflow |
| Correct entry / edit account (inline) | `pencil` | |
| Link-health warning banner; potential-duplicate warning | `triangle-alert` | |
| Search *(proposed entry point, not in the top row)* | `search` | Reserved for the keyboard-shortcut / "more"-menu entry point, § Header |
| GL tree group disclosure; lots security pull-down; Journal entries row | `chevron-down` (open) / `chevron-right` (closed) | Same pair for every disclosure row |
| Journal ID: copy / copied | `copy` / `check` | `check` for 1.2s after the click |
| Manual journal entry source line (Transactions Posted) | `pen-line` | Stands where `landmark` names a bank source |
| Journal entries date range trigger | `calendar` | |
| Custodial cross-reference badge (GL tree, register) | `landmark` | Same glyph as the Custodial Accounts nav item |
| GL account badge (register) | `book-text` | Same glyph as the General Ledger nav item |
| Connections: Sync now | `refresh-cw` | Also the Syncing badge |
| Connections: Unlink | `link-2-off` | `--destructive` text; also the Unlinking badge |
| Connections: aggregator, bank or broker provider | `landmark` | |
| Connections: test-data provider | `flask-conical` | |
| Connections: file provider | `file` | |
| Entities: Invite member | `user-plus` | |
| Entities: Create entity | `plus` | |
| Entities: Edit cap table | `pencil` | |
| Entities: cap table History | `history` | |
| Entities: Add holder | `plus` | |
| Entities: Invite as viewer | `user-plus` | |
| Entities: Add to a parent | `layers` | |
| Entities: Transfer founder | `arrow-right-left` | |
| Pending approval badge | `clock` | Outline badge; the label carries the meaning |
| Notifications: placement, new member above, former holder / approval request / reminder / declined / applied / role offer | `bell` / `user-plus` / `clock` / `x` / `check` / `shield-check` | |
| Settings: Export / Copy fingerprint | `download` / `copy` | |
| Settings: multi-factor authentication on / Authenticator app / Passkey | `shield-check` / `smartphone` / `key-round` | |
| Settings: Delete account | `trash-2` | |
| Login `#local` note | `info` | |
| Entity type badges: Person / Household / Trust / Business | `user` / `house` / `landmark` / `building-2` | Per § Entity, account, and category badges |
| Admin: operator-session badge | `terminal` | |
| Login: reveal password | `eye` (`eye-off` when revealed) | |
| Get started: "I have an invite" card | `mail` | |
| Get started: "I'm setting up my own instance" card; walkthrough Requirements | `server` | |
| Walkthrough: Deploy / First operator sign-in / Invite members | `terminal` / `log-in` / `user-plus` | |
| Get started: Create your account / Start the walkthrough | `arrow-right` / `arrow-down` | Trailing icon inside the button |
| Sign up: valid-invite badge | `circle-check` | |
| Login / Sign up: Continue with Google | **not Lucide**: the Google "G" mark, four-colour | Google's own brand glyph on the dark button, as its sign-in branding asks |
| Login / Sign up: Continue with GitHub | **not Lucide**: the GitHub mark (Invertocat), monochrome `currentColor` | GitHub's own mark, in the button ink |
| Brand mark (sidebar brand row, rail expand button, app bar, Login, Home) | **not Lucide**: `brand/brand-mark-24.svg` / `brand/brand-mark.svg` | The seedling, traced; the one deliberate non-Lucide glyph |

Every icon in use is named above. Add a row whenever a new control lands, rather than guessing ahead of the actual screen.

**Empty-state pattern (ARCH §2.4 — Dashboard ships in M3 with the tax panel empty until 1.0, allocation panel empty until M4):** an empty panel keeps its real card chrome (eyebrow label, card shape, dashboard-scale padding) and states plainly that the feature isn't set up yet, in `--muted-foreground` body text — no illustration, no skeleton (a skeleton implies "loading," not "not built yet" — conflating the two is misleading). **Copy never names an internal milestone or version id** — "Not set up yet," not "Available in v1.0"/"Available at M4": neutral copy survives however OQ-8 (0.x releases) resolves, without leaking internal roadmap language to a user. Example: the tax-liability card shows the eyebrow "PENDING TAX LIABILITY" and "Not set up yet" — the same card shape as the live version will have, so the dashboard's layout doesn't visibly shift when the feature ships. See `styled-screens/dashboard.html` for the built example.

**Still ours to set:** reduced-motion policy; loading-state discipline (per-feature).

---

## shadcn-svelte reuse map

"How much of shadcn-svelte's components and blocks are we reusing? Ideally we would stick to the already designed stuff as much as possible for stability." Answered here, directly: every component and screen region in this system, mapped to the shadcn-svelte component or official block it's built from, or `custom` with one line why. The bias throughout is toward an existing component/block over a bespoke build — `custom` rows are the exception, not the default, and each states what shadcn-svelte doesn't already cover.

**Registry, version, and vendoring:** shadcn-svelte (https://shadcn-svelte.com, the Svelte port of shadcn/ui) follows shadcn's own distribution model — components are **copied into the repo** via `bunx shadcn-svelte@latest add <name>` (see Component inventory, above), not installed as a versioned npm dependency. There is no single "shadcn-svelte version" pin the way there is for a normal package — each component is vendored source, owned and modified in-repo once added. **What is pinned:** the `shadcn-svelte` CLI/registry version used *at the moment each `add` command runs*, recorded as a decision in `process/DECISIONS.md` by frontend-lead at Implement kickoff (not a design-time decision — this spec fixes *which* components/blocks to use, not which CLI version generates them). Official **blocks** (pre-assembled multi-component screens — sidebar, dashboard, login blocks) are vendored the same way and are the preferred starting point wherever one exists close to our own screen shape.

| Component / region | shadcn-svelte component or block | Notes |
|---|---|---|
| App shell (sidebar + top row) | **Sidebar**, specifically the **sidebar-07** block (`https://ui.shadcn.com/view/new-york-v4/sidebar-07`) | Direct reuse — our brand row ≈ its `SidebarHeader` (team-switcher slot), nav ≈ `SidebarMenu`, avatar trigger + right-opening popover ≈ its `SidebarFooter` pattern almost exactly. Its `SidebarTrigger` is replaced by the brand-row collapse/expand buttons calling the same `toggleSidebar()` |
| Avatar popover (user menu) | **Popover** + **DropdownMenu** (the popover is the container; its items are a DropdownMenu's item list) | Matches sidebar-07's footer example (avatar + name, opens a menu to the side) closely; Theme is one row holding a segmented control |
| Breadcrumbs | **Breadcrumb** | Direct reuse — single-crumb pages render a one-item Breadcrumb |
| Top row separator | **Separator**, vertical orientation | One, before the "more" menu |
| "More" menu (top row) | **DropdownMenu**, triggered by an `ellipsis-vertical` icon button | Same primitive as the avatar popover, different trigger and contents (per-page global actions, not the user menu) |
| Search *(proposed entry point)* | **Command** (the `⌘K`-style command palette primitive) | Not a top-row icon — proposed as a keyboard shortcut + a "more"-menu entry, opening the same Command dialog either way; the keyword/account/report-view search domains are three command groups within it |
| Notification centre | `custom` | No official shadcn-svelte notification-center block exists; built from **Popover** (container) + **Badge** (unread count) + plain list markup. Its entry point is the avatar popover |
| Settings | **Button** (icon variant), inside the avatar popover | A plain nav affordance (page link, not a menu) nested inside the avatar `DropdownMenu` |
| AI/Agent | — | No entry point proposed yet — not a component-mapping question until there's a surface to map |
| Icon library | **lucide-svelte** (`https://lucide.dev`, shadcn-svelte's own icon set) | Every icon in § Icon inventory names its exact `lucide-svelte` component |
| Entity selector | `custom` | shadcn-svelte has no "entity switcher" block; closest primitive is **DropdownMenu**, but the avatar-cluster trigger is bespoke (no shadcn component composes avatars this way) |
| Avatar cluster | `custom` | Overlapping-avatars-with-overflow-chip is a known pattern (Origin, Monarch, GitHub) but not a shadcn-svelte component; built from **Avatar** primitives, manually overlapped |
| KPI / stat cards | **Card** | Direct reuse everywhere |
| Net-worth hero chart | **Chart** (LayerChart-backed `Chart` component, Area variant) | Direct reuse |
| Grouped account list | **Table**, `custom` grouping | Table primitive; the type-group header + sparkline + freshness row composition is ours |
| Segmented bar + legend | `custom` | No shadcn equivalent; tokens-driven custom component |
| Badge (status, role, link-health) | **Badge** | Direct reuse, variants only |
| Review dialog (an imported draft) | **Dialog** + **Select** + **Checkbox** + **Collapsible** (Bank details) | The journal-entry modal pre-filled from the draft, with the checks list as custom content |
| Split grid | `custom` | A dynamic multi-row form grid with live-sum validation; no shadcn block matches |
| Bulk action bar | `custom` | A "floating selection toolbar" pattern (seen in many apps) but not a shadcn-svelte component |
| Journal-entry modal | **Dialog**, sized near-full-screen | Direct reuse — a non-default Dialog size, not a different primitive |
| Transaction/account-register/journal-entries tables | **Table** | Direct reuse |
| Journal entries date range | **Popover** + **Range Calendar** | The shadcn date-range-picker pattern; the preset list is `.popover-item`s beside the calendar |
| Journal entry popover (Transactions Posted) | **Popover** + **Badge** + plain `.trail-row` markup | The entry read in place from its Journal ID; non-modal, so the list stays usable |
| Leg side | `custom` (`.leg-side`) | Plain tag, not a **Badge**: an outline chip on every leg adds noise to a dense list, and the column already separates it from the path |
| Account path | `custom` (`.acct-path`) | Inline text, not a **Breadcrumb**: a leg's path is a label, not navigation. A Combobox trigger renders the same markup; a native `<select>` cannot style it |
| Potential-duplicate warning (New journal entry modal, For review row) | Caution-tier inline block + **Button**s | Names the matched transaction above the modal's actions, or the matched manual entry on a For review row; the row badge is `outline` in muted ink |
| Chart-of-accounts tree | `custom` | No shadcn tree component; built from nested disclosure rows (could adopt a community tree primitive later if one matures) |
| Lots sub-card pull-down | **Collapsible** | Direct reuse — a simpler primitive than Accordion for a single expand/collapse row |
| Custodial card details | **Collapsible** | Each card opens independently, so not an Accordion |
| Cross-entity treatment choice | **Radio Group** (`.treatment`) | Two bordered option cards, each with a label and a plain-language body; the selected card takes `--ring` |
| Map security form (trade draft) | **Select** + **Button** | In the trade draft's review dialog |
| Settings on/off preferences | **Switch** | Direct reuse |
| Settings theme picker (Light / Dark / Auto) | **Toggle Group** (single) | Rendered with the `.tabs` look; semantically a radio group, not tabs |
| Brand app bar (Home, Get started, Admin) | `custom`, with **Button** / **Badge** / **Avatar** for the trailing items | One component for every shell-less page: a fixed bar with a lockup, trailing items and a fade; too small and too brand-specific to be a block. No sidebar because no entity exists (setup), none applies (operator), or the visitor is not signed in (Home) |
| Register / any wide table | **Table** (its own overflow-x wrapper) | `.table-wrap` mirrors shadcn Table's built-in scroll container, so a wide table scrolls inside its card at 960px instead of spilling. The card's grid track must be `minmax(0, 1fr)`, not `1fr`: a `1fr` track's minimum is the card's min-content, which is the table's full width, so the grid still spills |
| Allocation actual-vs-target track | `custom` on **Progress** | A Progress track plus a target marker; shadcn Progress has no marker |
| Allocation current-allocation map | **LayerChart** `Treemap` | The balance sheet map's component with a class header strip; tiling and label options unverified, as there |
| Allocation holdings popover | **Popover** + **Collapsible** + **Badge** | Read-only; reuses the lots sub-card. `Dialog` below `md` |
| Allocation target editor | **Popover** + **Input** + **Badge** + **Button** | A form anchored to the gear; non-modal, so the bars stay readable. `Dialog` below `md` |
| New connection dialog | **Dialog**, **RadioGroup** (provider cards, the role-choice idiom), **Input** (provider search, past six providers), **Select** (account mapping) | Composed from existing primitives, no custom chrome |
| Tabs (nominal/real toggle on time-series views, Totals/Percent, Reports statements, Tax jurisdictions, General Ledger sections, Transactions stages) | **Tabs** | Direct reuse |
| Transaction detail drawer | **Sheet** | Direct reuse |
| Select / Combobox (category, tax-treatment, jurisdiction) | **Select**, **Combobox** | Direct reuse |
| Toasts (import complete, entry posted, reconciliation break) | **Sonner** | Direct reuse |
| Progress (import batch, safe-harbor paid-vs-required) | **Progress** | Direct reuse |
| Skeleton | **Skeleton** | Direct reuse |
| Tooltip (icon-button titles, truncated text, the rail's "Expand sidebar") | **Tooltip** | Direct reuse — used wherever an icon-only control needs a text label on hover |
| Landing illustration (Home) | `custom` | A full-bleed decorative image under the brand app bar; no shadcn block fits |
| Split-screen login | shadcn-svelte's own **login block** (`https://shadcn-svelte.com/blocks/login`, the two-pane pattern) as a starting point, customized | The split-screen login reference the Principal supplied is close to this official block's shape; adopted as the base rather than built from scratch, then customized for our exact field list (§ Public screens: Home & Login) |

**What's deliberately `custom` and why that's still "sticking to the designed stuff":** every `custom` row above is custom because shadcn-svelte genuinely has no matching primitive or block — not because an existing one was skipped. Each is built *from* shadcn-svelte primitives (Avatar, Popover, Card, Button) rather than from scratch, so the stability this is after — consistent tokens, consistent interaction patterns, one accessibility baseline — still holds even where the composition itself is ours.

---

## Screen list

**One fidelity tier.** Every page is a styled screen in `styled-screens/`, on `tokens.css` + `screen.css` and the sidebar-07 shell. Each screen supports light and dark (`.dark` on `<html>`) and must render with no console errors and no overflow at 960px and 1280px; `phone-shell.html` is checked at 390px and 760px instead. That is the review check, run headless in both modes.

| Screen | File | Shell | Shown open as reference |
|---|---|---|---|
| Phone shell (760px and below) | `phone-shell.html` | sidebar as the phone menu sheet; open at 390px wide, `?dark` for dark | states `#closed`, `#menu-open`, `#menu-avatar`, `#no-entity`, `#one-entity`, `#several`, `#switcher-open`, `#more-open`, `#drill-down` |
| Dashboard | `dashboard.html` | sidebar | "more" menu, avatar popover; banner states `#invitation-open`, `#offer-open`, `#invitation-waiting`, `#joined`, `#role-now` |
| Transactions | `transactions.html` | sidebar | "more" menu, tabs with count badges, For review rows with Review and Post, bulk bar, the review dialog per row (duplicate match, split grid, cross-entity transfer, unmapped and mapped trade), journal-entry modal |
| Transactions: review and post imported drafts | `import-review.html` | sidebar; phone at 390px; `?dark` for dark | states `#for-review`, `#loading`, `#empty-new`, `#caught-up`, `#selected`, `#selected-mixed`, `#group-over-cap`, `#post-many`, `#post-many-stopped`, `#bulk-result`, `#review-pass`, `#bank-details`, `#rule-override`, `#rule-remove`, `#gate-fail`, `#create-rule`, `#split`, `#out-of-balance`, `#mixed-sides`, `#group`, `#posting`, `#posted`, `#refused`, `#viewer`, `#viewer-dialog`, `#posted-tab`, `#posted-tab-viewer`, and the categories states `#sources`, `#row-post-changed`, `#suggest-bank`, `#suggest-none`, `#account-search`, `#blocked-card`, `#entry-popover` |
| General Ledger › Chart of accounts | `chart-of-accounts.html` | sidebar; phone at 390px; `?dark` for dark | states `#list`, `#loading`, `#viewer`, `#empty`, `#empty-viewer`, `#tax-treatments`, `#map-placeholder`, `#journal-placeholder`, `#add`, `#add-tag`, `#add-income`, `#add-under`, `#add-parent-search`, `#add-parent-none`, `#add-name-missing`, `#add-name-chars`, `#add-duplicate`, `#add-saving`, `#add-refused`, `#added`, `#rename`, `#rename-duplicate`, `#rename-chars` |
| Journal entries by hand | `journal-entry.html` | sidebar (Transactions or General Ledger, by the page behind); phone at 390px; `?dark` for dark | states `#posted-tab`, `#for-review`, `#menu`, `#menu-opening-taken`, `#viewer`, `#new`, `#new-from-account`, `#picker`, `#picker-inactive`, `#picker-kept`, `#in-progress`, `#unbalanced`, `#invalid-amount`, `#no-description`, `#balanced`, `#fifty`, `#discard`, `#posting`, `#posted`, `#refused-inactive`, `#refused-not-postable`, `#refused-role`, `#refused-unavailable`, `#refused-network`, `#refused-date`, `#popover`, `#viewer-popover`, `#correct-unchanged`, `#correct`, `#correct-posting`, `#corrected`, `#correct-refused`, `#opening`, `#opening-loan`, `#opening-invalid`, `#opening-posting`, `#opening-posted`, `#opening-refused`, `#added-offer`, `#opening-on-posted`, `#corrected-popover`, `#opening-popover`, `#opening-correct`, `#opening-corrected`, `#correct-inactive`, `#popover-inactive` |
| Entries on linked accounts | `linked-entries.html` | sidebar (Custodial Accounts, General Ledger or Transactions, by the page behind); phone at 390px; `?dark` for dark | states `#ca-menu`, `#ca-menu-opening-taken`, `#ca-menu-brokerage`, `#ca-viewer`, `#ca-empty`, `#chart-menu`, `#adjust-popover`, `#adjust-posted`, `#adjust-correct`, `#adjust-correct-changed`, `#adjust-corrected`, `#adjust`, `#adjust-filled`, `#adjust-offset`, `#adjust-offset-picker`, `#adjust-card`, `#adjust-date-error`, `#adjust-refused-feed`, `#adjust-invalid`, `#adjust-pending`, `#adjust-dup`, `#adjust-dup-posted`, `#adjust-posting`, `#adjust-refused-role`, `#adjust-refused-network`, `#adjust-refused-unavailable`, `#adjust-brokerage`, `#posted`, `#viewer-posted`, `#viewer-popover`, `#for-review-mirror`, `#for-review-before-opening`, `#review-before-opening-refused`, `#opening-on-posted`, `#opening-popover`, `#opening`, `#opening-date-error`, `#opening-card`, `#opening-posting`, `#opening-refused-feed`, `#opening-refused-exists`, `#opening-posted`, `#picker-obe`, `#picker-transit`, `#picker-gains`, `#picker-adjustments`, `#post-selected-before-opening` |
| Custodial accounts and their feeds | `custodial-feeds.html` | sidebar (Custodial Accounts, Transactions or General Ledger, by the page behind); phone at 390px; `?dark` for dark | states `#cards`, `#menu-fed`, `#menu-fed-owner-only`, `#menu-unfed`, `#menu-new`, `#menu-ended`, `#card-moved`, `#card-after-unlink`, `#feed-ended`, `#card-open`, `#end-feed`, `#end-feed-posted-floor`, `#end-feed-blocked`, `#end-feed-mfa`, `#end-feed-refused`, `#menu-open`, `#card-held`, `#viewer`, `#ca-empty`, `#link-map`, `#link-map-date`, `#link-map-error`, `#link-map-refused`, `#link-map-future`, `#link-map-none`, `#change-ended`, `#change-untrack`, `#change-untrack-pick`, `#change-mfa`, `#unlink-confirm`, `#unlink-confirm-pick`, `#unlinked`, `#fr-held`, `#fr-refused-review`, `#fr-refused-row`, `#fr-post-selected`, `#add-held-yes`, `#added-custodial`, `#move`, `#move-earlier`, `#move-earlier-blocked`, `#move-later`, `#move-later-blocked`, `#move-no-reason`, `#move-nothing-held`, `#move-mfa`, `#move-moving`, `#move-refused-hand`, `#move-refused-posted`, `#move-refused-role`, `#move-refused-network`, `#moved`, `#move-owners-told`, `#je-fed`, `#je-fed-date-error`, `#je-fed-refused`, `#je-unfed`, `#je-picker`, `#je-line-in-feed`, `#je-linked-meanwhile`, `#opening-unfed` |
| Transactions › Rules (Bank categories) | `rules.html` | sidebar; phone at 390px; `?dark` for dark | states `#bank`, `#bank-viewer`, `#bank-empty`, `#bank-map`, `#bank-saved`, `#bank-stale`, `#bank-stale-cleared`, `#bank-bad-account`, `#bank-save-failed`, `#bank-save-error` |
| General Ledger | `general-ledger.html` | sidebar | three tabs, expanded Journal entries row, date range popover |
| Account register | `account-register.html` | sidebar (multi-crumb) | expanded register line |
| Custodial Accounts | `custodial-accounts.html` | sidebar | group-by toggle (Institution on, Account type headers as a reference), card details (Primary Checking and Brokerage open, the rest collapsed), lots sub-card (AAPL pulled down), the section row to Connections; by hash: `#empty`, `#empty-viewer`, `#no-prices`, `#viewer` |
| Custodial Accounts › Connections | `connections.html` | sidebar; phone at 390px; `?dark` for dark | states `#list`, `#viewer`, `#loading`, `#empty`, `#empty-viewer`, `#no-providers`, `#link-off`, `#link-off-unlinking`, `#link-off-viewer`, `#link-off-empty`, `#link-off-empty-viewer`, `#connect-provider`, `#connect-many`, `#step-up`, `#connect-discovering`, `#connect-map`, `#connect-saving`, `#connect-none-found`, `#connect-error`, `#connect-unavailable`, `#connect-too-many`, `#connected`, `#sync-running`, `#sync-result`, `#sync-nothing`, `#sync-rate-limited`, `#sync-failed`, `#unlink-confirm`, `#unlink-failed`, `#unlink-too-many`, `#unlink-gone`, `#unlinking`, `#slow-unlink`, `#revoke-failing`, `#unlinked`, `#attention-principal`, `#attention-key`, `#unmapped`, `#connect-save-failed`, `#change-save-failed`, `#change-accounts` |
| Allocation | `allocation.html` | sidebar | holdings popover and target editor popover (open, as references below the cards) |
| Tax | `tax.html` | sidebar | Federal tab, danger tier (Q3 installment $200 short), close-due card, income allocated from pass-through entities |
| Reports | `reports.html` | sidebar | dimmed statement previews, with the estimated-tax line on the Balance Sheet (review only, not shipped) |
| Entities | `entities.html` | sidebar | nested roll-up map, Included under lists, tax classification, members and cap table (read, editing, history, creation preset, refusals), a two-owner entity (Founder, Pending approval, pending cap-table change, Transfer founder), a former holder, notifications (placement, new member above, approval request, day-7 reminder, declined with Force removal, requester confirm, former holder), confirmations (add to a parent, invite on a multi-owner entity, force removal, transfer founder), the second-step message and Set up multi-factor authentication first on Create entity (step 1 of the set-up dialog) |
| Entities: members, invitations and offers | `entities-access.html` | sidebar | states `#only-person`, `#new-entity`, `#new-entity-error`, `#setup-first`, `#entities`, `#switcher`, `#row-menu`, `#lower-confirm`, `#lower-confirm-you`, `#lowered`, `#remove-confirm`, `#remove-confirm-you`, `#removed`, `#multi-owner`, `#multi-owner-owner-row`, `#invite`, `#invite-confirm`, `#invite-sent`, `#invite-member`, `#invite-limit`, `#offer-role`, `#offer-owner`, `#pending`, `#withdraw-confirm`, `#offer-withdrawn`, `#notices-owner`, `#member-view`, `#notices-member` |
| Invitation (`/invitation`) | `invitation.html` | none (split screen, wider pane) | states `#signed-out`, `#invite-new`, `#invite-setup`, `#invite`, `#invite-confirm`, `#invite-provider`, `#offer`, `#offer-confirm`, `#offer-owner`, `#decline-confirm`, `#invite-declined`, `#offer-decline-confirm`, `#offer-declined`, `#already-joined`, `#no-change`, `#unavailable`, `#link-dead`, `#wrong-account`, `#too-many` |
| Invitation emails | `invitation-email.html` | none (mail mock) | states `#invite`, `#offer` |
| Page not found, server error | `not-found.html` | sidebar, no nav item active; bare when signed out; open at 390px too, `?dark` for dark | states `#not-found`, `#error`, `#signed-out` |
| Settings | `settings.html` | sidebar, no nav item active | avatar popover with Settings current; export receipt with ledger fingerprint; Sign-in and multi-factor authentication; Change password, and its too-common refusal (`#change-password`, `#change-password-common`); Delete account; step-up prompt, export receipt with no posted entries, account-deletion choices with the transfer select, Sign-in and multi-factor authentication with none set up, and the emailed-code check before deleting with no multi-factor authentication (references); Confirm it's you with a wrong code, codes paused, a backup code, passkey only and passkey not accepted; a method row while codes are paused |
| Settings › Export | `export.html` | sidebar, no nav item active; phone at 760px and below; `?dark` for dark | states `#export`, `#first`, `#last-empty`, `#last-other`, `#step-up`, `#working-start`, `#working`, `#done`, `#done-empty`, `#done-unposted`, `#failed`, `#too-big`, `#dropped`, `#too-many`, `#check-working`, `#check-ok`, `#check-changed`, `#check-not-reached`, `#check-no-head`, `#check-other`, `#check-unreadable`, `#check-failed`, `#not-found`, `#no-mfa`, `#locked`, `#reached-from` |
| Export email to the owners | `export-email.html` | none (mail mock) | states `#export`, `#empty` |
| Home | `home.html` | none (public) | — |
| Login | `login.html` | none (split screen) | states `#invitation-held`, `#in-flight`, `#provider-error`, `#timeout`, `#no-providers`, `#local`, `#busy`, `#passkey-wait`, `#passkey-none`, `#passkey-refused`, `#passkey-held`, `#signed-out` |
| Locked entities | `entities-locked.html` | sidebar, Entities | states `#entities`, `#selector`, `#nothing`, `#unlocked`; phone at 760px and below |
| Multi-factor authentication reset | `second-step-required.html` | sidebar, Settings | states `#page`, `#dialog` |
| Passkey offer (`/passkey-offer`) | `passkey-offer.html` | none (split screen) | states `#invitation-waiting`, `#offer`, `#offer-add`, `#add-wait`, `#add-error`, `#added-held` |
| Sign in, multi-factor authentication | `sign-in-second-step.html` | none (split screen) | states `#code`, `#wrong`, `#passkey-failed`, `#backup`, `#backup-wrong`, `#passkey`, `#locked`, `#expired` |
| Set up multi-factor authentication (dialog) | `second-step-dialog.html` | sidebar, over Settings | states `#password`, `#no-password`, `#recent-sign-in`, `#no-mail`, `#email-not-sent`, `#email`, `#email-error`, `#reset-code`, `#reset-code-error`, `#app`, `#app-scan`, `#app-error`, `#passkey`, `#passkey-wait`, `#passkey-error`, `#restart`, `#backup-codes`, `#done`, `#done-passkey` |
| Get started | `get-started.html` | brand app bar | — |
| Sign up | `sign-up.html` | none (split screen) | invitation held from the link; states `#cap`, `#manual`, `#wrong-code`, `#common-password`, `#in-flight`, `#invite-only`, `#address`, `#provider-error`, `#no-providers`, `#local` |
| Admin *(operator surface)* | `admin.html` | brand app bar + operator badge | — |

## Public screens: Home & Login

**Home is the public landing page a visitor sees before authentication, not a signed-in screen.** There is no signed-in entity-picker page: for a multi-entity user, entity selection is the top row's entity selector (§ Header), which is sufficient. Login is the **"split screen login page"** pattern by name, with a fully specified form-pane content list.

### Home — public landing page

**What it is:** the marketing/landing page a visitor sees before signing in — not a Dashboard, not authenticated, no ledger data. Top to bottom:

- **Brand app bar** at the top (see **Brand app bar**, below): neon lockup left; **Get started** (neon fill, near-black ink) and **Sign in** (outline) right; the deep fade, so the illustration rises out of the black.
- **The mountains illustration** (`.landing-art`), full width, 560px tall (360px below 760px), starting directly under the bar. At rest, the bar's fade lies over the image's top edge and the sky shows through it. Neon and near-white text sit only on the bar's solid black, never on the sky.
- **Headline and subhead** (`.landing-intro`), then the **three feature call-outs** and a minimal **footer**. These follow the user's stored theme like the rest of the app.

Clearance, keyboard order and the edge-to-edge background come from the brand app bar (below).

**Image:** `brand/polycarpic-bg-mountains.jpeg` (1600w, 242 KB) and `polycarpic-bg-mountains-3200.jpeg` (3200w, 607 KB), served by `srcset` with `sizes="100vw"`. Both are derived from a 4096px Real-ESRGAN (Upscayl, digital-art) upscale; no smaller original exists, and the PNG is not committed. Decorative: empty alt, hidden from assistive tech.

See `styled-screens/home.html`.

### Brand app bar

The one top bar of every page without the app shell: Home, Get started, Admin. Markup: `<body class="has-brand-bar">` with `<header class="brand-bar">` first in the DOM.

- **The bar:** fixed, near-black `#070907` (the brand's dark surface, the same in both themes), 72px tall (64px below 760px).
  - Left: the lockup (`.brand-bar-lockup`), a link, in the literal `--brand` (14.72:1).
  - Right: the page's trailing items, re-inked for the black bar — Home's Get started + Sign in, Get started's Sign in, Admin's operator-session status badge.
- **The fade:** hangs under the bar and moves with it, so the page scrolls under the black and emerges through the gradient. Neon and near-white text only ever sit on the bar's solid black.
  - Over Home's illustration: deep (88px, black → transparent), so the image rises out of the black.
  - Over a plain page background (`.brand-bar--plain`): short (28px, starting at 28% black). A deep black fade on the light page reads as a dirty smear; the short one reads as the bar's shadow.
  - Dark mode: the page is already near-black, so the plain fade is close to invisible and a 1px hairline marks the bar's edge.
- **Clearance:** the body pads by the bar's height, so nothing renders under the bar at rest; `scroll-padding-top` keeps anchors and focus scrolling clear of it.
- **Keyboard order:** the bar is first in the DOM, so Tab goes lockup, trailing items, then the page.
- **Background:** the page paints `--background` edge to edge (the global body canvas is `--muted`, which differs in dark mode).

See `styled-screens/home.html`, `styled-screens/get-started.html`, `styled-screens/admin.html`.

### Get started and Sign up

There is no public sign-up: every instance is self-hosted, and accounts on it come by invitation from an entity owner. Home's "Get started" therefore leads to a fork, and Login's account line offers the same two branches. See flow 5.1.

- **Get started** (`get-started.html`, brand app bar with Sign in on the right): one page, not a modal. On top are two cards:
  - "I have an invite", which leads to Sign up (primary button);
  - "I'm setting up my own instance", which scrolls to the walkthrough (`dark` button).

  The walkthrough sits directly below as four numbered steps: requirements, deploy, first operator sign-in, invite members. It is an outline that grows as the deployment docs are written.
- **Sign up** (`sign-up.html`, Login's split layout with its own visual pane, the sunrise; see **Visual-pane image sources**), invite-gated:
  - Fields, in order: the invitation, then the account (the two `dark` OAuth buttons, or name, email and password; a provider sign-up takes the provider's name).
  - Two parts: the invitation panel (`.invite-ready`, a faint `--primary` tint), then the heading "Choose one way to create your account" over Google, GitHub, "or" and the email form; the "or" is the only rule. From an invite link, the panel reads "**Your invitation is ready.** We took the code from your invitation email, so there’s nothing to type. It’s checked when your account is created." (never "valid": the server checks the code only at account creation); the token is never shown, and there is no "use a different code" control. A quiet line under the choices (`.auth-after`) says multi-factor authentication follows. Without the link, one **Invitation code** field in the panel takes the 43-character code or the whole link pasted; the provider buttons and Create account stay `aria-disabled` until it holds a well-formed code. An invalid, used or expired code shows one inline error under the field.
  - A provider sign-in that creates nothing lands here: `#invite-only` (`/sign-up?error=invite_only&provider=<p>`; no code, a dead code, no invitation, or an unlinked account: one text) or `#address` (`/sign-up?error=address&provider=<p>`; the code named a live invitation but the provider sign-in could not claim it: a different or unverified address, or an address with an unlinked account; one text that never says whether an account exists). A provider error or timeout returns to the page the flow started from (`#provider-error`). With no provider configured on a real domain, `#no-providers` shows one note instead of the buttons. Exact copy, states and accessibility: `index.html` flow 5.15.
  - "Create account" creates the user's own Person entity (§ Entities & membership) and lands on `/passkey-offer`; the invitee is seated, and lands on the invited entity's dashboard, once multi-factor authentication is set up.
  - Footer: "Already have an account? Sign in", then "No invite? Set up your own instance".
  - **Multi-factor authentication.** After Create account, a person invited to an entity returns to the invitation page, signed in, and accepts or declines (§ Entities & membership → Invitations and role offers); Accept opens the set-up dialog: password, the emailed code, then the method, as every first set-up (§ Access & account safety → Multi-factor authentication). Every invitee, viewers included, is seated only when set-up is done; left unfinished, they see only their own Person, with no gate, and `/passkey-offer#invitation-waiting` plus a dashboard banner say "You accepted <inviter>’s invitation to <entity>", naming the entity, the inviter and the role and nothing else (index.html flow 5.11). The page says so in one quiet line under the choices, no box: "Next you’ll see what you were invited to and choose whether to accept. Anything shared with you opens once you’ve set up multi-factor authentication: a quick check that it’s really you, usually Face ID or your fingerprint."
- **Login's account line:** "Have an invite? **Create your account**" leads to Sign up; "No invite? **Set up your own instance**" leads to Get started.

### Login — split screen login page

Two references: `useorigin.com`'s own login (dark, brand pane + form card — behind a splash loader under automation, no direct capture) and a split-screen login example the Principal supplied (form pane left with a labeled email/password pair, a "Forgot password?" link and a reveal-eye icon, OAuth button, divider, primary button, sign-up link, legal footer at the very bottom; a full-bleed moody photo right, inset with rounded corners and a margin rather than flush to the viewport edge).

**Form pane content, in order:** mark + wordmark (top-left), "Welcome back" heading + one-line subtext, two OAuth buttons stacked 8px apart (Google, GitHub), a divider ("or"), email field (labeled), password field (labeled, with a "Forgot password?" link and a show/hide reveal icon), primary "Sign in" button, the two-way account line ("Have an invite? Create your account" / "No invite? Set up your own instance"), and a legal footer ("By signing in you agree to...") at the bottom.

**OAuth buttons:** "Continue with Google" and "Continue with GitHub", the two providers web v1 offers, each a full-width `dark` button with the provider's own glyph, stacked in that order 8px apart. They are `dark`, not outline; see the Button row in § Component inventory for why. Sign up shows the same two. Sign in with Apple arrives with the native iOS app, not the web (POLY-122, unscheduled).

**States, by URL hash in the mock** (`login.html#…`; in the build these are server-rendered states of one route):
- **`#in-flight`, `#provider-error`, `#timeout`, `#no-providers`.** The clicked provider button reads "Opening Google…" with `aria-busy`, the rest `aria-disabled`; a provider that failed (`?error=provider`) or did not answer (`?error=timeout`) leaves a caution `.auth-note` above the buttons; with no provider configured on a real domain, an info note replaces the buttons and the divider. A provider sign-in that creates nothing lands on Sign up. Copy in `index.html` flow 5.15.
- **Multi-factor authentication** follows on its own page, `/sign-in/second-step`, at every new sign-in of a user who has one (§ Access & account safety → Multi-factor authentication).
- **`#local`, a home box on a `.local` name.** The OAuth row and the "or" divider are not rendered (no Google or GitHub), and an `.auth-note` with `info` takes their place: "Google and GitHub sign-in are not available on this home box, because it runs on a local network name (polycarpic.local). Sign in with your email, password and multi-factor authentication." Sign up drops its OAuth buttons and shows the same note, and its caption reads "Then create your account with email" (`sign-up.html#local`). A home box on a real domain shows the buttons as usual.

**Ours, adapted:**
- **Form pane:** sits on the theme-aware neutral (`--card`/`--background`) — follows the user's stored light/dark preference like the rest of the app, unlike the visual pane. The heading, subtext, and fields are centered both vertically and horizontally as a fixed-max-width (380px) column within the pane; the mark + wordmark is the one element pinned top-left, overriding the pane's own centering. Field labels, inputs, and links stay left-aligned *within* that centered column (only the heading/subtext text itself is center-aligned) — centering every line of text, including form labels, would read oddly for a form.
- **Visual pane:** always carries the brand identity regardless of the user's theme preference — inset with rounded corners and a margin, matching the captured reference's proportions rather than flush edges. It shows the forest illustration, `brand/polycarpic-bg-forest.jpeg` (dark-green illustrated forest, a cabin with chimney smoke, a glowing sky-blue stream and plants along the bottom third), as an `<img class="visual-art">` with `object-fit: cover`. The pane is tall and the art is square, so the sides crop; `object-position: 78% 70%` keeps the cabin and the whole stream in frame from a 960px viewport (pane ~456×852) up. The pane carries no caption: the illustration stands on its own, and nothing overlays it; the pane's own background is the art's deep green (`#0D2E07`) while the image loads. The image is decorative (`alt=""`, `aria-hidden`). See **Visual-pane image sources** below.
- **Responsive:** below 760px it collapses to a single pane (form only, visual pane hidden), padded 24px 16px, with 24px between the logo and the title — a login form doesn't need to fight a hero image on a 375px-wide screen.

**Visual-pane image sources.** Three JPEGs in `brand/`, served by `srcset` width descriptors with `sizes="(min-aspect-ratio: 2/1) calc(50vw - 24px), calc(100vh - 48px)"`. Because the art covers the pane, its rendered side is the larger of the pane's height and width, and width wins only on viewports wider than about 2:1. The browser multiplies that side by the device pixel ratio and picks:

| File | Pixels | Size | Picked when (measured in headless Chrome) |
|---|---|---|---|
| `polycarpic-bg-forest.jpeg` | 1024 | 156 KB | 1× desktops (960×900, 1280×900: pane 852px tall) — the original export |
| `polycarpic-bg-forest-2048.jpeg` | 2048 | 527 KB | 2× at 1280×900 (needs 1704px); 1× ultra-wide 2560×1000 (pane 1256px wide) |
| `polycarpic-bg-forest-3072.jpeg` | 3072 | 575 KB | 2× at 1440×1440 (needs 2784px); 3× screens |

The 2048/3072 files come from a 3× Real-ESRGAN upscale of the 1024px original (Upscayl, digital-art model), encoded as progressive JPEG (quality 95 and 89, chosen to land in a 400–700 KB budget). The upscale is faithful in structure. Compared with the original it carries a slight teal/saturation lift: hue +3–5°, saturation up to +7% in the glow plants and stream, lightness unchanged; mean difference 2–4/255 per channel. It also has cleaner, slightly simplified leaf edges, a faint light rim around the glow plants, and a few isolated single specks in the canopy. None of these reads at panel size. A native high-resolution export from the source artwork would remove them, if one is ever produced. The lossless 3072px PNG upscale is not committed.

**Sign up's pane** shows the sunrise over the peaks (`visual-art--sunrise`), so joining an instance reads differently from returning to it. The art is portrait (3:4), so `cover` crops the sides; `object-position: 50% 62%` keeps the sun and the lit peaks centred at 960 and 1280. Because the image is not square, its `sizes` differs from Login's: the rendered width is the pane height × 0.75, or the pane width on viewports wider than about 3:2 (`sizes="(min-aspect-ratio: 3/2) calc(50vw - 24px), calc((100vh - 48px) * 0.75)"`). With the square formula, a 3× screen would fetch the 3072 file where the 2048 covers it.

| File | Pixels | Size | Picked when (measured in headless Chrome) |
|---|---|---|---|
| `polycarpic-bg-sunrise-tall.jpeg` | 1024×1371 | 290 KB | 1× desktops (960×900, 1280×900: needs ~640px) |
| `polycarpic-bg-sunrise-tall-2048.jpeg` | 2048×2743 | 690 KB | 2× at 1280×900 (needs ~1280px); 3× at 1280×900 (~1920px); 1× ultra-wide 2560×1000 (pane 1256px wide) |
| `polycarpic-bg-sunrise-tall-3072.jpeg` | 3072×4114 | 917 KB | 2× at 1440×1440 (needs ~2090px) |

The 1024 file is encoded from the 1792×2400 original; the 2048/3072 files from its 2× Real-ESRGAN upscale (Upscayl, digital-art model). All are progressive JPEGs under 1 MB. Neither source file is committed.

**Masters** (the original exports and the Upscayl PNGs) are kept outside the repo and are not tracked; only the encoded JPEGs above are committed.

See `styled-screens/login.html`.

---

## Screen data contract

For architect's Screen DTO work (ARCH §2.4). Model constraints: amounts are signed per line with Dr/Cr derived for display; drafts are separate from posted entries and posted entries are immutable; Cash-in-Transit open items get an exceptions view; access comes from membership only (no parent/child inheritance); `import_batch` holds new/duplicate/needs-category counts.

This mirrors ARCH §2.4's screen→DTO table exactly — the DESIGN-owned half of that same contract, not a second source of truth.

| Screen / surface | Data shown | DTO(s) → owning package | Milestone note |
|---|---|---|---|
| Dashboard | Net worth + delta; cash-flow by period; recent activity; pending tax liability + safe-harbor gap; allocation actual-vs-target | `NetWorthSeries`, `CashFlowByPeriod`, `RecentActivity` → ledger; `TaxPosition` → tax; `AllocationVsTarget` → portfolio | M3 (panels fill in at M4 and 1.0) — see Component inventory § Empty-state pattern |
| Transactions — three tabs with count badges (Exceptions, For review, Posted), each with a "show N" limit | Aged CIT exceptions + link-health banners; the For review inbox (locked custodial leg + suggested offset leg); posted, paged rows with Journal IDs, correction badges and the journal entry popover, manual entries included; import stats/status | `ExceptionList`, `PendingInbox`, `ImportStatus` → posting + import; `PostedJournal` → ledger | M2 (CIT exceptions in M3) |
| Journal-entry modal (header + legs) — split, group, manual "+ New journal entry", "Correct entry" | Entry draft in, posting-gate result out | `EntryDraft` in, `GateResult` out → posting | M2 |
| Transactions — review and post imported drafts | Per row: bank date, payee, source line (custodial account, institution, provider), signed amount, the offsetting account path, its source (the rule's payee, a saved change with the rule's account, or none), the draft version, whether every check passes (a display hint); tab counts; last import time. Bank details: the bank's description, the bank reference, the import time (viewer and up; never the raw payload). Posting returns each check's pass or fail and, on success, the Journal ID; a G4 refusal names who posted it (current members), when, and the Journal ID; Post N entries returns one outcome per row. Posted tab: date, payee, account, poster (a name for managers and owners, "A manager" for viewers), Journal ID, amount | `EntryDraft` in, `GateResult` out → posting; review list, save, rule create and remove → posting | M2 |
| General Ledger — Categories and Bank categories | Per category: number, name, parent, tax treatment, whether it can be renamed; the treatments valid per group with their names; per bank category seen in the entity's imports: its text, provider, count waiting in For review, mapped category | ruling POLY-65 → ledger, import | M2 |
| General Ledger — chart-of-accounts tree | Category → account → sub-account, balances, custodial marker | `ChartTree` → ledger | M2 |
| General Ledger — account register page | Lines on one account, date order, running balance, Journal ID, each line's full entry (every leg, correction trail, actor), link to entry | `AccountRegister` → ledger | M2 |
| General Ledger — Journal entries tab | Posted entry headers by date: Journal ID, description, actor, status, sum of debits, legs; date range, sort, paging | `JournalEntries` → ledger | M2 |
| Custodial Accounts | Balance, reconciliation status, link-health badge; lots sub-card per security (lots, short/long/total unrealized gain, per lot and summed) | `CustodialAccountList` → posting + import; `LotsCard` → securities | M3 (lots card at M4) |
| Custodial Accounts › Connections | Per connection: provider, linked by and when, link health, a running sync or revoke, the last batch (new, duplicates, waiting in For review), and each provider account with its custodial account or Not tracked; the providers offered; the entity's import schedule, read-only | `Connections` → import | M2 (fake source and personas); real providers at 1.0 |
| Sync (Transactions, Custodial Accounts) / "Import file" | Job status; on Custodial Accounts also pulls balances and positions | `SyncRequest` → import | M2 |
| Allocation | Current-allocation treemap; actual vs. target; holdings popover; target editor popover | `AllocationVsTarget`, target editor → portfolio; holdings by class: contract open, ARCH | M4 |
| Reports | Balance Sheet, Income Statement, Cash Flow; NAV and NAV delta | `ReportTable` → reports | M5; empty state until then |
| Entities | Entity list; memberships; invite action; cap table beside the membership list (units, total, outside owners, effective-dated history) | `EntityList`, `MembershipList`, invite command, `CapTable`, `HolderCandidates`, `CapTableChange` → tenancy | M1 |
| Gross / Economic toggle (Dashboard, Reports, Entities on a parent) | The roll-up's figures, or the same rows weighted by the viewer's stake, with economic net worth | `RollupTotals`, `EconomicRollup` → reports | POLY-1.1 |
| Settings | Per-entity import schedule (one interval for every connection: every 6 hours, every 12 hours, daily or off) and options; app preferences | `ImportSchedule` → import; app preferences → tenancy | M2 |
| Home | **No DTO** — public landing page, static marketing content, unauthenticated, no membership/ledger data at all | — | Not a package concern |
| Login | Unauthenticated — email/password, OAuth provider list (Google/GitHub, PRD §8); no ledger data | → `packages/auth` | |

---

## Provenance & shared tooling

polycarpic's own `cairn` tracker (`scripts/cairn/`) is a separate shadcn-svelte app with its own vendored preset and its own generated theme-variant pipeline. **This product's palette does not inherit cairn's tokens** — it's a fully separate identity derived from Monarch/Origin measurements. No CI check pins `tokens.css` to cairn's board tokens; cairn's generated `variants.css` belongs to cairn's generator, not to `docs/DESIGN/`.

---

## Accessibility

**Target: WCAG AA.** Every pair below is computed via the standard WCAG relative-luminance formula against the exact hex values in `tokens.css`. See `tokens.html` for every token's value in both modes with a rendered swatch, alongside this written derivation.

**The brand app bar's and Login's visual-pane colors are not new values** — `.brand-bar`/`.auth-visual-pane` use the same hex already verified in the dark-mode table below rather than reading `.dark`-scoped tokens, since these two surfaces are deliberately always-dark regardless of the page's own theme.

**Light mode — text pairs (floor 4.5:1), all PASS (canvas = `--muted` = `#F9F8F8`, hover fill `--accent` `#EBF4F9`):**

| Pair | Contrast |
|---|---|
| `--foreground` / `--background`(=`--muted`) · `--card` · `--accent` | 15.61:1 · 16.55:1 · 14.85:1 |
| `--primary-foreground` / `--primary` (fill) | 5.04:1 |
| `--primary` / `--background` · `--card` · `--accent` (text, e.g. links, row actions) | 4.75:1 · 5.04:1 · 4.52:1 — `--accent` is the binding pair that sets `#148100` (one notch lighter is 4.30:1 there) |
| `--secondary-foreground` / `--secondary` (fill) | 4.72:1 |
| `--secondary-foreground` / `--background` · `--card` | 5.17:1 · 5.48:1 |
| `--accent-foreground` / `--accent` (hovered text/icons) | 4.92:1 |
| `--muted-foreground` / `--background` · `--card` · `--accent` | 6.45:1 · 6.84:1 · 6.14:1 |
| `--muted-foreground` / `--secondary` | 5.89:1 |
| `--destructive-foreground` / `--destructive` | 5.09:1 |
| `--destructive` / `--background` · `--card` · `--accent` (text, incl. hovered "Log out") | 4.80:1 · 5.09:1 · 4.57:1 (one notch lighter is 4.27:1 on `--accent`) |
| `--positive-foreground` / `--positive` (fill) | 5.08:1 |
| `--positive` / `--background` · `--card` · `--accent` (text, incl. hovered table rows) | 4.80:1 · 5.08:1 · 4.56:1 (one hex step lighter is 4.4999:1 on `--accent`) |
| `--sidebar-foreground` / `--sidebar` | 13.87:1 |
| `--sidebar-accent-foreground` / `--sidebar-accent` | 10.28:1 |
| `--warning-foreground` / `--warning` (fill) | 5.54:1 |

**Light mode — non-text pairs (floor 3:1):**

| Pair | Contrast | Result |
|---|---|---|
| `--ring` / `--background` · `--card` | 4.75:1 · 5.04:1 | PASS |
| `--primary` icon / `--accent` (`.icon-btn.active`) | 4.52:1 | PASS |
| `--sidebar-ring` / `--sidebar` | 6.00:1 | PASS |
| `--sidebar-brand` / `--sidebar` (brand mark) | 11.39:1 | PASS |
| `--chart-1`…`--chart-5` / `--card` | 3.26:1 → 6.63:1 | PASS all 5 |
| `--chart-1`…`--chart-5` / `--background` (= `--muted`) | 3.07:1 → 6.26:1 | PASS all 5 |
| `--chart-1` / `--accent` | 2.92:1 | **Below floor** — no chart inside a hover fill |
| `--warning` / `--card` · `--background` (border/icon use) | 3.20:1 · 3.02:1 | PASS |
| `--warning` / `--accent` | 2.87:1 | **Below floor** — a bare warning icon on a hovered row needs its label |
| `--card` / `--background` | 1.06:1 | Surface step, not a content pair — cards also carry the `--border` hairline |
| `--muted` / `--card` | 1.06:1 | In-card wells/tracks/placeholders (`--muted` = page) |
| `--accent` / `--background` · `--card` | 1.05:1 · 1.12:1 | Hover/active fill, visible on both |
| `--border` / `--card` · `--background` | 1.29:1 · 1.22:1 | Below floor — decorative hairline, accepted |
| `--input` / `--card` | 1.42:1 | Below floor — same posture as `--border` (the field's label and placeholder carry identification) |
| `--brand` / `--background` | 1.29:1 | **Expected fail** — never a light-surface fill/text |
| `--brand-2` / `--background` | 2.44:1 | **Expected fail** — same rule |

**Dark mode — text pairs (floor 4.5:1), all PASS:**

| Pair | Contrast |
|---|---|
| `--foreground` / `--background` | 17.92:1 |
| `--primary-foreground` / `--primary` (fill) | 14.72:1 |
| `--primary` / `--card` (text-only) | 14.18:1 |
| `--secondary-foreground` / `--secondary` (fill) | 5.95:1 |
| `--secondary-foreground` / `--card` (text-only) | 9.83:1 |
| `--muted-foreground` / `--muted` | 7.76:1 |
| `--muted-foreground` / `--card` | 7.92:1 |
| `--accent-foreground` / `--accent` | 5.46:1 |
| `--destructive-foreground` / `--destructive` | 5.67:1 |
| `--sidebar-foreground` / `--sidebar` | 13.87:1 |
| `--sidebar-accent-foreground` / `--sidebar-accent` | 10.28:1 |
| `--popover-foreground` / `--popover` | 16.08:1 |
| `--muted-foreground` / `--popover` | 7.38:1 |
| `--accent-foreground` / `--accent` (highlighted menu item) | 5.46:1 |
| `--positive-foreground` / `--positive` (fill) | 8.93:1 |
| `--warning-foreground` / `--warning` (fill, same dark ink as light mode) | 8.11:1 |

**Dark mode — hover fills, text pairs, all PASS:**

| Pair | On the row-hover tint `#12232C` | On the "Log out" tint (15% `--destructive` over `--popover`) |
|---|---|---|
| `--foreground` | 14.41:1 | — |
| `--destructive` | 4.89:1 | 4.61:1 |
| `--muted-foreground` | 6.61:1 | — |
| `--positive` | 9.64:1 | — |
| `--primary` | 11.83:1 | — |

**Dark mode — non-text pairs (floor 3:1):**

| Pair | Contrast | Result |
|---|---|---|
| `--ring` / `--card` | 14.18:1 | PASS |
| `--sidebar` / `--background` (the sidebar as its own surface) | 1.29:1 | surface step, not a 3:1 pair |
| `--sidebar-ring` / `--sidebar` | 6.00:1 | PASS |
| `--sidebar-ring` / `--sidebar-accent` (focus on the current item) | 4.45:1 | PASS |
| `--sidebar-brand` / `--sidebar` (brand mark) | 11.39:1 | PASS |
| `--popover-border` / `--background` (popover edge) | 1.81:1 | edge, with the shadow; not a 3:1 pair |
| `--accent` / `--popover` (menu highlight) | 1.68:1 | fill change, with the ink change |
| `--brand-2` / `--background` | 7.76:1 | PASS — this dark surface is exactly what `--brand-2` is for |
| `--chart-1`…`--chart-5` / `--card` | 5.04:1 → 15.12:1 | PASS all 5 |
| `--chart-1`…`--chart-5` / `--background` | 5.23:1 → 15.69:1 | PASS all 5 — light mode sets the ramp's floor |
| `--warning` / `--card` | 8.84:1 | PASS |

| Concern | Standard / approach |
|---|---|
| Color contrast | WCAG AA — measured, every pair, both modes |
| Color-alone signaling | Never — delta always carries a sign/arrow (see Financial semantics) |
| Keyboard | shadcn primitives ship this by default |
| Screen readers | Semantic markup; delta sign readable from text content |
| Motion | Respect `prefers-reduced-motion` (open item) |

**Open items:**
- `--border`/`--card` is a low-contrast hairline by design (1.29:1) — decorative, consistent with common practice.
- `--warning` and `--chart-1` fall under 3:1 only on an `--accent` hover fill (2.87:1 / 2.92:1) — no chart inside a hover; a bare warning icon on a hovered row keeps its label.
- Reduced-motion policy not yet written.
- Radius-xl (sheets) not measured against either reference — extrapolated.

---

## Open questions

- Native iOS/macOS token export format (kickoff §2.10) — not yet decided, non-blocking for web.
- Compare `styled-screens/dashboard.html` against Monarch Money's Accounts screen (https://www.monarchmoney.com) component-by-component once frontend-lead builds the real screen.
- **OQ-F1**, a feed's end: set automatically at the unmap or unlink, the day after the last import (`custodial-feeds.html#unlink-confirm`), or picked by the manager with End feed… (`#card-open` to `#feed-ended`), its floor the latest transaction sent or the latest posted.
- **OQ-F2**, who may move a feed start and in which direction, and whether owners are told: managers and owners (drawn), or owners only (`#menu-fed-owner-only`); both directions (drawn) or earlier only; owners told (`#move-owners-told`).
- **OQ-F3**, MFA on the map that sets a feed start, the move and the end (`#change-mfa`, `#move-mfa`, `#end-feed-mfa`).
