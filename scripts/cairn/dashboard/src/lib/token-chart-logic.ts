// PT-79: the pure selection/sort/caption seam for the token/cost
// dashboard block (architect's addendum, a375ff7, "token-chart-logic.ts
// -- the pure seam"; role-palette mechanism amended, ad940d3 §2).
// Deliberately has NO svelte/DOM/fetch dependency -- every selection,
// ordering, and caption-string assertion belongs here, tested via
// `node --test scripts/cairn/tests/js/token-chart-logic.test.js`, no
// browser, mirroring how board-logic.js is already split from board.js.
// TokenCostChart.svelte imports this and does rendering only.
//
// PT-104 (architect's gate-1 brief, PT-104.md): the wire payload type
// (`TokenCounters`/`TokenKind`/`TokenIssueTotal`/`TokensPayload`) has
// exactly one owner -- `dashboard-api.ts`, the fetch layer -- imported
// here rather than redeclared; the two copies had already drifted (5
// svelte-check errors) before this module got the fields the other one
// was missing.
import type { TokenIssueTotal, TokensPayload, TokenKind, TokenCounters } from './dashboard-api';

export const DEFAULT_BAR_LIMIT = 12;

export type Metric = 'tokens' | 'cost';

// PT-88 gate-1 ruling (PT-88.md @ c66be43, item (a)): a mode of
// `selectBars`/`formatCaption`, not a sibling function -- `selectBars`
// is the one place that decides which kinds appear and in what order,
// and a sibling would have to restate the milestone/`main` placement
// rules, which is how two orderings drift apart.
export type Order = 'ranked' | 'chronological';

// The raw value one issue contributes on the currently displayed axis --
// summed tokens (all four counters) for 'tokens', cost_usd (0 when
// unpriced/null -- a bar chart has no way to draw "unknown height") for
// 'cost'.
export function barValue(issue: TokenIssueTotal, metric: Metric): number {
	if (metric === 'cost') {
		return issue.total.cost_usd ?? 0;
	}
	return issue.total.input + issue.total.cache_write + issue.total.cache_read + issue.total.output;
}

// Top-N by the DISPLAYED metric, `main` always appended LAST regardless
// of its own rank or value -- never subject to the top-N cut, never
// sorted in among the ranked real issues. Selection AND order both
// follow `metric` (architect's ruling, PT-79 §4): the top-12-by-tokens
// and top-12-by-cost sets differ on the real corpus, so pinning
// selection to one metric would make the other view silently omit real
// contenders while still calling itself complete.
// team-lead's narrow-width re-check on 078ad9e (delta N2): the ORIGINAL
// x-axis label-thinning fix used a fixed 20-bar-count threshold, so 13
// bars never thinned regardless of viewport width -- but 13 bars already
// overlap at a 500px plot, and the same 13 fit fine at 1200px. What
// actually determines overlap is pixels-per-bar vs. label width, not bar
// count, so this takes both as inputs (extracted here, not left inline
// in TokenCostChart.svelte, so it's unit-testable without a browser/DOM
// -- the component's own job is only to MEASURE the real plot width and
// label width via a ResizeObserver/canvas measureText and hand both
// numbers to this pure function). `X_AXIS_LABEL_GAP` is a small breathing
// margin between adjacent visible labels, baked in here rather than a
// 4th parameter -- this function's whole contract is "given these three
// numbers, what step", not a place to grow a second knob.
const X_AXIS_LABEL_GAP = 8;

export function tickEveryNth(barCount: number, plotWidthPx: number, labelWidthPx: number): number {
	if (barCount <= 0) return 1;
	const perBarWidth = plotWidthPx / barCount;
	const neededWidth = labelWidthPx + X_AXIS_LABEL_GAP;
	if (perBarWidth >= neededWidth) return 1;
	return Math.max(1, Math.ceil(neededWidth / perBarWidth));
}

// PT-101 gate-1 ruling, RE-ISSUED (PT-101.md @ d7f7d3a, superseding
// @3b42f3c): a sub-pixel column (a total that renders under 1 px on the
// shared y-scale) is present in the DOM but invisible to a human --
// indistinguishable from a zero-total issue. Rejected mechanism, measured:
// a value floor (raising the row's own data) would make the tooltip lie
// about the true total, so the fix is an OVERLAY the component draws on
// top of the unmodified bars -- this function only REPORTS which columns
// need one; it never touches chart data, the y-scale, or the stack.
export const MIN_BAR_PX = 1;

export type SubPixelColumn = { issue: string; heightPx: number; topSeriesKey: string };

// Pure and DOM-free (unit-tested in node, no layerchart/browser dependency)
// -- `yMax`/`plotHeightPx` are numbers the component measures/computes
// itself (yMax from the same stacked totals that feed the y-scale,
// plotHeightPx from the existing measureChart ResizeObserver), never
// read from a layerchart context here, so this stays testable without a
// DOM. `rows` is chartData's own row shape: `{ issue, kind, <seriesKey>:
// number, ... }`.
export function subPixelColumns(
	rows: Array<Record<string, string | number>>,
	seriesKeys: string[],
	yMax: number,
	plotHeightPx: number,
	minPx: number = MIN_BAR_PX,
): SubPixelColumn[] {
	if (yMax <= 0 || plotHeightPx <= 0) return [];
	const result: SubPixelColumn[] = [];
	for (const row of rows) {
		const total = seriesKeys.reduce((sum, k) => sum + (Number(row[k]) || 0), 0);
		if (total === 0) continue; // decided line (c): a zero total stays at a true 0px, never reported
		const heightPx = (total / yMax) * plotHeightPx;
		if (heightPx >= minPx) continue;
		// `topSeriesKey`: the stack-top series (last in `seriesKeys`, matching
		// stacking order) WITH A NON-ZERO VALUE -- a trailing zero-valued
		// series must not be reported as the segment the overlay borrows its
		// colour from.
		let topSeriesKey = seriesKeys[seriesKeys.length - 1];
		for (let i = seriesKeys.length - 1; i >= 0; i--) {
			if (Number(row[seriesKeys[i]]) > 0) {
				topSeriesKey = seriesKeys[i];
				break;
			}
		}
		result.push({ issue: row.issue as string, heightPx, topSeriesKey });
	}
	return result;
}

// PT-84 §6/§7: milestone bars get `main`'s existing treatment -- excluded
// from the top-N ranking cut applied to real issues, never re-ranked by
// their own value (they stay in PAYLOAD order, i.e. the board's milestone
// order the server applies, POLY-231: cairnlib/milestone_order.py,
// process/TRACKER.md) -- and are placed AFTER
// the ranked/limited issue bars but BEFORE the trailing `main` bar (§6:
// "milestone buckets rank after all issue bars and before main").
// PT-88 gate-1 ruling, item (a): the chronological branch starts from
// `issues.filter((i) => i.kind === 'issue')` -- no limit, and no
// `main`/milestone bars: in this mode the x-axis means POSITION IN THE
// ISSUE SEQUENCE, and neither bucket has one. Drawing `main` at the
// right-hand end would read as "the most recent issue" -- the exact
// misreading this mode exists to remove.
//
// PT-102 (amended, re-issued ruling, PT-102.md @ ccd4f48, item (b)):
// superseded PT-88's "payload order = chronological" -- id order is
// FILING order, not WORK order. The sort key is `closed_at` (server-
// computed, reused from the throughput chart's own status->done
// detection): closed issues ascending by `closed_at`, open issues (no
// `closed_at`) after every closed one. A STABLE sort on
// `(hasClosedAt ? 0 : 1, closed_at ?? '')` reproduces the id tie-break
// for free within each group -- the payload is id-ascending and
// `Array.prototype.sort` is stable (ES2019) -- so the client never
// parses an id, which PT-88 forbade.
export function selectBars(
	issues: TokenIssueTotal[],
	metric: Metric,
	limit: number = DEFAULT_BAR_LIMIT,
	showAll: boolean = false,
	order: Order = 'ranked',
): TokenIssueTotal[] {
	if (order === 'chronological') {
		const realIssues = issues.filter((i) => i.kind === 'issue');
		return [...realIssues].sort((a, b) => {
			const aRank = a.closed_at ? 0 : 1;
			const bRank = b.closed_at ? 0 : 1;
			if (aRank !== bRank) return aRank - bRank;
			return (a.closed_at ?? '').localeCompare(b.closed_at ?? '');
		});
	}
	const real = issues.filter((i) => i.kind === 'issue');
	const milestones = issues.filter((i) => i.kind === 'milestone');
	const main = issues.find((i) => i.kind === 'main');
	const ranked = [...real].sort((a, b) => barValue(b, metric) - barValue(a, metric));
	const visible = showAll ? ranked : ranked.slice(0, limit);
	const withMilestones = [...visible, ...milestones];
	return main ? [...withMilestones, main] : withMilestones;
}

// Addendum's exact caption string shapes (verbatim sentence order):
// tokens view leads "Tokens are exact.", cost view leads with the
// "estimated" dollar caveat naming prices.retrieved; both then state
// what's shown (top-N-of-total, or "all N" when nothing was cut) and the
// retention-window caveat; the unpriced-models suffix is appended only
// when non-empty. Every value interpolated from `payload` -- no literal
// dates or counts hardcoded in the component that calls this.
// PT-88 gate-1 ruling, item (c): the chronological branch changes only
// the middle "what's shown" sentence and, when the payload carries any
// non-issue bucket (main or a milestone bar), appends one omission
// sentence explaining why neither is drawn. `payload.milestone_caption`
// is never appended in chronological mode -- it explains milestone
// BARS, and chronological mode never shows any.
// PT-102 (amended, re-issued ruling, item (d)): supersedes the middle
// sentence a second time -- "in the order closed", not "in the order
// opened" (the sort key is now close date). The shared-earliest-date
// clause from the retired `first_active` ruling is dropped entirely
// (close dates are real per-issue dates, no bulk-window block to
// disclose); a new still-open clause names how many `kind: 'issue'`
// bars carry no `closed_at`, appended only when at least one does.
export function formatCaption(
	payload: TokensPayload,
	metric: Metric,
	shown: number,
	total: number,
	order: Order = 'ranked',
): string {
	const parts: string[] = [];
	if (metric === 'cost') {
		parts.push(
			`Dollars are estimated from published list prices retrieved ${payload.prices.retrieved ?? 'unknown'} — standard speed, global inference, no discounts.`,
		);
	} else {
		parts.push('Tokens are exact.');
	}

	const basis = metric === 'cost' ? 'estimated cost' : 'tokens';
	if (order === 'chronological') {
		parts.push(`Showing all ${total} issues in the order closed, by ${basis}.`);
		if (payload.issues.some((i) => i.kind !== 'issue')) {
			parts.push('Milestone and main buckets are omitted here — neither has a place in the issue sequence.');
		}
		// Verdict delta 1 (PT-102.md @ 663eb0a): the ruling's own supplied
		// sentence didn't pluralize -- explicit singular/plural branches.
		const openCount = payload.issues.filter((i) => i.kind === 'issue' && !i.closed_at).length;
		if (openCount === 1) {
			parts.push('1 issue is still open and is shown last.');
		} else if (openCount > 1) {
			parts.push(`${openCount} issues are still open and are shown last.`);
		}
	} else if (shown >= total) {
		parts.push(`Showing all ${total} issues, ordered by ${basis}.`);
	} else {
		parts.push(`Showing the top ${shown} of ${total} issues by ${basis}, plus main.`);
	}

	parts.push(
		`History begins ${payload.window_start ?? 'unknown'}; earlier work predates the local transcript retention window and was never recorded.`,
	);

	const unpriced = payload.prices.unpriced_models ?? [];
	if (unpriced.length > 0) {
		parts.push(`${unpriced.length} model(s) have no published rate and are excluded from cost: ${unpriced.join(', ')}.`);
	}

	// PT-84 §7: appended VERBATIM, last -- server-composed
	// (build_tokens_payload), never recomposed or reworded here. Absent
	// (null) whenever the payload carries no milestone bucket, so a
	// payload with none never mentions milestones at all. PT-88: never
	// appended in chronological mode, regardless -- see the docstring above.
	if (order !== 'chronological' && payload.milestone_caption) {
		parts.push(payload.milestone_caption);
	}

	return parts.join(' ');
}

// PT-79 amendment (ad940d3 §2): the role-color ASSIGNMENT MECHANISM is
// ruled here (a pure function of role name, via this explicit append-only
// list -- never roster directory order, never rank in the current
// payload, so a role keeps its colour across reloads AND across data
// changes). The 8 hue values AND this membership list were an escalated
// design-system decision (ux-designer's token proposal, commit fd6df5c;
// mechanism amendment 962f3e9 unblocked applying it) -- see
// scripts/cairn/board/theme/design-system-spec.md § Categorical role palette (PT-79)
// for the full derivation/evidence. Order here matches app.css's
// --chart-role-1..8 index exactly (position 0 -> --chart-role-1, etc.).
// `frontend-lead`/`backend-lead` were considered and explicitly folded
// into `other` (both are Implement-phase specialist variants
// `implementation-lead` already covers as the generalist case, and were
// the two lowest-volume roles in the real corpus at decision time) --
// promoting either later is a pure append to this list, never a
// reshuffle of the existing 8. `mcp-broker` was already outside the
// 10-role enumeration this decision was made against.
export const ROLE_TOKEN_ORDER: string[] = [
	'team-lead',
	'product-manager',
	'architect',
	'ux-designer',
	'seceng',
	'devops-engineer',
	'implementation-lead',
	'qa-engineer',
];

// Three distinct fold buckets, not one shared grey (design-system-spec's
// "Guard series and the 'other' fold" section, ad940d3 §2's "a grouped
// bucket must announce itself"): `auxiliary` (cheap-model overhead) and
// `subagent-unattributed` (the role-resolution failure guard -- "guards
// should be visible") each get their OWN neutral, distinct from the
// generic `other` fold for any role simply outside ROLE_TOKEN_ORDER.
// Collapsing all three into one grey would make it impossible to tell,
// at a glance, routine overhead from an attribution failure worth
// investigating. The caller maps these three series keys to
// --chart-role-guard-aux / --chart-role-guard-unattributed /
// --chart-role-other respectively -- this function only answers "which
// of the (up to) 11 series does this one role belong to".
export function roleTokenSeries(role: string): string {
	if (ROLE_TOKEN_ORDER.includes(role)) return role;
	if (role === 'auxiliary') return 'auxiliary';
	if (role === 'subagent-unattributed') return 'subagent-unattributed';
	return 'other';
}
