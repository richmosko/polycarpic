---
name: design
description: Use when a change adds or reshapes a screen a user will see, changes how one looks (colour, type, spacing, wording, a dialog's layout) in a Svelte, CSS or HTML file under apps/web/src or in the mail templates, edits anything under docs/DESIGN, or checks a built screen against its drawing. Holds the look and feel rules - design before the build, a drawing that can be built, the check of a built screen - each from a recorded failure.
---

# design

The look and feel is defined in `docs/DESIGN/`: the spec (`docs/DESIGN/design-system-spec.md`), the tokens (`docs/DESIGN/tokens.css`, `docs/DESIGN/screen.css`), and one styled screen per page. This skill holds the order of work and the mistakes already paid for. It carries no taste: the Principal judges the look on the screens.

Building the screen is `.claude/skills/frontend/SKILL.md`. The format of a styled screen is `docs/DESIGN/styled-screens/README.md`. Capture commands are in `references/captures.md`.

## Design before the build

1. Read the spec section for the area and open the two styled screens nearest to the new one. A new screen reuses their shell, classes and tokens.
2. Draw every state as a styled screen in `docs/DESIGN/styled-screens/`, with a thumbnail.
3. Show the Principal the screen, as shots or the served page, before any test or code is written. Their answer goes on the issue.
4. Build from the drawing. When the build shows the drawing is wrong, change the drawing first.

- A new or reshaped page a user will see is never built from an issue's or a ruling's wording alone. A page that cannot wait ships named as undesigned, with its redesign filed (POLY-137: three account pages were built that way; the Principal found them generic and a redesign followed).
- A name the product shows uses the industry term. A coined name goes to the Principal, beside the industry term, before it reaches a second screen (POLY-169: "second step" had spread string by string before the Principal chose "multi-factor authentication", and every screen, test and doc was changed).

## A drawing that can be built

- For every text that comes from data, name the field that produces it. A line no field can produce is taken out before the Principal sees the screen (POLY-206: the actor names "Rule" and "System" were drawn; the inventory found no data can produce them).
- A tint does not separate one level from another. Use an indent, a control or a weight, and measure any fill against the surface it sits on (POLY-243: three groups sat flush under their parent with only a lighter band, until an indent arrived; POLY-180: a selected state at about 1.0 to 1.06:1 against its track).
- Draw what a control does to the layout when it appears, not only the control (POLY-223: a selection bar inserted above the table pushed every row down about 87 px, so the next click missed its row; the build had followed the drawing).
- A reason or warning that gates a button goes in the dialog's or popover's footer, above the buttons, and is drawn at 390 wide (POLY-222: the reason for a disabled Ungroup sat below the scroll on a phone).
- A field the server validates gets no `maxlength`: a pasted value is cut without a word. Draw the refusal message (POLY-192: the security condition ruled out `maxlength="4"` before the build, because it cuts a pasted 16-digit number to its first four).
- A failure line never claims an outcome the page cannot know. When a save can go through and lose its answer, say it was not confirmed and that saving again is safe (POLY-221: the `create_failed` sentence was false after a lost answer).
- Before a line tells the user to act, find out what clears the state on its own (POLY-205: the `key_unavailable` text told users to unlink; a broken mount clears at the next good start, and they would re-link for nothing).
- In a dialog with many rows, each row is its own card with its own control. Explaining text sits behind an (i) pop-over; only refusals and errors are inline. An on/off default is a plain checkbox, never radios or a pressed toggle (POLY-253: the approved drawing and the built connect window, `apps/web/src/lib/connections/map-cards.ts`; the Principal's preference, placed by POLY-284).

## The check of a built screen

Shots of the built screen are compared with the drawing before the pull request, in a table: one row per state, a column for 1280 and one for 390, each cell `matches`, a finding number, or `not checked`. Findings are `must fix` or `may ship`, with the exact text or layout the drawing asks for.

- Every state, by name, at both widths. A first pass over some of them is not the check (POLY-220: a partial first pass found 7; the full check of all 54 states found 14 more).
- Ask by name for the states the seed does not produce, and for long content at 390 (POLY-211: two inactive-account states and an entry of 15 or more lines were not captured, and the later shots held a must-fix).
- A state that was not shot is `not checked`, never `matches`, and is named in the verdict until its shot lands (POLY-222: `ungroup-suspense` waited for a seed row and was re-shot).
- Compare layout as well as text (POLY-216: an option card's radio was built on its own line above the title; the words all matched).
- A shot that shows the wrong outcome has a cause to find before it is called a bad shot or a page fault (POLY-220: the capture script went on after a 429, so a refusal state showed a post).

## Gotchas

- `cmp` each new shot against its neighbour and against the last set. Identical files mean the state was never reached (POLY-110: the `changed` shot was byte-identical to the unchanged one; POLY-63: the dark shot was the light one).
- Not every styled screen takes `?dark`. After a dark capture, `cmp` it with the light one before calling dark checked (POLY-63).
- A large styled screen (`docs/DESIGN/styled-screens/chart-of-accounts.html`) repeats the whole page in every state, one long line each. Change it with a script whose every replace is asserted to match once, never by hand (POLY-284: 58 states, 53 lines over 20 KB, the longest 87 KB).
