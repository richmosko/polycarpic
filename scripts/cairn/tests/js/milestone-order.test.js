"use strict";

// POLY-231: one milestone order everywhere the board lists milestones.
// Three keys (process/cairn/issues/POLY-231.md, the lead's plan):
//   1. state group, top down: in-progress, planned, done, archived;
//   2. inside a group, a milestone comes after every milestone it names in
//      its frontmatter `after:` list;
//   3. ties fall back to a natural order of the id.
// `(none)` stays last. The case list is shared with the Python suite
// (tests/fixtures/milestone_order_cases.json, read by
// tests/test_milestone_order.py), so the two copies cannot drift.
//
// Seam: tests/js/INTERFACE.md § POLY-231. Red on the code before POLY-231b:
// orderMilestones / sortListIssues do not exist, groupByMilestone ends in a
// plain order.sort(), and the new-issue select calls a plain .sort().

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadCairnLogic } = require("./helpers.js");

const CairnLogic = loadCairnLogic();

const BOARD_DIR = path.join(__dirname, "..", "..", "board");
const BOARD_JS = fs.readFileSync(path.join(BOARD_DIR, "board.js"), "utf8");
const BOARD_LOGIC_JS = fs.readFileSync(path.join(BOARD_DIR, "board-logic.js"), "utf8");
const CASES = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "fixtures", "milestone_order_cases.json"), "utf8")
).cases;

function ms(id, status, extra) {
  var rec = { id: id, repo: "POLY", major: "POLY-V1", status: status || "planned", archived: false };
  for (var k in extra || {}) rec[k] = extra[k];
  return rec;
}

function withRepo(records) {
  return records.map(function (m) {
    var rec = { repo: "POLY", major: "POLY-V1" };
    for (var k in m) rec[k] = m[k];
    return rec;
  });
}

function ids(records) {
  return records.map(function (m) { return m.id; });
}

// ---- the order itself, over the shared case list ------------------------

test("orderMilestones is exported", () => {
  assert.equal(typeof CairnLogic.orderMilestones, "function");
});

CASES.forEach(function (c) {
  test("orderMilestones: " + c.name, () => {
    var input = withRepo(c.milestones);
    var before = JSON.stringify(input);
    var out = CairnLogic.orderMilestones(input);
    assert.deepEqual(ids(out), c.expected);
    assert.equal(JSON.stringify(input), before, "orderMilestones must not reorder or touch its input");
  });
});

test("today's plain string sort gets the real ids wrong (regression guard for the bug)", () => {
  var real = CASES.filter(function (c) { return c.name.indexOf("real-repo") === 0; })[0];
  var plain = real.milestones.map(function (m) { return m.id; }).sort();
  assert.notDeepEqual(plain, real.expected);
  assert.ok(plain.indexOf("POLY-M10") < plain.indexOf("POLY-M2"), "lexicographic puts M10 before M2");
});

test("a cycle in after: does not throw and drops no milestone (cairn check is what refuses it)", () => {
  var input = [
    ms("POLY-M3", "planned", { after: ["POLY-M4"] }),
    ms("POLY-M4", "planned", { after: ["POLY-M3"] }),
    ms("POLY-M2", "planned"),
    ms("POLY-M5", "planned", { after: ["POLY-M5"] }),
  ];
  var out = ids(CairnLogic.orderMilestones(input));
  assert.deepEqual(out.slice().sort(), ["POLY-M2", "POLY-M3", "POLY-M4", "POLY-M5"]);
  assert.equal(out[0], "POLY-M2", "the milestone outside the cycle keeps its natural place");
});

test("a missing after: field and an empty list behave the same", () => {
  var a = ids(CairnLogic.orderMilestones([ms("POLY-M3"), ms("POLY-M2", "planned", { after: [] })]));
  assert.deepEqual(a, ["POLY-M2", "POLY-M3"]);
});

// ---- lanes, with and without issues --------------------------------------

function lanes(issues, milestones) {
  var g = CairnLogic.groupByMilestone(issues);
  return CairnLogic.appendMilestoneOnlyLanes(g.order, g.groups, milestones, "POLY").order;
}

var LANE_MILESTONES = [
  ms("POLY-M1", "done"),
  ms("POLY-M10", "planned", { after: ["POLY-M2b"] }),
  ms("POLY-M2b", "planned"),
  ms("POLY-M3", "planned"),
  ms("POLY-D", "in-progress"),
  ms("POLY-A", "done", { archived: true }),
];

test("lanes follow the one order whether or not a lane carries issues; (none) last", () => {
  var issues = [
    { id: "POLY-1", repo: "POLY", milestone: "POLY-M10" },
    { id: "POLY-2", repo: "POLY", milestone: null },
    { id: "POLY-3", repo: "POLY", milestone: "POLY-M2b" },
    { id: "POLY-4", repo: "POLY", milestone: "POLY-M1" },
  ];
  assert.deepEqual(lanes(issues, LANE_MILESTONES), [
    "POLY-D", "POLY-M2b", "POLY-M3", "POLY-M10", "POLY-M1", "POLY-A", "(none)",
  ]);
});

test("lanes: the same order when no lane carries an issue", () => {
  assert.deepEqual(lanes([], LANE_MILESTONES), [
    "POLY-D", "POLY-M2b", "POLY-M3", "POLY-M10", "POLY-M1", "POLY-A",
  ]);
});

test("lanes: the same order when every lane carries an issue", () => {
  var issues = LANE_MILESTONES.map(function (m, i) {
    return { id: "POLY-" + (i + 1), repo: "POLY", milestone: m.id };
  });
  assert.deepEqual(lanes(issues, LANE_MILESTONES), [
    "POLY-D", "POLY-M2b", "POLY-M3", "POLY-M10", "POLY-M1", "POLY-A",
  ]);
});

test("lanes: an issue naming a milestone with no record sits after the known lanes, before (none)", () => {
  var issues = [
    { id: "POLY-1", repo: "POLY", milestone: null },
    { id: "POLY-2", repo: "POLY", milestone: "POLY-M99" },
    { id: "POLY-3", repo: "POLY", milestone: "POLY-M3" },
  ];
  assert.deepEqual(lanes(issues, [ms("POLY-M3"), ms("POLY-D", "in-progress")]), [
    "POLY-D", "POLY-M3", "POLY-M99", "(none)",
  ]);
});

test("lanes: another repo's milestones are still left out", () => {
  var other = ms("OTHER-M1", "in-progress");
  other.repo = "OTHER";
  assert.deepEqual(lanes([], [other, ms("POLY-M3")]), ["POLY-M3"]);
});

// ---- the filter-milestone select -----------------------------------------

test("filter-milestone select (uniqueMilestoneKeys) lists milestones in the one order", () => {
  var issues = [
    { id: "POLY-1", repo: "POLY", milestone: "POLY-M10" },
    { id: "POLY-2", repo: "POLY", milestone: "POLY-M1" },
    { id: "POLY-3", repo: "POLY", milestone: "POLY-D" },
    { id: "POLY-4", repo: "POLY", milestone: "POLY-M2b" },
    { id: "POLY-5", repo: "POLY", milestone: null },
  ];
  var keys = CairnLogic.uniqueMilestoneKeys(issues, LANE_MILESTONES).map(function (p) { return p.milestone; });
  assert.deepEqual(keys, ["POLY-D", "POLY-M2b", "POLY-M10", "POLY-M1"]);
});

// ---- the list view ---------------------------------------------------------

test("sortListIssues is exported", () => {
  assert.equal(typeof CairnLogic.sortListIssues, "function");
});

test("list view sorted by milestone ascending follows the one order; no milestone last", () => {
  var issues = [
    { id: "POLY-1", repo: "POLY", milestone: "POLY-M10" },
    { id: "POLY-2", repo: "POLY", milestone: null },
    { id: "POLY-3", repo: "POLY", milestone: "POLY-M1" },
    { id: "POLY-4", repo: "POLY", milestone: "POLY-D" },
    { id: "POLY-5", repo: "POLY", milestone: "POLY-M2b" },
    { id: "POLY-6", repo: "POLY", milestone: "POLY-M3" },
  ];
  var out = CairnLogic.sortListIssues(issues, "milestone", 1, LANE_MILESTONES);
  assert.deepEqual(out.map(function (i) { return i.milestone; }), [
    "POLY-D", "POLY-M2b", "POLY-M3", "POLY-M10", "POLY-M1", null,
  ]);
  var desc = CairnLogic.sortListIssues(issues, "milestone", -1, LANE_MILESTONES)
    .map(function (i) { return i.milestone; })
    .filter(function (m) { return m; });
  assert.deepEqual(desc, ["POLY-M1", "POLY-M10", "POLY-M3", "POLY-M2b", "POLY-D"]);
});

test("list view: other sort keys keep today's string compare", () => {
  var issues = [
    { id: "POLY-1", title: "b" },
    { id: "POLY-2", title: "a" },
    { id: "POLY-3", title: "c" },
  ];
  var out = CairnLogic.sortListIssues(issues, "title", 1, []);
  assert.deepEqual(out.map(function (i) { return i.id; }), ["POLY-2", "POLY-1", "POLY-3"]);
});

// ---- call sites and no second copy (source-text guards) -------------------

function functionBody(source, name) {
  var m = source.match(new RegExp("function\\s+" + name + "\\s*\\([^)]*\\)\\s*\\{"));
  if (!m) throw new Error("function " + name + " not found -- update this guard, do not silence it");
  var i = m.index + m[0].length;
  var depth = 1;
  var start = i;
  for (; i < source.length && depth > 0; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") depth--;
  }
  return source.slice(start, i - 1);
}

function newIssueSelectCall(source) {
  var at = source.indexOf('"new-issue-milestone",');
  if (at === -1) throw new Error("new-issue-milestone populateSelect call not found");
  var end = source.indexOf(");", at);
  return source.slice(at, end);
}

test("new-issue select takes orderMilestones, no plain .sort()", () => {
  var call = newIssueSelectCall(BOARD_JS);
  assert.ok(call.indexOf("orderMilestones(") !== -1, call);
  assert.ok(!/\.sort\(\s*\)/.test(call), call);
});

test("renderList sorts through sortListIssues, not its own comparator", () => {
  var body = functionBody(BOARD_JS, "renderList");
  assert.ok(body.indexOf("sortListIssues(") !== -1, "renderList must call sortListIssues");
  assert.ok(!/issues\.sort\(/.test(body), "renderList must not keep its own issues.sort comparator");
});

test("no second copy: groupByMilestone and appendMilestoneOnlyLanes keep no sort of their own", () => {
  assert.ok(!/\.sort\(/.test(functionBody(BOARD_LOGIC_JS, "groupByMilestone")));
  var append = functionBody(BOARD_LOGIC_JS, "appendMilestoneOnlyLanes");
  assert.ok(append.indexOf("orderMilestones(") !== -1, "appendMilestoneOnlyLanes must order through orderMilestones");
});

test("no second copy: the state-group order is written once in board-logic.js and never in board.js", () => {
  // The group order names in-progress before planned before done; a second
  // hand-written copy would repeat that sequence of literals.
  var re = /["']in-progress["'][\s\S]{0,80}["']planned["'][\s\S]{0,80}["']done["']/g;
  assert.equal((BOARD_LOGIC_JS.match(re) || []).length, 1, "board-logic.js: exactly one state-group order");
  assert.equal((BOARD_JS.match(re) || []).length, 0, "board.js: no state-group order of its own");
  assert.ok(!/\bfunction\s+orderMilestones\b/.test(BOARD_JS), "board.js must not define its own orderMilestones");
  assert.equal((BOARD_LOGIC_JS.match(/\bfunction\s+orderMilestones\b/g) || []).length, 1);
});

test("no second copy: board.js sorts no milestone list with a plain .sort()", () => {
  var hits = BOARD_JS.split("\n").filter(function (line) {
    return /milestone/i.test(line) && /\.sort\(\s*\)/.test(line);
  });
  assert.deepEqual(hits, []);
});
