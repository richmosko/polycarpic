---
name: frontend
description: Use when changing the web app's screens under apps/web/src (a Svelte component, a dialog or popover, page load data, a browser request, a timer, the sidebar) or its browser tests and built-screen shots under apps/web/tests/e2e. Holds the rules for popovers and layout pins, timers, load data, e2e runs, shots and planted faults in a screen, each from a recorded failure.
---

# frontend

Screen-side rules, each with a recorded failure behind it. Nothing here is general advice. The test-first loop is in `testing`; server rules are in `backend`.

## Popovers, dialogs and layout

- An entry popover is not portaled: `apps/web/src/lib/journal/ImportPopover.svelte` and `apps/web/src/lib/journal/ManualPopover.svelte` render inside the Journal ID cell and inherit its text rules. A text rule on a shared cell gets a shot of every popover state, the tallest at 1280 and at 390 wide (POLY-222: `nowrap` on the cell stopped popover text wrapping; unit tests and svelte-check passed).
- A popover variant sets `--pop-max`, never `max-height`: the base rule in `apps/web/src/lib/journal/journal.css` caps the height at the space available. An override put a tall popover above the page top twice (POLY-219, POLY-222).
- A pop-over placed inside a dialog body that scrolls down is clipped sideways. Fit it on open against the nearest scrolling ancestor (POLY-253, commit 37aacafa6).
- A box-inside-dialog assertion never scrolls the box into view first: that slides the body and passes on the fault. Measure in place, and assert the body has not scrolled sideways (POLY-253, commit ae17d3f80).
- A styled class is never put on a new element to reuse its script hook: the element takes the class's size. Widen the hook's selector (POLY-218: a text button took a 24px icon size and wrapped to six lines).
- Whatever depends on a list's height (a scroll cue, the scroll to the chosen row) is read after the fit step and on resize, never once on the row count. The rule lives in a pure function such as `scrollCues` in `apps/web/src/lib/accounts/picker.ts` (POLY-262: the cue stayed off until the first scroll; only an e2e check in CI saw it).
- A sidebar button with visible text takes its rail name from `rail:sr-only` on the text (`apps/web/src/lib/shell/Sidebar.svelte`), never an `aria-label`: the label trips the accessibility check in `apps/web/tests/e2e/shell.spec.ts`. Any shell change runs that spec (POLY-225).

## Timers, requests and load data

- A timer's callback is an inline arrow that only writes state; an effect on that state sends the request. `apps/web/src/keepalive-source.test.ts` scans every browser source file and refuses anything else, so a new timer or request means the whole web unit suite, not the touched module's tests (POLY-219, POLY-225).
- A changing request to `/api/v1` with no body still sends `{}` as JSON: `apps/web/src/hooks.server.ts` answers 415 `unsupported_media_type` before the route runs. DELETE is the exception. A mocked fetch does not show it; check one real answer (POLY-204).
- Load data never carries the request's clock: two loads of one page then differ, and the tests that compare two loads go red. The server writes the finished words (POLY-226).
- A button that changes from a warning to "save anyway" in place is passed by a double click. Ignore a confirm within 600 ms and a click with `event.detail >= 2` (POLY-192, a blocking security finding).
- A field the server refuses, not cuts, carries no `maxlength`: a paste would be cut silently. A drawing may carry one; do not copy it (POLY-192).

## Browser tests and shots

- A viewer test asserts the name on screen, taken from the fixture's own table (`REVIEW_NAMES` in `apps/web/tests/e2e/review-fixtures.ts`). A pattern such as "not a manager" passes on the wrong words, and a check of the page data passes when another part of the page holds the name (POLY-198, POLY-304).
- A layout pin that holds by chance cannot go red. Read the computed style or measure, and show the pin red on a planted fault (POLY-218).
- A planted fault in a screen must reach the assertion it names: one that breaks an earlier line of the same test reads as a survivor. Each browser plant costs a full build, about ninety seconds (POLY-304).
- Look at every shot before reporting, and compare the files: a second `goto` to the same address with a new `#hash` does not reload, so the phone shot keeps the desktop state. Go to `about:blank` between widths (POLY-206, POLY-218).
- Never release a held network stub inside the state setup: the loading shot then shows the loaded page (POLY-206).
- A shot taken right after opening a row waits for its content, or for about 600 ms after a rotating chevron (POLY-221, POLY-262).
- A second `role="status"` on a page breaks every test there that reads `page.getByRole('status')` unscoped: the locator must resolve to one element. Scope the new one, or the old reads (POLY-284: reproduced in Chromium; 31 unscoped reads in `apps/web/tests`).
- New connection shows a disabled Save while the provider answers: wait for the cards. A test that opens New connection is a `*-cases.ts` module imported by `apps/web/tests/e2e/connections.spec.ts`, never its own spec (POLY-253).
- Every window with a Save has a browser test that presses it (POLY-253: New connection sent no feed start, so every Save was refused; found by the Principal on staging).
- Dialog behaviour is tested in Playwright with `page.route` mocks: the web unit harness renders through `svelte/server` only, where bits-ui `Dialog.Portal` renders nothing (POLY-215: measured on OpeningDialog).
- A browser finding says how it was established. Visible means `elementFromPoint` at the element's centre, or a shot: an element's own size or style cannot see something covering it. A status code in the network log is not proof of a server answer (an aborted, a refused and a real 304 can all read 503): confirm it in the server's log. A log entry is not proof that a request left the page. (WORKFLOW, moved by POLY-318)

## Gotchas

- `--repeat-each` on a spec that creates named rows collides with itself on one database. Use separate single-worker runs (POLY-218).
- macOS has no `timeout` command: a backgrounded `timeout 600 …` exits 0 having run nothing (POLY-218).
- A scratch spec written into the e2e folder while a suite run is starting is collected into that run (POLY-218).
- `pnpm exec tsc` in `apps/web` reports false errors on Svelte imports; the typecheck is `pnpm -r typecheck` (recorded on POLY-306: during POLY-304 it printed TS2614 on two `*.svelte` imports the real typecheck passes).
- Real-route shots catch what stub shots miss: take them before saying a screen is done (POLY-225: labels from two sources, raw enum words).
- A page that imports a dialog using `$app/navigation` needs `vi.mock('$app/navigation', …)` in every server-render test of that page (POLY-284: without the mock, `custodial-accounts/page.ssr.test.ts` fails at import and no test runs).
