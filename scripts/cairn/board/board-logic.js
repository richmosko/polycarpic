// board-logic.js — pure-logic functions extracted from board.js (PT-22).
//
// Vanilla JS, no framework, no CDN, no module system, no build step --
// the exact same "works offline" contract board.js itself carries. A
// plain <script>, loaded by board.html BEFORE board.js, exposing a
// single global via a top-level `var` (NOT `window.CairnLogic = ...`,
// no `module.exports`, no ES `import`/`export` -- architect's ruling,
// 2026-08-21: a top-level `var` lands on the global object in both
// environments this file runs in -- `window` in a real browser, a
// node:vm sandbox's context object in the test harness -- so one file
// serves both with zero dual-mode branching):
//
//   var CairnLogic = (function () { ... return {...}; })();
//
// board.js's own IIFE reads the global `CairnLogic` by normal scope
// lookup (no `window.` prefix needed there either) and destructures at
// the top (`var isDraggable = CairnLogic.isDraggable;` etc.) -- loading
// board-logic.js in the wrong order (or not at all) fails loudly at
// board.js's very first line that touches CairnLogic, rather than
// quietly producing `undefined` deep inside a render.
//
// CONVENTION (architect's PT-3/PT-22 review): every function below is
// called from a SYNCHRONOUS RENDER PASS ONLY -- board.js's
// renderHeader()/renderKanban() both snapshot `var board = state.board`
// at the top before calling into here, so these functions always see the
// current board. None of them may be called from inside a `.then()`
// callback (e.g. after apiMutateIssue resolves) without first re-checking
// that the board these functions would read is still the one the
// callback was issued against -- a function taking `board` as an
// explicit parameter is only as fresh as whatever the caller captured,
// and a stale capture across an async boundary would silently reintroduce
// the exact class of bug this extraction exists to close structurally
// (PT-3's milestoneLabel/milestoneMajor collisions). This is a code-read
// audit item on every call site, not something a pure-logic unit test
// can catch.

var CairnLogic = (function () {
  "use strict";

  // PT-55 (architect ruling § 3): pure predicate over a query string --
  // board.js calls this with `window.location.search` to decide whether
  // to add the `embed` class to `<body>` (which board.css uses to hide
  // exactly two things: the wordmark and the Dashboard tab -- the latter
  // would otherwise let a viewer load the whole dashboard SPA inside its
  // own board panel). Hand-parsed rather than `new URLSearchParams(...)`
  // -- this file's own node:vm test harness (helpers.js) evaluates it in
  // a bare vm context with no Node/Web-platform globals beyond core
  // ECMAScript (URLSearchParams is a WHATWG URL-API global, not part of
  // the language itself, so it's absent there the same way `fetch`/
  // `console`/`URL` are), and every other CairnLogic function is already
  // dependency-free by the same convention -- this one shouldn't be the
  // first exception. First-match-wins on a repeated key, matching
  // `URLSearchParams#get`'s own semantics even though this doesn't use
  // it. Only the literal `"1"` counts as on -- `?embed` (no value),
  // `?embed=true`, `?embed=0` are all off, same "one accepted spelling"
  // posture PT-42's `?archived=1` already established. Never throws on
  // `null`/`undefined` input.
  function isEmbedMode(search) {
    var qs = search || "";
    if (qs.charAt(0) === "?") qs = qs.slice(1);
    if (qs === "") return false;
    var pairs = qs.split("&");
    for (var i = 0; i < pairs.length; i++) {
      var eq = pairs[i].indexOf("=");
      var key = eq === -1 ? pairs[i] : pairs[i].slice(0, eq);
      if (key !== "embed") continue;
      var value = eq === -1 ? "" : pairs[i].slice(eq + 1);
      return value === "1";
    }
    return false;
  }

  // PT-55 (Validate-phase fix, team-lead's browser-tested repro): the
  // board's own Kanban/List view-tab `href`s are static markup in
  // board.html ("/" and "/list", no query string) -- clicking one inside
  // the dashboard's embedded frame navigated the frame WITHOUT `embed=1`,
  // un-suppressing the wordmark/#tab-dashboard the instant a viewer
  // switched views (the exact recursive-load bug `isEmbedMode` exists to
  // prevent, reintroduced one click later). Pure function, not a DOM
  // write, so it's unit-testable without a DOM: appends `embed=1` to
  // `path` when `embedOn` is true, returns `path` unchanged otherwise.
  //
  // Architect's diff-review nit: merges into an EXISTING query string
  // rather than assuming `path` is always bare. Both current callers
  // ("/", "/list") happen to be bare, so this was previously harmless in
  // practice -- but the function is exported and reads general, and a
  // future caller passing e.g. "/list?foo=1" would otherwise get back
  // "/list?foo=1?embed=1", a malformed URL. One extra character
  // (`indexOf` check) removes a trap that would only surface on reuse.
  function embedAwareHref(path, embedOn) {
    if (!embedOn) return path;
    return path + (path.indexOf("?") === -1 ? "?" : "&") + "embed=1";
  }

  // The distinct truthy values among `values`, sorted ascending -- the
  // filter-assignee/filter-label dropdown dedup. PT-23 extraction from
  // board.js's own uniqueSorted, fixed in the same move: uses
  // Object.create(null) internally (architect's finding), not a bare
  // {} -- a value shaped like "constructor"/"toString"/"hasOwnProperty"
  // reads as already-seen on a bare {} the moment it's looked up, before
  // anything is inserted, and silently drops from the option list.
  function uniqueSorted(values) {
    var set = Object.create(null);
    (values || []).forEach(function (v) { if (v) set[v] = true; });
    return Object.keys(set).sort();
  }

  // The id of the one root in board.roots marked primary, or null when
  // board is falsy, board.roots is absent/empty, or no root is primary.
  // Every other function below that takes a `primaryId` parameter treats
  // a null value as "no repo dimension is known at all" (a roots-less
  // payload -- e.g. board.js cached against an older cairn serve process,
  // since _send_static sends no Cache-Control) -- distinct from "a real
  // primaryId that just doesn't match anything". Pre-existing function
  // (PT-3), extracted verbatim.
  function primaryRootId(board) {
    var roots = (board && board.roots) || [];
    for (var i = 0; i < roots.length; i++) {
      if (roots[i].primary) return roots[i].id;
    }
    return null;
  }

  // Internal: the milestone record matching `id` (and `repo === repoId`
  // when repoId is given). Milestone ids are NOT unique across roots (a
  // milestone "0.5" in repo A is unrelated to one in repo B) -- an
  // unscoped lookup silently returns whichever root's record happened to
  // land first in the concatenated /api/board payload. `repoId == null`
  // means "don't scope by repo" (single-root callers, or callers that
  // already know `id` is unambiguous).
  function milestoneRecord(board, id, repoId) {
    var candidates = ((board && board.milestones) || []).filter(function (m) {
      return m.id === id;
    });
    return repoId != null
      ? candidates.filter(function (m) { return m.repo === repoId; })[0]
      : candidates[0];
  }

  // "id · name" when a repo-scoped match has a name; falls back to the
  // bare id otherwise (no match at all, or a match with no name).
  // Pre-existing function (PT-16/PT-3), extracted verbatim -- already
  // pure, already took board/id/repoId as parameters.
  function milestoneLabel(board, id, repoId) {
    var ms = milestoneRecord(board, id, repoId);
    return ms && ms.name ? id + " · " + ms.name : id;
  }

  // The `major` of the milestone matching milestoneId (repo-scoped when
  // repoId given), or null. Signature change from board.js's
  // pre-extraction version: takes `board` explicitly instead of reading
  // `state.board.milestones` via closure -- the "params over closure"
  // fix the extraction requires. Callers in board.js now pass
  // `state.board` explicitly.
  function milestoneMajor(board, milestoneId, repoId) {
    var ms = milestoneRecord(board, milestoneId, repoId);
    return ms ? ms.major : null;
  }

  // The distinct ids among `majors`, in first-seen order (later
  // duplicates dropped) -- the major-tabs bar's dedup. Returns bare ids,
  // not the full major records: the tab-button loop only ever reads
  // `major.id` (button label + the onclick's `state.currentMajor`
  // assignment), so which of two identical-id major records "won" isn't
  // observable in the rendered board. Majors aren't repo-qualified in
  // this template's versioning convention (every repo's founding major is
  // typically V1), so the VISIBLE tab bar dedupes by bare id (team-lead's
  // ruling) -- this function does the dedup only; it does not decide
  // filtering semantics (board.js's union-comparison logic, unchanged, is
  // not part of this extraction).
  function dedupeMajorIds(majors) {
    // PT-23 (architect's finding): Object.create(null), not a bare {} --
    // a bare {} inherits Object.prototype, so a major id shaped like
    // "constructor"/"toString"/"hasOwnProperty" reads as already-seen
    // (truthy) the very first time it's looked up, before anything is
    // ever inserted, and silently drops from the tab bar. Unreachable
    // today (major ids are version strings) but load-bearing the moment
    // that's not true, and costs nothing for the normal case.
    var seen = Object.create(null);
    var out = [];
    (majors || []).forEach(function (m) {
      if (seen[m.id]) return;
      seen[m.id] = true;
      out.push(m.id);
    });
    return out;
  }

  // {done, total, isComplete} among `issues` belonging to `milestone` --
  // matched by `issue.milestone === milestone.id && issue.repo ===
  // milestone.repo` (repo-scoped: the PT-3 progress-strip fix, so two
  // repos' same-id milestones never fuse their counts into one shared,
  // wrong number).
  //
  // PT-44 (joint PT-40/43/44 ruling § 3): `isComplete` (`milestone.status
  // === "done" || milestone.status === "cancelled"`) is what makes
  // PT-43's "0/0 for an archived-away milestone" bug UNREPRESENTABLE --
  // callers render "n/m" only when isComplete is false, and a checkmark/
  // no-ratio treatment when true ("decided by the milestone's own
  // status, not by counting archive/", the ruling's own wording). This
  // function's OWN job stays "count done/total" -- it does NOT suppress
  // the ratio itself when isComplete is true; that's a rendering decision
  // at the caller, not something a pure counting function should hide.
  // No archive-read here either way: this function counts whatever is in
  // `issues` (ordinary members once Show-archived is on, PT-42) -- never
  // reaches into archive/ itself, by construction.
  function milestoneProgress(issues, milestone) {
    var msIssues = (issues || []).filter(function (i) {
      return i.milestone === milestone.id && i.repo === milestone.repo;
    });
    var done = msIssues.filter(function (i) { return i.status === "done"; }).length;
    var isComplete = milestone.status === "done" || milestone.status === "cancelled";
    return { done: done, total: msIssues.length, isComplete: isComplete };
  }

  // The shared "repo::milestone" key -- THE extraction that matters most
  // (architect's finding): both the filter-milestone select's option
  // builder (uniqueMilestoneKeys, below) and filteredIssues' comparison
  // must call this SAME function, not two independently hand-written
  // expressions that happen to agree today and can silently drift
  // tomorrow. Converts a hand-maintained invariant into a structural one.
  //
  // DEVIATION FROM VERBATIM (named explicitly, per architect's review,
  // 2026-08-21): the two pre-extraction inline expressions this replaces
  // (`issue.repo + "::" + (issue.milestone || "")` in filteredIssues,
  // `i.repo + "::" + i.milestone` in the msPairs builder) did NOT guard
  // `issue.repo` -- on a roots-less payload (issue.repo undefined) both
  // produced the literal string "undefined::0.5". This version guards it
  // (`issue.repo || ""`), producing "::0.5" instead. Verified safe: the
  // change is symmetric (both the producer and the sole consumer of this
  // key go through this same function now, so producer/consumer
  // agreement holds either way), and the key is never displayed -- only
  // used as a <select> option `value`, with the visible label coming from
  // milestoneLabel -- so nothing user-visible moves. Kept because
  // "undefined::0.5" landing in a DOM attribute is worse than "::0.5" for
  // no offsetting benefit, but flagged explicitly rather than folded
  // silently into a commit whose contract is "moved verbatim" -- an
  // extraction that quietly normalises a comparison is exactly the
  // failure mode a mechanical body-diff exists to catch, and this is the
  // one real instance of it in this pass.
  function issueMilestoneKey(issue) {
    return (issue.repo || "") + "::" + (issue.milestone || "");
  }

  // One {key, repo, milestone} entry per distinct issueMilestoneKey(issue)
  // among `issues` that have a non-null milestone, sorted by key
  // ascending -- the filter-milestone select's option list (PT-3's
  // `msPairs` block in renderHeader, extracted). Built from
  // issueMilestoneKey itself, not a second hand-written concatenation --
  // that's what makes the agreement with filteredIssues' comparison
  // structural rather than coincidental.
  //
  // DELIBERATELY a bare {}, not Object.create(null) (PT-23, qa-engineer's
  // finding, verified by architect 2026-08-21) -- unlike dedupeMajorIds/
  // uniqueSorted/groupByMilestone, this `seen` set is keyed by
  // issueMilestoneKey's composite "repo::milestone" string (e.g.
  // "PT::constructor"), which always contains "::" -- no
  // Object.prototype member name does, so no inherited key can ever be
  // hit here. Safe by construction, not by omission. Three other sets in
  // this file use Object.create(null); do not "harmonise" this one to
  // match them without re-deriving this reasoning first (see
  // laneStateKey's matching note for the same pattern on the absent-repo
  // question).
  //
  // POLY-231: sorted by repo, then by compareMilestoneIds over that
  // repo's records in `milestones` (natural id order without them).
  function uniqueMilestoneKeys(issues, milestones) {
    var seen = {};
    var out = [];
    (issues || []).forEach(function (issue) {
      if (!issue.milestone) return;
      var key = issueMilestoneKey(issue);
      if (seen[key]) return;
      seen[key] = true;
      out.push({ key: key, repo: issue.repo, milestone: issue.milestone });
    });
    var cmpByRepo = Object.create(null);
    function cmpFor(repo) {
      var r = repo == null ? "" : String(repo);
      if (!(r in cmpByRepo)) {
        cmpByRepo[r] = compareMilestoneIds((milestones || []).filter(function (ms) {
          return (ms.repo == null ? "" : String(ms.repo)) === r;
        }));
      }
      return cmpByRepo[r];
    }
    out.sort(function (a, b) {
      var ra = a.repo == null ? "" : String(a.repo);
      var rb = b.repo == null ? "" : String(b.repo);
      if (ra !== rb) return ra < rb ? -1 : 1;
      return cmpFor(ra)(a.milestone, b.milestone);
    });
    return out;
  }

  // `milestones` filtered to `m.repo === primaryId`, OR (the PT-3
  // null-guard fix, commit 89d5a30) every milestone when
  // `primaryId == null` -- a roots-less/repo-less payload; treat "no repo
  // dimension at all" as "everything is the primary" (the true pre-PT-3
  // fallback) rather than emptying the select. This is
  // new-issue-milestone's option-list filter -- DATA-INTEGRITY-CRITICAL:
  // creation always writes to the primary root, so offering a foreign
  // milestone id here would let a user create a primary-root issue
  // referencing a milestone `cairn check` would then flag as unknown.
  function primaryMilestones(milestones, primaryId) {
    return (milestones || []).filter(function (m) {
      return primaryId == null || m.repo === primaryId;
    });
  }

  // Can `issue` be dragged / mutated from this board? The shared
  // predicate (architect's finding): both cardEl (sets card.draggable)
  // and handleDrop's refusal-guard must call this SAME function -- they
  // were two independently-duplicated inline comparisons in PT-3 that
  // both needed the identical null-guard fix (commit 89d5a30) applied
  // separately when a roots-less payload made the naive comparison
  // `undefined === null` (false), silently killing drag on every card
  // and refusing every drop with a toast that blamed the wrong thing.
  // PT-42 (architect's ruling § 5): widened with `&& !issue.archived` --
  // an archived issue is read-only on the board (server-side 403 on
  // mutation), so it must not be draggable either. `!issue.archived`
  // treats a MISSING key as "not archived" (every real payload record
  // always carries it, PT-3's no-conditional-shape precedent -- this is
  // just the predicate's own behavior for a hand-built fixture that
  // omits it), only an explicit `true` disables dragging. Both cardEl
  // (card.draggable) and handleDrop's refusal-guard already call this ONE
  // shared predicate (PT-22), so the drag-disable falls out at both call
  // sites with no new call site to audit.
  function isDraggable(issue, primaryId) {
    return (primaryId == null || issue.repo === primaryId) && !issue.archived;
  }

  // `roots` sorted primary-first, then remaining roots by id ascending.
  // Extracted from renderKanban's orderedRoots.sort(...) comparator.
  // Second-tier: same "id comparison across roots" shape as the functions
  // above, no specific escaped defect, moved alongside the first tier
  // since it was already moving.
  function orderRoots(roots) {
    return (roots || []).slice().sort(function (a, b) {
      if (a.primary !== b.primary) return a.primary ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
  }

  // The composite collapse-state key for a milestone lane under repo
  // grouping -- "<repoId>::<milestoneKey>". Extracted from
  // milestoneLaneEl's stateKey construction (PT-3) -- the same "must
  // produce distinct keys per repo so collapsing one repo's lane doesn't
  // collapse another's" property as issueMilestoneKey, for swimlane
  // collapse state instead of the filter-milestone select. Second-tier,
  // same reasoning as orderRoots.
  //
  // DELIBERATELY does NOT guard `repoId` the way issueMilestoneKey guards
  // `issue.repo` (architect review, 2026-08-21) -- moved verbatim from
  // the original `root.id + "::" + key` / `soleRootId + "::" + key`
  // construction, so `laneStateKey(null, "0.5")` still yields
  // "null::0.5", unchanged from pre-extraction behavior. This key is
  // purely in-memory (PT-29: state.expandedLanes), never a DOM attribute value
  // and never displayed, so there was no "undefined"-in-a-user-visible-
  // place motivation to normalise it the way issueMilestoneKey's guard
  // was added. Two key builders now have different conventions for an
  // absent repo id -- that's intentional, not an oversight; do not
  // "harmonise" this one to match issueMilestoneKey without re-checking
  // this reasoning first.
  // PT-28 (architect's ruling, confirmation #4): since milestone/major ids
  // are now self-prefixed (e.g. "PT-0.6"), this function produces
  // DOUBLED-LOOKING keys like "PT::PT-0.6" -- repoId "PT", milestoneKey
  // "PT-0.6", joined by "::". That doubling is a COINCIDENCE, not
  // redundancy to collapse: the repo dimension in this composite is
  // load-bearing for multi-root correctness (it's what keeps two repos'
  // same-id milestones from toggling as one lane -- the bare-id-across-
  // roots defect class closed four times already: issueMilestoneKey,
  // isDraggable, groupByMilestone, childProgress); the prefix INSIDE the
  // milestone id is a completely different fact (which repo's convention
  // named this milestone) that merely happens to look similar when that
  // repo's own id is also its prefix. Do NOT "simplify" this to just
  // `milestoneKey` because it already carries a prefix -- that is exactly
  // how the fifth instance of this defect class would start: a project
  // whose prefix differs from its primaryRootId, or a milestone id that
  // isn't self-prefixed at all (a stale un-migrated repo), would silently
  // collapse two repos' lanes into one the moment that assumption is made.
  function laneStateKey(repoId, milestoneKey) {
    return repoId + "::" + milestoneKey;
  }

  // {order, groups} -- groups `issues` by `issue.milestone || "(none)"`;
  // `order` is the group keys sorted ascending. PT-23 extraction: this
  // block was duplicated VERBATIM in two places in board.js
  // (renderKanban's single-root branch and repoSectionEl) -- itself
  // another instance of PT-3's "duplicated inline expression" bug class
  // (the same shape issueMilestoneKey/isDraggable closed), found while
  // fixing the Object.prototype-collision issue rather than a separately
  // escaped defect. `groups` uses Object.create(null) internally
  // (architect's finding, same reasoning as uniqueSorted/dedupeMajorIds)
  // -- on a bare {}, a milestone id shaped like "constructor" is a
  // DIFFERENT failure mode than dedupeMajorIds' silent drop: `!groups[key]`
  // is false (the inherited function is truthy), so the `groups[key] = []`
  // branch is skipped, then `groups[key].push(issue)` calls `.push` on
  // `Object.prototype.constructor` -- which has no `.push` -- and THROWS
  // a TypeError that crashes the render, rather than silently vanishing.
  // Worse than dedupeMajorIds' failure mode, not the same one -- corrected
  // per architect's review, 2026-08-21, after an earlier draft of this
  // comment mistakenly generalised dedupeMajorIds' wording here without
  // re-deriving it for this function's actual code shape.
  //
  // POLY-231: `milestones` (the repo's milestone records) drives the lane
  // order through compareMilestoneIds; without it the lanes fall back to
  // natural id order, "(none)" last.
  function groupByMilestone(issues, milestones) {
    var groups = Object.create(null);
    var order = [];
    (issues || []).forEach(function (issue) {
      var key = issue.milestone || "(none)";
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(issue);
    });
    order.sort(compareMilestoneIds(milestones));
    return { order: order, groups: groups };
  }

  // PT-44 (joint PT-40/43/44 ruling § 2): "render a lane for every
  // milestone" -- groupByMilestone only ever produces a lane for a
  // milestone with at least one issue in the current filter; an
  // issue-less milestone (freshly created, or fully archived with
  // Show-archived off) needs an empty, collapsed lane too, or it vanishes
  // with no trace once the top progress strip (its only other home) is
  // retired (§7).
  //
  // Non-mutating -- returns a COPY (`order`/`groups` from the caller are
  // never touched in place), same convention as nextExpandedLanes/
  // expandAllLanes (PT-29). `milestones` is scoped to `repoId` INSIDE
  // this function (not assumed pre-filtered by the caller) -- a
  // milestone from a different repo is silently skipped. Ordering
  // (POLY-231): the whole lane list, issue-bearing and milestone-only
  // alike, is sorted by compareMilestoneIds over the repo's milestones,
  // so an issue-less lane takes its place in the milestone order rather
  // than sitting below every lane with issues; "(none)" -- if present at
  // all -- is always the final entry.
  function appendMilestoneOnlyLanes(order, groups, milestones, repoId) {
    var nextOrder = order.slice();
    var nextGroups = Object.create(null);
    for (var k in groups) {
      if (Object.prototype.hasOwnProperty.call(groups, k)) nextGroups[k] = groups[k];
    }
    var repoMilestones = (milestones || []).filter(function (ms) { return ms.repo === repoId; });
    repoMilestones.forEach(function (ms) {
      var key = ms.id;
      if (Object.prototype.hasOwnProperty.call(nextGroups, key)) return; // already an issue-bearing lane
      nextGroups[key] = [];
      nextOrder.push(key);
    });
    nextOrder.sort(compareMilestoneIds(repoMilestones));
    return { order: nextOrder, groups: nextGroups };
  }

  // PT-25: the shared "repo::parentId" key a child issue's `parent` field
  // must match to belong to a given parent issue -- mirrors
  // issueMilestoneKey's repo-scoping shape (architect's ruling #2). Repo-
  // scoped from the FIRST line, not added after a review finding:
  // build_board_payload's server-side child_counts (now removed) keyed
  // off the bare parent id with no repo dimension, safe only because it
  // ran per-root; computed client-side over the aggregated multi-root
  // payload, an unscoped key would fuse two repos' same-id issues'
  // children into one shared, wrong count -- the fourth instance of the
  // isDraggable/issueMilestoneKey/groupByMilestone bare-id-across-roots
  // defect class (all three caught late).
  function childKeyOf(issue) {
    return (issue.repo || "") + "::" + issue.parent;
  }

  // PT-26: renamed from PT-25's parentKeyOf (architect's ruling #4). Its
  // body was never parent-specific -- it's the issue's own repo-scoped
  // identity key -- and PT-26's blockersOf/blocksOf need exactly this
  // same key. A second, identically-bodied key function (a "blockerKeyOf")
  // would have been the fifth instance of the isDraggable/
  // issueMilestoneKey/groupByMilestone/childProgress bare-id-across-roots
  // defect class.
  function issueKeyOf(issue) {
    return (issue.repo || "") + "::" + issue.id;
  }

  // Numeric-aware id sort key -- the JS twin of cairn.py's _id_sort_key
  // (PT-2/PT-21). PT-25 names this a DRIFT PAIR (architect's ruling #4):
  // no shared-code seam exists across Python and JS in this stack, so the
  // same numeric-aware sort logic exists twice, by design; both sides are
  // tested against the SAME case list (PT-2 < PT-9 < PT-10,
  // tests/test_id_sort.py / tests/js/id-sort.test.js) so they cannot
  // silently diverge from each other. [prefix, number, full] -- falls
  // back to [full, -1, full] for anything that doesn't match
  // "<prefix>-<digits>", so a malformed id still sorts (just not
  // meaningfully) instead of throwing.
  //
  // POLY-51 (ruling §1): the trailing `[a-z]?` keeps a sub-issue's own
  // number as the tuple's numeric slot ("PT-26a" keys to the same
  // [prefix, n] as "PT-26"); the full-string tiebreak (a string is always
  // less than its own suffixed extension) is what orders PT-26 < PT-26a <
  // PT-26b < PT-27, with no change to the tuple shape or its callers.
  var ID_SORT_RE = /^(.*?)-(\d+)[a-z]?$/;
  function idSortKey(id) {
    var s = id == null ? "" : String(id);
    var m = ID_SORT_RE.exec(s);
    if (m) return [m[1], parseInt(m[2], 10), s];
    return [s, -1, s];
  }

  function compareByIdSortKey(a, b) {
    var ka = idSortKey(a.id);
    var kb = idSortKey(b.id);
    if (ka[0] !== kb[0]) return ka[0] < kb[0] ? -1 : 1;
    if (ka[1] !== kb[1]) return ka[1] - kb[1];
    return ka[2] < kb[2] ? -1 : ka[2] > kb[2] ? 1 : 0;
  }

  // POLY-231: THE milestone order -- the one comparison every place the
  // board lists milestones goes through (lanes with or without issues, the
  // new-issue select, the filter-milestone select, the list view's
  // Milestone column). Three keys, in this order:
  //   1. state group: in-progress, then planned (and paused, or any other
  //      open status), then done and cancelled, then archived (an
  //      archived record, whatever its status);
  //   2. inside a group, a milestone sorts after every id in its `after:`
  //      list (a topological order; an `after` id that is unknown or in
  //      another group is ignored, and a cycle -- which `cairn check`
  //      refuses -- never hangs: what is left goes in natural order);
  //   3. ties by naturalIdCompare.
  // A drift pair with cairnlib/milestone_order.py (the token chart and
  // `cairn check`): both sides are tested on the same case list.
  // process/TRACKER.md states the order.
  var NATURAL_RUN_RE = /\d+|\D+/g;
  function naturalRuns(id) {
    return (id == null ? "" : String(id)).match(NATURAL_RUN_RE) || [];
  }

  function naturalIdCompare(a, b) {
    var ra = naturalRuns(a);
    var rb = naturalRuns(b);
    var n = Math.min(ra.length, rb.length);
    for (var i = 0; i < n; i++) {
      var x = ra[i];
      var y = rb[i];
      var xd = /^\d/.test(x);
      var yd = /^\d/.test(y);
      if (xd && yd) {
        var dx = parseInt(x, 10) - parseInt(y, 10);
        if (dx !== 0) return dx < 0 ? -1 : 1;
      } else if (xd !== yd) {
        return xd ? -1 : 1; // a digit run before a text run, as the Python twin
      } else if (x !== y) {
        return x < y ? -1 : 1;
      }
    }
    if (ra.length !== rb.length) return ra.length < rb.length ? -1 : 1;
    var sa = a == null ? "" : String(a);
    var sb = b == null ? "" : String(b);
    return sa < sb ? -1 : sa > sb ? 1 : 0;
  }

  var MILESTONE_STATE_GROUP = { "in-progress": 0, planned: 1, done: 2, cancelled: 2 };
  function milestoneStateGroup(ms) {
    if (ms.archived) return 3;
    return Object.prototype.hasOwnProperty.call(MILESTONE_STATE_GROUP, ms.status)
      ? MILESTONE_STATE_GROUP[ms.status]
      : 1;
  }

  // One repo's records, ordered by the three keys. Kahn's algorithm with
  // the ready set kept in natural order, so key 3 decides every tie.
  function orderOneRepo(records) {
    var byId = Object.create(null);
    records.forEach(function (ms) {
      var id = String(ms.id);
      if (!(id in byId)) byId[id] = ms;
    });
    var ids = Object.keys(byId);
    var groups = [[], [], [], []];
    ids.forEach(function (id) { groups[milestoneStateGroup(byId[id])].push(id); });
    var out = [];
    groups.forEach(function (groupIds) {
      var inGroup = Object.create(null);
      groupIds.forEach(function (id) { inGroup[id] = true; });
      var waitsOn = Object.create(null);
      var followers = Object.create(null);
      groupIds.forEach(function (id) { waitsOn[id] = 0; followers[id] = []; });
      groupIds.forEach(function (id) {
        var after = byId[id].after;
        if (!Array.isArray(after)) return;
        var seen = Object.create(null);
        after.forEach(function (dep) {
          if (typeof dep !== "string" || dep === id || !inGroup[dep] || seen[dep]) return;
          seen[dep] = true;
          waitsOn[id] += 1;
          followers[dep].push(id);
        });
      });
      var remaining = groupIds.slice();
      while (remaining.length) {
        var ready = remaining.filter(function (id) { return waitsOn[id] === 0; });
        // A cycle: nothing is ready, so the rest goes in natural order.
        var next = (ready.length ? ready : remaining).slice().sort(naturalIdCompare)[0];
        out.push(next);
        remaining.splice(remaining.indexOf(next), 1);
        followers[next].forEach(function (f) { waitsOn[f] -= 1; });
      }
    });
    return out;
  }

  // The milestone ids of `milestones` in board order. Records carrying a
  // `repo` are ordered per repo (repos in order of first appearance);
  // a repo-less payload is one repo.
  function milestoneOrder(milestones) {
    var repos = [];
    var byRepo = Object.create(null);
    (milestones || []).forEach(function (ms) {
      if (!ms || ms.id == null) return;
      var repo = ms.repo == null ? "" : String(ms.repo);
      if (!(repo in byRepo)) { byRepo[repo] = []; repos.push(repo); }
      byRepo[repo].push(ms);
    });
    var out = [];
    repos.forEach(function (repo) { out = out.concat(orderOneRepo(byRepo[repo])); });
    return out;
  }

  // The comparator over bare milestone ids, built on milestoneOrder:
  // known ids in that order, unknown ids after them in natural order,
  // "(none)" always last. Pass the milestones of one repo.
  function compareMilestoneIds(milestones) {
    var rank = Object.create(null);
    milestoneOrder(milestones).forEach(function (id, i) { if (!(id in rank)) rank[id] = i; });
    return function (a, b) {
      if (a === b) return 0;
      if (a === "(none)") return 1;
      if (b === "(none)") return -1;
      var ka = a in rank;
      var kb = b in rank;
      if (ka && kb) return rank[a] - rank[b];
      if (ka !== kb) return ka ? -1 : 1;
      return naturalIdCompare(a, b);
    };
  }

  // POLY-231: the list view's row order. "milestone" sorts through
  // compareMilestoneIds over each issue's own repo (repos first by id,
  // issues with no milestone last when ascending); `sortDir` -1 reverses.
  // Every other key keeps the plain string compare. Returns a copy.
  function sortListIssues(issues, sortKey, sortDir, milestones) {
    var dir = sortDir === -1 ? -1 : 1;
    var cmpByRepo = Object.create(null);
    function cmpFor(repo) {
      if (!(repo in cmpByRepo)) {
        cmpByRepo[repo] = compareMilestoneIds((milestones || []).filter(function (ms) {
          return ms.repo == null || String(ms.repo) === repo;
        }));
      }
      return cmpByRepo[repo];
    }
    return (issues || []).slice().sort(function (a, b) {
      if (sortKey === "milestone") {
        var ra = a.repo == null ? "" : String(a.repo);
        var rb = b.repo == null ? "" : String(b.repo);
        if (ra !== rb) return (ra < rb ? -1 : 1) * dir;
        return cmpFor(ra)(a.milestone || "(none)", b.milestone || "(none)") * dir;
      }
      var av = a[sortKey] || "";
      var bv = b[sortKey] || "";
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    });
  }

  // The child records belonging to `issue`, unsorted -- THE single
  // membership rule for "is this a child of that issue". childProgress
  // counts over it, childrenOf sorts it, so the badge and the drawer
  // list cannot disagree about which issues count (the standing
  // duplicated-inline-expression criterion: one shared function, never
  // two hand-maintained copies of the same predicate).
  function childRecords(issues, issue) {
    var key = issueKeyOf(issue);
    return (issues || []).filter(function (i) { return childKeyOf(i) === key; });
  }

  // {done, total} among `issue`'s own children -- the board's parent-card
  // n/m badge, computed client-side, mirroring milestoneProgress's
  // done/total-over-a-filtered-set shape (architect's PT-25 ruling #1).
  // /api/board already carries every issue's `parent` and `status`, so
  // the client has everything the badge needs; the server-side
  // sub_issue_count this replaces was a second answer to the same
  // question and has been removed.
  function childProgress(issues, issue) {
    var kids = childRecords(issues, issue);
    var done = kids.filter(function (i) { return i.status === "done"; }).length;
    return { done: done, total: kids.length };
  }

  // `issue`'s own children (full records), sorted numerically by id
  // (idSortKey) -- the drawer's children list. Same repo-scoped key as
  // childProgress, so the two can never disagree on which issues count
  // as `issue`'s children.
  function childrenOf(issues, issue) {
    return childRecords(issues, issue).sort(compareByIdSortKey);
  }

  // POLY-56 (gate-1 ruling R1): relocated from board.js -- moving it here
  // is what gives it a JS test surface at all (M3: "lives in board.js, not
  // board-logic.js, so no JS test reaches it"). Its `items` half is GONE:
  // checklist rows are now server-parsed (`cairn.checklist_items`, one
  // parser, not two that could disagree) and arrive as `issue.
  // checklist_items`/`issue.checklist` on the API payloads. What survives
  // is only the description CUT the drawer's "Description" section still
  // needs -- the text before the first "## Acceptance criteria" heading.
  var AC_HEADING_RE = /^##\s*Acceptance criteria\s*$/;

  function splitAcceptanceCriteria(description) {
    var lines = (description || "").split("\n");
    var headingIdx = -1;
    for (var i = 0; i < lines.length; i++) {
      if (AC_HEADING_RE.test(lines[i])) { headingIdx = i; break; }
    }
    if (headingIdx === -1) return { description: description || "" };
    var descText = lines.slice(0, headingIdx).join("\n").replace(/\n+$/, "");
    return { description: descText };
  }

  // PT-26: the blocker records named in `issue.blocked_by`, sorted
  // numerically by id. Repo-scoped from the FIRST line: `blocked_by`
  // entries are same-root-only by construction (TRACKER.md § Dependencies
  // -- `cairn check` runs per-root, so a cross-root ref could never be
  // validated), so `issue`'s own repo is the correct scope for every ref
  // in its list -- never a bare-id lookup across the aggregated multi-root
  // payload. `wanted` uses Object.create(null), same reasoning as
  // uniqueSorted/dedupeMajorIds/groupByMilestone: a blocked_by ref shaped
  // like "constructor" must not silently match or miss via an inherited
  // Object.prototype member.
  function blockersOf(issues, issue) {
    var repo = issue.repo || "";
    var key = issueKeyOf(issue);
    // Resolve `issue`'s OWN record from `issues` rather than trusting a
    // `blocked_by` field on the passed-in `issue` object -- callers may
    // pass a minimal {id, repo} stub (e.g. a stale card re-render before
    // the next /api/board poll lands the full record); the full board
    // payload in `issues` is the source of truth for what blocks it.
    var self_ = (issues || []).filter(function (i) { return issueKeyOf(i) === key; })[0];
    var refs = (self_ && self_.blocked_by) || issue.blocked_by || [];
    var wanted = Object.create(null);
    refs.forEach(function (ref) { wanted[repo + "::" + ref] = true; });
    return (issues || [])
      .filter(function (i) { return wanted[issueKeyOf(i)]; })
      .sort(compareByIdSortKey);
  }

  // The reverse lookup -- every issue that names `issue`'s id in ITS OWN
  // blocked_by, sorted numerically by id. Repo-scoped the same way
  // blockersOf is: a candidate blocker's blocked_by ref only ever
  // resolves within ITS OWN repo, so the candidate must share `issue`'s
  // repo to be considered at all -- same-repo comparison, not a bare-id
  // match across roots.
  function blocksOf(issues, issue) {
    var key = issueKeyOf(issue);
    return (issues || [])
      .filter(function (i) {
        var repo = i.repo || "";
        var refs = i.blocked_by || [];
        for (var j = 0; j < refs.length; j++) {
          if (repo + "::" + refs[j] === key) return true;
        }
        return false;
      })
      .sort(compareByIdSortKey);
  }

  // The OPEN subset of blockersOf's list -- not done, not cancelled. The
  // board's card chip and its count derive from THIS list, never a
  // parallel filter (the F1 correction from PT-25's review, applied
  // before the fact rather than after) -- so the chip can never disagree
  // with what the drawer's own "Blocked by" section marks as open.
  function openBlockers(issues, issue) {
    return blockersOf(issues, issue).filter(function (i) {
      return i.status !== "done" && i.status !== "cancelled";
    });
  }

  // PT-29: the board-column order laneSummary iterates, and (unchanged)
  // makeColumn's own column set -- relocated from board.js verbatim as
  // the single canonical copy (architect's ruling § 4): a second,
  // board.js-local copy of this exact list would be the drift class
  // PT-22's extraction pass exists to close.
  var BOARD_COLUMNS = ["backlog", "todo", "in-progress", "in-review", "done"];

  // PT-37: relocated from board.js verbatim -- same move PT-29 made for
  // BOARD_COLUMNS above, and for the same reason: a second, board.js-local
  // copy of this exact map is the drift class PT-22's extraction pass
  // exists to close. Single source of truth for every status->label
  // lookup (column header, collapsed-lane chip, drawer status dropdown).
  var STATUS_LABELS = {
    "backlog": "Backlog",
    "todo": "Todo",
    "in-progress": "In Progress",
    "in-review": "In Review",
    "done": "Done",
    "cancelled": "Cancelled",
  };

  // PT-37 (architect's ruling on PT-36's review § "board.js:622
  // asymmetry"): the SINGLE fallback-safe status->label lookup. board.js's
  // column-header render (STATUS_LABELS[status], no fallback) and the
  // collapsed-lane chip (STATUS_LABELS[entry.status] || entry.status) were
  // the same lookup duplicated with different fallback behaviour -- a
  // status absent from STATUS_LABELS rendered literally "undefined" as a
  // column header. Both call sites now route through this function so a
  // future/unknown status falls back to the raw status string everywhere,
  // not just at the one call site someone remembered to guard.
  //
  // Own-property guard (architect's PT-37 review finding, F1), not a bare
  // `STATUS_LABELS[status] || status`: the naive form reads through the
  // prototype chain for an inherited member -- statusLabel("constructor")
  // would return the Object function itself, and statusLabel("__proto__")
  // returns an object that throws TypeError on string coercion at the
  // header's "<span>" + statusLabel(status) call site, killing the whole
  // render, not just that header. Same hazard class this file already
  // guards elsewhere (laneExpanded's own-property check, dedupeMajorIds's
  // Object.create(null)) -- deliberately NOT fixed by making STATUS_LABELS
  // itself Object.create(null): this map is asserted with
  // assert.deepEqual under node:assert/strict, which compares prototypes,
  // so a null-proto map would fail that assertion for no safety gain (a
  // plain {} literal never has an OWN property named "constructor" or
  // "__proto__" to begin with -- hasOwnProperty is the correct guard for
  // an ordinary object, unlike the Object.create(null)-keyed maps
  // elsewhere in this file that are built incrementally from caller-
  // supplied keys).
  function statusLabel(status) {
    return Object.prototype.hasOwnProperty.call(STATUS_LABELS, status) ? STATUS_LABELS[status] : status;
  }

  // PT-40 (joint PT-40/43/44 ruling § 2): a SEPARATE map from
  // STATUS_LABELS, deliberately not folded in -- Object.keys(STATUS_LABELS)
  // is the issue drawer's status <select> option list (board.js), so
  // adding record-only statuses (planned/paused) there would offer
  // invalid issue statuses. Covers RECORD_STATUSES (milestone/major
  // lifecycle), not STATUSES (issue lifecycle) -- two vocabularies, two
  // maps, never one aliased under two names.
  var RECORD_STATUS_LABELS = {
    "planned": "Planned",
    "in-progress": "In Progress",
    "paused": "Paused",
    "done": "Done",
    "cancelled": "Cancelled",
  };

  // PT-40: mirrors statusLabel's own-property guard exactly (PT-37 F1) --
  // same prototype-pollution hazard, same fix, one vocabulary over.
  function recordStatusLabel(status) {
    return Object.prototype.hasOwnProperty.call(RECORD_STATUS_LABELS, status) ? RECORD_STATUS_LABELS[status] : status;
  }

  // PT-44 (joint PT-40/43/44 ruling § 4): the release chip's TEXT -- a
  // named function, not two inlined ternaries, since BOTH the lane
  // header and the card need the identical string. `released` is the
  // server's boolean predicate (or null); this function only formats it,
  // never re-derives it from a tag list (the ruling's "one producer"
  // rule -- the server ships the predicate, not the raw tags).
  function releaseChipLabel(released, targetTag) {
    // F1 (architect's PT-44 review rejection): `== null` (loose,
    // deliberately) -- a MAJOR record carries no `released` key at all
    // (majors have no target_tag, ruling § 4), so `record.released` reads
    // `undefined`, not `null`, when passed straight through. A strict
    // `=== null` check let `undefined` fall through to the false/true
    // branches below and render "undefined released" in production. An
    // older server's payload (pre-PT-44, key absent everywhere) hits the
    // same `undefined` case and must render no chip too.
    if (released == null) return null; // caller renders no chip at all
    // F2 (architect's PT-44 review rejection, correcting the ruling's own
    // wording): the chip must carry `targetTag` in BOTH states -- a bare
    // "unreleased" dropped the tag from every not-yet-shipped milestone,
    // making them all read identically and violating zero-information-
    // loss (the SAME defect class the strip retirement exists to close).
    if (released === false) return targetTag + " · unreleased";
    return targetTag + " released";
  }

  // PT-29 (architect's ruling § 2): the SINGLE read path for
  // state.expandedLanes. Absence of `stateKey` in `expandedMap` means
  // collapsed -- there is no second encoding of "closed" (see
  // nextExpandedLanes below) -- so this is a plain presence-and-truthy
  // check, never `expandedMap[stateKey] !== false` or similar.
  function laneExpanded(expandedMap, stateKey) {
    // Object.prototype.hasOwnProperty.call, not a bare truthy read of
    // expandedMap[stateKey] -- a stateKey shaped like "constructor" reads
    // as already-truthy on a bare `{}` via the inherited
    // Object.prototype.constructor function, before any key was ever
    // inserted. Own-property guard makes this safe on Object.create(null)
    // maps (the normal case) AND on a bare `{}` a caller might still pass.
    return !!(expandedMap && Object.prototype.hasOwnProperty.call(expandedMap, stateKey) && expandedMap[stateKey]);
  }

  // PT-29 (architect's ruling § 2): the SINGLE write path for
  // state.expandedLanes -- board.js does
  // `state.expandedLanes = nextExpandedLanes(state.expandedLanes, key)`
  // and never assigns into the map by hand. Returns a FRESH
  // `Object.create(null)` map (non-mutating: the "never store `false`"
  // invariant is only assertable from outside if a caller can compare the
  // input against the output). Toggling an absent key ADDS it; toggling a
  // present key DELETES it -- two encodings of "closed" (present-false vs
  // absent) is how the next reader gets it wrong, per the ruling.
  //
  // Object.create(null) here is insurance, not a live fix (architect's
  // ruling): every real caller builds `stateKey` via laneStateKey, whose
  // "<repo>::<milestone>" composite never collides with an
  // Object.prototype member name. Tested anyway (prototype-collision.test.js)
  // against a bare prototype-shaped key, because that's a property of
  // THIS function's own implementation, not of board.js's call sites.
  function nextExpandedLanes(expandedMap, stateKey) {
    var next = Object.create(null);
    for (var key in expandedMap) {
      if (Object.prototype.hasOwnProperty.call(expandedMap, key)) next[key] = expandedMap[key];
    }
    if (laneExpanded(expandedMap, stateKey)) {
      delete next[stateKey];
    } else {
      next[stateKey] = true;
    }
    return next;
  }

  // PT-29 (architect's ruling § 3): the exact filled-triangle codepoints
  // -- `▼` U+25BC (expanded) / `▶` U+25B6 (collapsed) -- NOT the thin
  // `▾`/`▸` (U+25BE/U+25B8) PT-16 originally shipped. The token reports
  // *state*, not the action; callers still write their own
  // "Expand "/"Collapse " aria-label text.
  function disclosureToken(expanded) {
    return expanded ? "▼" : "▶";
  }

  // PT-38 (architect's ruling § 4): payload `columns` -> the active BASE
  // list (before the Show-cancelled append boardColumns handles below).
  // REFERENCE IDENTITY carries the byte-identical guarantee, same PT-35
  // precedent boardColumns itself already relies on (AC3): returns
  // BOARD_COLUMNS ITSELF when `configured` is absent/null OR element-wise
  // equal to it -- an older server's payload (no `columns` key at all,
  // forward/backward compat) and a payload that carries the default
  // explicitly must BOTH hit the identity path, not just the absent-key
  // case. Only a genuinely different configured list gets a fresh array.
  // Does NOT re-validate `configured` -- the server is the one validator
  // (ruling § 4: "one validator, not two that must agree"); this function
  // renders whatever it's given, with statusLabel's fallback (PT-37)
  // covering an unlabeled slug at render time.
  function resolveColumns(configured) {
    if (configured == null) return BOARD_COLUMNS;
    if (configured.length === BOARD_COLUMNS.length && configured.every(function (v, i) { return v === BOARD_COLUMNS[i]; })) {
      return BOARD_COLUMNS;
    }
    return configured;
  }

  // PT-35 (architect's ruling § 1): the pure derivation of the ACTIVE
  // column set from the Show-cancelled checkbox. BOARD_COLUMNS itself stays
  // exactly as it is -- never mutated, never a second exported constant
  // (BOARD_COLUMNS_WITH_CANCELLED was considered and rejected: two exported
  // lists is the drift class PT-22/PT-29 exist to close).
  //
  // showCancelled:false returns `columns` ITSELF -- the SAME array
  // object, not a copy (§ 3's structural enforcement of AC3 "Show-cancelled
  // off = zero behavioral or DOM change": the off path threads the
  // identical array through the identical loops the pre-PT-35 code did,
  // there is no code path in which "off" and "before this change" CAN
  // differ). Pinned by board-columns.test.js item 1 with a raw-realm
  // strictEqual, not deepEqual -- a deepEqual would pass for a
  // well-meaning `.slice()` copy, silently degrading the guarantee from
  // "identical" to "equal today".
  //
  // showCancelled:true returns a FRESH array each call (item 4) -- do not
  // memoize/cache the true branch; the cost is one six-element allocation
  // per call, paid only when the flag is on (JC4). Cancelled is appended
  // LAST, mirroring cairn.py:1277's `list(DEFAULT_COLUMNS) + ["cancelled"]`
  // rather than inventing a second ordering convention in this language.
  //
  // PT-38 (architect's ruling § 4): `columns` is now a REQUIRED first
  // argument, no default -- was `boardColumns(showCancelled)`, reading the
  // module-level BOARD_COLUMNS directly; now `boardColumns(columns,
  // showCancelled)`. A missing/non-array argument THROWS a TypeError
  // (JC1, same "loud-and-total over quiet-and-wrong" posture PT-35
  // established for laneSummary's own `columns` argument -- an undercount
  // is exactly the defect PT-31 shipped a fix for). Callers pass
  // `resolveColumns(...)` above, never a bare `state.board.columns`.
  function boardColumns(columns, showCancelled) {
    if (!Array.isArray(columns)) {
      throw new TypeError("boardColumns: `columns` is required — pass resolveColumns(...)");
    }
    return showCancelled ? columns.concat(["cancelled"]) : columns;
  }

  // PT-29 (architect's ruling § 1/4), signature changed by PT-35 (ruling
  // § 2): the collapsed-card status-breakdown -- `{ total, byStatus:
  // [{status, count}] }`. `columns` is now an EXPLICIT, REQUIRED second
  // argument -- board.js's activeColumns() -- rather than always reading
  // module-level BOARD_COLUMNS, so a lane's count can include the
  // conditional "cancelled" column when Show-cancelled is on. `byStatus`
  // iterates `columns` in order and OMITS a zero-count status entirely
  // (never a `{status, count: 0}` entry) -- a status not present in
  // `columns` still isn't counted toward `total` (see PT-31 below); the
  // rule is "column-backed", not "not-cancelled".
  //
  // PT-35 (ruling § 2, JC1): `columns` has NO DEFAULT. A call site that
  // forgets the argument THROWS a TypeError rather than silently counting
  // five columns while the board renders six -- an undercount is exactly
  // the defect PT-31 shipped a fix for and exactly what AC2 forbids, and a
  // default would make it invisible until someone counted cards by hand.
  // Loud-and-total over quiet-and-wrong: every call site is in this repo,
  // the failure is a programmer error reachable only at development time,
  // and the node suite catches a missing argument on the first run.
  function laneSummary(issues, columns) {
    if (!Array.isArray(columns)) {
      throw new TypeError("laneSummary: `columns` is required — pass activeColumns()");
    }
    var list = issues || [];
    var counts = Object.create(null);
    list.forEach(function (issue) {
      var status = issue.status;
      if (counts[status] === undefined) counts[status] = 0;
      counts[status] += 1;
    });
    var byStatus = [];
    var total = 0;
    columns.forEach(function (status) {
      var count = counts[status] || 0;
      if (count > 0) {
        byStatus.push({ status: status, count: count });
        total += count;
      }
    });
    // PT-31 (architect's triage ruling, item 1 -- supersedes PT-29's
    // `total: list.length`): total is the SUM of byStatus, i.e. only
    // column-backed statuses count. Measured, not assumed: columnsFor
    // builds columns for the passed `columns` set only, so an issue whose
    // status (e.g. "cancelled", when the flag is off) has no column
    // renders in NO column, expanded or collapsed -- issues.length let an
    // expanded lane's header read "5" over four visible cards with
    // Show-cancelled on. One source (byStatus) now backs both the header
    // count and the collapsed-lane chips, so "chips sum to total" holds by
    // construction, not as a second invariant someone has to keep in sync.
    // PT-35 preserves this rule rather than reverting it: cancelled is now
    // column-backed when `columns` includes it, so the same rule yields a
    // different, still-correct answer.
    return { total: total, byStatus: byStatus };
  }

  // PT-30 (architect's ruling § 5): schema constants, exported so tests
  // assert the exact values the code uses rather than a copy of them.
  var VIEW_STATE_VERSION = 1;
  var VIEW_STATE_MAX_LANES = 500;

  // PT-30 (architect's ruling § 1/5): the localStorage key, namespaced by
  // the primary root id (§0's ruling: localStorage is scoped to ORIGIN,
  // not to project -- every board on the same port shares one bucket
  // without this). Deliberately does NOT guard a null primaryId -- yields
  // "cairn.board.expandedLanes.null", matching laneStateKey's documented
  // non-guarding convention rather than inventing a third one for absent
  // repo ids (ruling's noted tension: unlike laneStateKey's key, this
  // string IS user-visible in devtools -- consistency with the
  // neighbouring key builder wins anyway; revisit both together if ever
  // revisited).
  function viewStateKey(primaryId) {
    return "cairn.board.expandedLanes." + primaryId;
  }

  // PT-30 (architect's ruling § 1): serialize state.expandedLanes to the
  // v1 JSON shape -- an ARRAY of expanded keys, not the map. The map's
  // values are always `true` (PT-29's invariant: absence is the only
  // encoding of "closed"); serializing the map as an object would persist
  // a redundant value and reopen the door to a stored `false` coming back
  // from disk on the next load -- the exact second-encoding hazard PT-29
  // closed structurally. Own+truthy keys only -- the last line of defense
  // against ever writing that second encoding, not a blind trust of the
  // in-memory invariant. Sorted ascending so two sessions holding the same
  // set produce a byte-identical blob regardless of click order.
  function serializeExpandedLanes(map) {
    var lanes = [];
    for (var key in map) {
      if (Object.prototype.hasOwnProperty.call(map, key) && map[key]) lanes.push(key);
    }
    lanes.sort();
    return JSON.stringify({ v: VIEW_STATE_VERSION, lanes: lanes });
  }

  // PT-30 (architect's ruling § 1/2/5): parse a persisted blob back into an
  // expandedLanes-shaped map. THE highest-value function in this feature
  // (ruling's own words) -- it parses untrusted input that survives across
  // versions and is the one function a hostile or merely stale blob
  // reaches first. Its ONE contract: NEVER THROW, always return a usable
  // (possibly empty) Object.create(null) map -- a corrupt, foreign,
  // future/past-versioned, or oversized blob degrades to "nothing was ever
  // expanded", never a crash.
  //
  // No pruning against "live" lanes (ruling § 2) -- this function has no
  // notion of which lanes currently render; a key with no corresponding
  // lane is carried through inert (only ever read by laneExpanded for a
  // lane actually being rendered). Unknown `v` returns the empty map
  // (ruling: no forward-migration attempt) -- the caller is expected to
  // removeItem the stale-shaped key on next write. An oversized `lanes`
  // array (over VIEW_STATE_MAX_LANES) discards the WHOLE blob as corrupt
  // rather than truncating -- one comparison, no ordering metadata needed.
  function parseExpandedLanes(raw) {
    var out = Object.create(null);
    if (typeof raw !== "string" || raw === "") return out;
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return out;
    }
    if (!parsed || typeof parsed !== "object") return out;
    if (parsed.v !== VIEW_STATE_VERSION) return out;
    var lanes = parsed.lanes;
    if (!Array.isArray(lanes)) return out;
    if (lanes.length > VIEW_STATE_MAX_LANES) return out;
    lanes.forEach(function (key) {
      if (typeof key === "string") out[key] = true;
    });
    return out;
  }

  // PT-30 (architect's ruling § 4/5): the pure half of "Expand all" --
  // unions `laneKeys` (the currently-RENDERED lane keys, per the ruling;
  // filter-hidden lanes are simply not in this list) into `map`. Additive
  // only: never removes a key, so a lane that's expanded but hidden by an
  // active filter keeps its state. Same non-mutating "fresh
  // Object.create(null) map" contract shape as nextExpandedLanes -- board.js
  // does `state.expandedLanes = expandAllLanes(state.expandedLanes, keys)`.
  function expandAllLanes(map, laneKeys) {
    var next = Object.create(null);
    for (var key in map) {
      if (Object.prototype.hasOwnProperty.call(map, key)) next[key] = map[key];
    }
    (laneKeys || []).forEach(function (key) { next[key] = true; });
    return next;
  }

  // ------------------------------------------------------------------
  // PT-69 (architect's theme-variant ruling § 3): the theme/color settings
  // dropdown's persisted-preference schema. Deliberately origin-global, NOT
  // repo-scoped like viewStateKey above -- a theme is a fact about the
  // person looking, not the project being viewed (the ruling's own
  // departure note from PT-30's precedent). One key, shared verbatim by
  // the board and the dashboard (same origin, one Python process serves
  // both).
  // ------------------------------------------------------------------
  var THEME_STORAGE_KEY = "cairn.theme";
  var THEME_STORAGE_VERSION = 1;
  var THEME_DEFAULTS = { mode: "system", base: "stone", theme: "sky", chart: "yellow" };
  var THEME_MODE_IDS = ["system", "light", "dark"];

  // PT-69 (architect's ruling § 3): per-DIMENSION fallback, not whole-blob
  // rejection -- an unrecognized or absent `base` falls back to the
  // default base while leaving a valid `chart` choice intact. `validIds`
  // is `{base: [...], theme: [...], chart: [...]}`, the vendored option
  // sets from variants.json (always includes each dimension's own
  // default, since the default is never dropped). A `v` this function
  // doesn't recognize is treated as absent -- ignore the blob entirely,
  // same discipline as parseExpandedLanes above (never throw, always
  // return a usable value).
  function parseThemePrefs(raw, validIds) {
    var parsed = null;
    if (typeof raw === "string" && raw !== "") {
      try {
        parsed = JSON.parse(raw);
      } catch (e) {
        parsed = null;
      }
    }
    if (!parsed || typeof parsed !== "object" || parsed.v !== THEME_STORAGE_VERSION) parsed = {};
    function pick(value, validList, fallback) {
      return typeof value === "string" && validList.indexOf(value) !== -1 ? value : fallback;
    }
    return {
      mode: pick(parsed.mode, THEME_MODE_IDS, THEME_DEFAULTS.mode),
      base: pick(parsed.base, (validIds && validIds.base) || [THEME_DEFAULTS.base], THEME_DEFAULTS.base),
      theme: pick(parsed.theme, (validIds && validIds.theme) || [THEME_DEFAULTS.theme], THEME_DEFAULTS.theme),
      chart: pick(parsed.chart, (validIds && validIds.chart) || [THEME_DEFAULTS.chart], THEME_DEFAULTS.chart),
    };
  }

  // PT-69 (architect's ruling § 3 + ux-designer's Mode addendum): the
  // effective light/dark resolution -- `mode: "dark"` is always dark;
  // `mode: "system"` (the default, and the only state a stored/absent
  // value that ISN'T "light"/"dark" ever resolves to, per parseThemePrefs
  // above) follows `systemPrefersDark`, re-evaluated live by the caller on
  // every `prefers-color-scheme` `change` event, not just once at load.
  function resolveDarkMode(mode, systemPrefersDark) {
    return mode === "dark" || (mode === "system" && !!systemPrefersDark);
  }

  // PT-32 (architect's ruling § 5): the pull-down-to-refresh gesture's
  // constants, exported so tests assert the exact values the code uses.
  var PULL_THRESHOLD = 64;
  var PULL_MAX_OFFSET = 96;
  var PULL_RESISTANCE = 0.5;
  var PULL_MIN_SPINNER_MS = 400;

  // PT-32 (architect's ruling § 2/5): the arming state machine's phase
  // decision. DELIBERATELY input-agnostic -- consumes a pull DISTANCE, not
  // a touch event, so a trackpad `wheel` adapter (PT-33, deferred) can feed
  // this same function a synthesized deltaY later without a redesign
  // (touch-only scope, Mosko's ruling § 1). DELIBERATELY memoryless -- a
  // pure function of its CURRENT inputs only, no "was this armed a moment
  // ago" argument, which is what makes the no-latch rule (armed falling
  // back to pulling on retreat) a property of calling this twice with a
  // shrinking deltaY rather than something an internal flag could get
  // wrong. DELIBERATELY PARTIAL -- never returns "refreshing": that phase
  // is entered and left by promise resolution, the async caller's
  // business, not a synchronous decision. Do not "complete" the machine by
  // threading async state through this function.
  function pullPhase(input) {
    if (input.cancelled) return "idle";
    if (!input.atScrollTop) return "idle";
    if (input.deltaY <= 0) return "idle";
    if (input.deltaY < PULL_THRESHOLD) return "pulling";
    return "armed";
  }

  // PT-32 (architect's ruling § 2/5): the presentational pull-indicator
  // offset -- half finger speed (the rubber-band resistance feel), capped
  // at PULL_MAX_OFFSET, floored at 0 for an upward/zero deltaY. Purely
  // cosmetic -- does not feed back into pullPhase's decision -- but
  // computed by a pure function so the resistance/cap math is testable
  // without a DOM.
  function pullIndicatorOffset(deltaY) {
    return Math.min(Math.max(deltaY, 0) * PULL_RESISTANCE, PULL_MAX_OFFSET);
  }

  // PT-32 (architect's ruling § 4/5): the single home for the indicator's
  // three phase-copy strings, so board.js never hand-writes them at a
  // second call site. An unrecognized/idle phase (the indicator is hidden
  // entirely in "idle" -- board.js's own concern, not this function's)
  // returns an empty string rather than throwing.
  function pullIndicatorLabel(phase) {
    if (phase === "pulling") return "↓ Pull to refresh";
    if (phase === "armed") return "↑ Release to refresh";
    if (phase === "refreshing") return "↻ Refreshing…";
    return "";
  }

  // PT-32 (architect's ruling § 2/5): true when ANY cancel condition holds
  // -- each flag is independent, board.js is responsible for computing
  // every one of them (active card drag, the fixed-position-drawer trap,
  // multi-touch/pinch, a lane's horizontal swipe, an already-in-flight
  // refresh) and passing the union in as booleans, never re-deriving a
  // subset of them here.
  function shouldCancelPull(flags) {
    return !!(
      flags.cardDragActive ||
      flags.drawerOpen ||
      flags.multiTouch ||
      flags.horizontalDominant ||
      flags.refreshing
    );
  }

  // PT-32 (architect's micro-ruling, 2026-08-22 -- the § 4 boolean this
  // supersedes collapsed "confirmed unchanged" and "the request failed"
  // onto the same branch, so a real 503 toasted the most reassuring
  // message the board can show). refreshBoardSilently (board.js) resolves
  // to exactly one of these three strings and STILL NEVER REJECTS -- six
  // existing bare-statement call sites (setInterval, a focus listener,
  // etc.) discard the returned promise structurally, with nowhere to
  // attach a `.catch`; a rejection is the one thing they cannot ignore.
  // Exported as constants, not left as string literals independently
  // typed in board.js (the producer) and here (the consumer), because
  // refreshBoardSilently itself isn't reachable from node:test -- nothing
  // could otherwise catch the two copies drifting apart.
  var REFRESH_UPDATED = "updated";
  var REFRESH_UNCHANGED = "unchanged";
  var REFRESH_FAILED = "failed";

  // PT-32 (architect's micro-ruling § 3): the single home for the pull
  // gesture's post-refresh toast copy -- {message, isError}. The failure
  // copy has TWO clauses deliberately: "Refresh failed" alone answers the
  // wrong question (the user's real question is "is what I'm looking at
  // current?"), so it also states that the board is showing last-known
  // data, not something empty/partial/half-applied. An outcome that isn't
  // one of the three known constants maps to the SAME failed shape --
  // the opposite default from pullIndicatorLabel's "" for an unknown
  // phase, and deliberately so: an unknown phase means "show nothing", an
  // unknown outcome means "something went wrong and I can't characterise
  // it" -- defaulting an unrecognized state to a reassuring message is
  // exactly the defect this function exists to close, one level up.
  function pullRefreshToast(outcome) {
    if (outcome === REFRESH_UPDATED) return { message: "Board updated", isError: false };
    if (outcome === REFRESH_UNCHANGED) return { message: "Already up to date", isError: false };
    return { message: "Couldn't refresh — showing last known data", isError: true };
  }

  // PT-33 (architect's ruling @ e319208): the trackpad-overscroll wheel
  // adapter feeding PT-32's pullPhase machine a synthesized deltaY. `wheel`
  // has no start/end marker the way touch does -- the ruling's central rule
  // is a TIME GATE, not a velocity/decay model: a gesture opens only on an
  // event preceded by >= WHEEL_PULL_IDLE_MS of wheel silence, because
  // momentum is never preceded by stillness but a deliberate pull is. None
  // of pullPhase/pullIndicatorOffset/pullIndicatorLabel/shouldCancelPull/
  // pullRefreshToast above are touched by this section -- this is a new
  // adapter, not a state-machine redesign (ruling's ground truth, ¶1).
  var WHEEL_PULL_IDLE_MS = 120;
  var WHEEL_PULL_BURST_MAX = 40;
  var WHEEL_LINE_HEIGHT = 16;

  // A fresh {status:"idle", distance:0, lastTs:-Infinity} -- a FUNCTION, not
  // a shared frozen object (ruling § 4), so no caller can accidentally
  // mutate a module-level singleton across gestures. lastTs:-Infinity means
  // the very first wheel event ever seen is always preceded by "silence".
  function wheelPullInitialState() {
    return { status: "idle", distance: 0, lastTs: -Infinity };
  }

  // Pull-down pixels for one wheel event -- ruling § 2.2. deltaMode 0
  // (pixels): -deltaY. deltaMode 1 (lines): -deltaY * WHEEL_LINE_HEIGHT.
  // Anything else (deltaMode 2/"pages", or an unrecognized mode) -> 0 --
  // deliberately NOT a fabricated pixel constant; a page-granularity wheel
  // is blocked through the ordinary "distance <= 0" gate rather than a
  // branch of its own.
  function wheelPullDistance(ev) {
    if (ev.deltaMode === 0) return -ev.deltaY;
    if (ev.deltaMode === 1) return -ev.deltaY * WHEEL_LINE_HEIGHT;
    return 0;
  }

  // Internal: the shared "refuse this opening event" result -- ruling § 4's
  // pseudocode "blocked(ev.timeStamp)". distance always resets to 0; lastTs
  // is still the REJECTED event's own timestamp (the load-bearing line, § 4
  // property 1 / QA red C14) so a momentum tail's later at-top event is
  // correctly judged against a non-stale gap.
  function wheelBlocked(ts) {
    return { status: "blocked", distance: 0, lastTs: ts };
  }

  // The wheel-adapter reducer -- ruling § 4. `ev` = {deltaY, deltaX,
  // deltaMode, timeStamp, atScrollTop, horizontalDominant}. Never mutates
  // `prev` (QA red D22); always returns a fresh object.
  //
  // An "opening" evaluation (gap since prev.lastTs >= WHEEL_PULL_IDLE_MS)
  // re-checks four gates -- atScrollTop, distance > 0, distance <=
  // WHEEL_PULL_BURST_MAX (inclusive), !horizontalDominant -- and ONLY on
  // open; a later in-gesture event never re-applies the burst gate (a fast
  // finish is legal, QA red C12) or the axis gate (the reducer is the only
  // place that knows where a wheel gesture begins; board.js has no
  // touchstart to latch the axis decision at, ruling § 5).
  //
  // A non-opening event while not already "pulling" is refused the same way
  // (wheelBlocked) WITHOUT re-running the opening gates -- QA red C10: a
  // small gap must not re-evaluate them even with otherwise-valid params.
  //
  // While pulling, a later event's distance ACCUMULATES (may be negative --
  // retreat). Crossing to <= 0 ends the gesture back to "idle" (the wheel's
  // version of PT-32's no-latch rule, ruling § 4 property 3) rather than
  // staying "blocked" -- blocked and idle are behaviourally identical to
  // callers (property 4) but distinct so tests/logs can tell why a stream
  // was refused.
  function wheelPullReduce(prev, ev) {
    var dist = wheelPullDistance(ev);
    var opening = ev.timeStamp - prev.lastTs >= WHEEL_PULL_IDLE_MS;

    if (opening) {
      if (!ev.atScrollTop) return wheelBlocked(ev.timeStamp);
      if (dist <= 0) return wheelBlocked(ev.timeStamp);
      if (dist > WHEEL_PULL_BURST_MAX) return wheelBlocked(ev.timeStamp);
      if (ev.horizontalDominant) return wheelBlocked(ev.timeStamp);
      return { status: "pulling", distance: dist, lastTs: ev.timeStamp };
    }

    if (prev.status !== "pulling") return wheelBlocked(ev.timeStamp);

    var next = prev.distance + dist;
    if (next <= 0) return { status: "idle", distance: 0, lastTs: ev.timeStamp };
    return { status: "pulling", distance: next, lastTs: ev.timeStamp };
  }

  // Whether the wheel adapter's current state should fire a refresh --
  // ruling § 4. Delegates to the EXISTING pullPhase (never re-derives the
  // arm threshold): "pulling" maps onto pullPhase's atScrollTop parameter,
  // sound because the reducer above refuses to ever open off scroll-top --
  // "pulling" *is* the wheel path's at-scroll-top predicate. "blocked"/
  // "idle" both map to atScrollTop:false, so pullPhase can never return
  // anything but "idle" for them regardless of distance (QA red D20).
  function wheelPullShouldFire(state, cancelled) {
    return (
      pullPhase({
        atScrollTop: state.status === "pulling",
        deltaY: state.distance,
        cancelled: cancelled,
      }) === "armed"
    );
  }

  // PT-79 delta (team-lead's Chrome re-check on b934262): pure parse step
  // extracted out of board.js's init(), which previously inlined `new
  // URLSearchParams(window.location.search).get("open")` directly --
  // same logic, just testable without a real browser/DOM (PT-72's
  // "/?embed=1&open=PT-42" contract, ruling §4). `URLSearchParams` itself
  // isn't a safe dependency here -- it's absent from this file's
  // vm-sandboxed test realm (see helpers.js's "Loading contract" --
  // board-logic.js runs with no browser/Node globals) -- so this follows
  // isEmbedMode's own established manual-parse idiom just above rather
  // than introducing a new global dependency. Deliberately does NOT
  // resolve live-vs-archived (that's server-side, via GET /api/issue/<id>
  // -- INTERFACE.md's find_issue_path contract) or validate the id shape
  // -- this only answers "what string, if any, follows ?open= in this
  // search string", exactly what URLSearchParams itself would return.
  function parseOpenIssueId(search) {
    var qs = search || "";
    if (qs.charAt(0) === "?") qs = qs.slice(1);
    if (qs === "") return null;
    var pairs = qs.split("&");
    for (var i = 0; i < pairs.length; i++) {
      var eq = pairs[i].indexOf("=");
      var key = eq === -1 ? pairs[i] : pairs[i].slice(0, eq);
      if (key !== "open") continue;
      var value = eq === -1 ? "" : pairs[i].slice(eq + 1);
      return decodeURIComponent(value.replace(/\+/g, " "));
    }
    return null;
  }

  // PT-79 AC4: the issue drawer's token-usage section is a pure LOOKUP
  // against the already-fetched GET /api/tokens payload, filtered
  // client-side by issue id -- no second endpoint (PT-51's "no GET
  // /api/milestone/<id>" precedent, extended here). Returns
  // {input, cache_write, cache_read, output, cost_usd, roles: [...]} --
  // the matching entry's `total` object FLATTENED to the top level, its
  // `roles` array carried through unchanged -- or `null` when the
  // payload is missing/malformed, carries no entry for this issue (a
  // fresh repo with no metrics file yet, or an issue with no recorded
  // usage), or the id is `main` (not a real issue -- excluded here too
  // as defense in depth alongside the chart's own no-drawer-link guard,
  // ruling §4). `null` never a fabricated all-zero row: a drawer showing
  // "0 tokens" for an issue with no data at all would be indistinguishable
  // from an issue that genuinely used zero. Never mutates `tokensPayload`.
  function tokenTotalsForIssue(tokensPayload, issueId) {
    if (issueId === "main") return null;
    if (!tokensPayload || !Array.isArray(tokensPayload.issues)) return null;
    var match = tokensPayload.issues.filter(function (entry) {
      return entry && entry.issue === issueId;
    })[0];
    if (!match || !match.total) return null;
    return {
      input: match.total.input,
      cache_write: match.total.cache_write,
      cache_read: match.total.cache_read,
      output: match.total.output,
      cost_usd: match.total.cost_usd,
      roles: match.roles || [],
    };
  }

  return {
    primaryRootId: primaryRootId,
    milestoneLabel: milestoneLabel,
    milestoneMajor: milestoneMajor,
    dedupeMajorIds: dedupeMajorIds,
    milestoneProgress: milestoneProgress,
    issueMilestoneKey: issueMilestoneKey,
    uniqueMilestoneKeys: uniqueMilestoneKeys,
    primaryMilestones: primaryMilestones,
    isDraggable: isDraggable,
    orderRoots: orderRoots,
    laneStateKey: laneStateKey,
    uniqueSorted: uniqueSorted,
    groupByMilestone: groupByMilestone,
    appendMilestoneOnlyLanes: appendMilestoneOnlyLanes,
    idSortKey: idSortKey,
    naturalIdCompare: naturalIdCompare,
    milestoneOrder: milestoneOrder,
    compareMilestoneIds: compareMilestoneIds,
    sortListIssues: sortListIssues,
    childProgress: childProgress,
    childrenOf: childrenOf,
    splitAcceptanceCriteria: splitAcceptanceCriteria,
    blockersOf: blockersOf,
    blocksOf: blocksOf,
    openBlockers: openBlockers,
    BOARD_COLUMNS: BOARD_COLUMNS,
    STATUS_LABELS: STATUS_LABELS,
    RECORD_STATUS_LABELS: RECORD_STATUS_LABELS,
    recordStatusLabel: recordStatusLabel,
    releaseChipLabel: releaseChipLabel,
    statusLabel: statusLabel,
    laneExpanded: laneExpanded,
    nextExpandedLanes: nextExpandedLanes,
    disclosureToken: disclosureToken,
    boardColumns: boardColumns,
    resolveColumns: resolveColumns,
    laneSummary: laneSummary,
    VIEW_STATE_VERSION: VIEW_STATE_VERSION,
    VIEW_STATE_MAX_LANES: VIEW_STATE_MAX_LANES,
    viewStateKey: viewStateKey,
    serializeExpandedLanes: serializeExpandedLanes,
    parseExpandedLanes: parseExpandedLanes,
    expandAllLanes: expandAllLanes,
    PULL_THRESHOLD: PULL_THRESHOLD,
    PULL_MAX_OFFSET: PULL_MAX_OFFSET,
    PULL_RESISTANCE: PULL_RESISTANCE,
    PULL_MIN_SPINNER_MS: PULL_MIN_SPINNER_MS,
    pullPhase: pullPhase,
    pullIndicatorOffset: pullIndicatorOffset,
    pullIndicatorLabel: pullIndicatorLabel,
    shouldCancelPull: shouldCancelPull,
    REFRESH_UPDATED: REFRESH_UPDATED,
    REFRESH_UNCHANGED: REFRESH_UNCHANGED,
    REFRESH_FAILED: REFRESH_FAILED,
    pullRefreshToast: pullRefreshToast,
    WHEEL_PULL_IDLE_MS: WHEEL_PULL_IDLE_MS,
    WHEEL_PULL_BURST_MAX: WHEEL_PULL_BURST_MAX,
    WHEEL_LINE_HEIGHT: WHEEL_LINE_HEIGHT,
    wheelPullInitialState: wheelPullInitialState,
    wheelPullDistance: wheelPullDistance,
    wheelPullReduce: wheelPullReduce,
    wheelPullShouldFire: wheelPullShouldFire,
    isEmbedMode: isEmbedMode,
    embedAwareHref: embedAwareHref,
    parseOpenIssueId: parseOpenIssueId,
    THEME_STORAGE_KEY: THEME_STORAGE_KEY,
    THEME_STORAGE_VERSION: THEME_STORAGE_VERSION,
    THEME_DEFAULTS: THEME_DEFAULTS,
    THEME_MODE_IDS: THEME_MODE_IDS,
    parseThemePrefs: parseThemePrefs,
    resolveDarkMode: resolveDarkMode,
    tokenTotalsForIssue: tokenTotalsForIssue,
  };
})();
