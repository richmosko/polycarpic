"""PT-77 failing acceptance tests: the one-time transcript token backfill.

Pinned to the architect's gating ruling, committed at 6eb4782 as a comment on
process/cairn/issues/PT-77.md -- that comment is authoritative for every
constant/shape below; this docstring is just the map from ruling section to
test.

Contract under test (`scripts/cairn/backfill_tokens.py`, run directly, not a
`cairn` subcommand):

- CLI flags: `--transcripts-dir PATH` (override; real default is
  `~/.claude/projects/<slug>`), `--out-file PATH`, `--dry-run`.
- Scans `**/*.jsonl` under the transcript dir recursively (subagent
  transcripts live in `<session>/subagents/agent-*.jsonl`).
- Keeps `type == "assistant"` records carrying `message.usage`; skips
  everything else silently, INCLUDING `message.model == "<synthetic>"`
  records (no real API call behind them).
- Dedupes globally (across every file in the scan, not per file) by
  `requestId`, falling back to `uuid` when `requestId` is absent.
- Buckets by issue -- `^(?:feature|chore)/<prefix>-(\\d+)(?![\\d.])`,
  case-insensitive, anchored, prefix from `process/cairn/config.yml`
  (`PT` in this repo); multi-issue branches attribute wholly to the FIRST
  id; anything else (including a `chore/pt-0.11-*` MILESTONE branch, guarded
  by the `(?![\\d.])` lookahead) -> `main`.
- Buckets by role -- `agentName`, default `team-lead`; normalises a
  trailing `-<digits>` suffix ONLY when the stem is a roster name
  (`.claude/agents/<stem>.md` exists) -- `qa-engineer-76` -> `qa-engineer`,
  but `impl2` (stem `impl`, not a roster file) stays verbatim.
- Fails loudly (non-zero exit, error names the file + line number, writes
  NOTHING) on: absent `gitBranch`, absent `message.model`, or any of the
  four usage counters missing FROM A PRESENT `message.usage` object
  (including a present-but-empty `usage: {}`). The ONE tolerated exception:
  a malformed/truncated FINAL line of a file (warn, skip, continue) -- a
  malformed line anywhere else in the file is a hard fail, same as a
  missing field. **Distinct from the above:** an `assistant` record whose
  `message.usage` KEY IS ABSENT ENTIRELY is not a fail case at all -- the
  architect's addendum (03f758e) step 2 bundles "carrying message.usage"
  into the KEEP filter itself, same tier as filtering out non-`assistant`
  types, so a usage-less assistant record is silently skipped, never
  validated, never reaches the fail-loudly step. Validation only applies
  to records that DID pass the keep filter (i.e. a `usage` key exists, even
  if empty or incomplete).
- Output: JSON Lines at `process/cairn/metrics/token-usage.jsonl` (or
  wherever `--out` points, for tests), one object per (source, issue, role,
  model) bucket-total line: `source`, `generated` (RFC3339 UTC, `Z`
  suffix), `window_start`/`window_end` (`YYYY-MM-DD`, inclusive --
  both DATA-derived: `window_start` is the earliest date, `window_end`
  the LATEST date, among the timestamps that fed THAT RECORD'S OWN
  (issue, role, model) BUCKET -- min/max, never first-seen/last-seen
  (records are not guaranteed chronological across files). PT-103
  (architect's ruling, PT-103.md @ 9f622cf, item (1)) superseded the
  original per-RUN reading (one pair computed once and repeated on
  every line): a record claiming a run-wide span for rows that may
  cover one day is the same class of lie in a smaller font once
  per-issue consumers exist. The run-level span survives only as the
  operator's stdout line (`print(f"window: ...")`) and gains no record
  field -- min/max across every produced line still equals that printed
  span (item (1)'s preserved invariant, `build_tokens_payload` already
  computes it the same way). `window_end` is NOT the date portion of
  `generated` (struck by the architect's amendment, 9e94514, which
  resolved a self-contradiction between the original ruling's own §1
  and §2: "generated already records the scrape moment; the only
  reading under which window_end earns its place in the schema is the
  data-derived one"). The PT-78 non-overlap invariant keys on
  `generated`, not `window_end`, for this exact reason.), `issue`, `role`, `model`,
  `input`, `cache_write`, `cache_read`, `output` (the four AUTHORITATIVE
  counters), optionally `cache_write_5m`/`cache_write_1h`/`records`. No
  other keys -- in particular no `sessionId`/`requestId`/`uuid`/message
  content anywhere in the file. Lines ordered: issue numeric ascending,
  `main` last, then role, then model, then source.
- Merge semantics: totals are a plain sum over every line in the file. A
  regenerating source (backfill re-run) rewrites ONLY its own
  `source == "transcript-backfill"` lines (read all -> drop own-source
  lines -> append fresh ones -> temp + `os.replace`) -- lines from any
  OTHER source (e.g. a future `otel` line) survive untouched.

Nothing under test exists yet -- there is no `scripts/cairn/backfill_tokens.py`
file at all. Every CLI invocation below is expected to fail (nonexistent
script -> `python3: can't open file ...` -> exit 2) until devops-engineer
creates the script; this is a genuinely strong RED because the assertions go
well past a bare non-zero-exit check (matching content in the golden-path
runs; SPECIFIC substrings from the fixture, not the generic
missing-file message, on the fail-loudly runs) -- a run that fails only
because the script doesn't exist cannot accidentally satisfy them.
"""
from __future__ import annotations

import contextlib
import datetime
import io
import json
import os
import re
import subprocess
import sys
import types
import unittest
from pathlib import Path

import helpers  # noqa: F401

import backfill_tokens
import cairn
import otel_receiver

SCRIPT_PATH = helpers.CAIRN_DIR / "backfill_tokens.py"
TRANSCRIPTS_FIXTURES = helpers.FIXTURES_DIR / "transcripts"

# The exact schema keys the ruling allows -- "No other keys." Any output
# line's key set must be a subset of this.
ALLOWED_LINE_KEYS = {
    "source", "generated", "window_start", "window_end",
    "issue", "role", "model",
    "input", "cache_write", "cache_read", "output",
    "cache_write_5m", "cache_write_1h", "records",
}
REQUIRED_LINE_KEYS = {
    "source", "generated", "window_start", "window_end",
    "issue", "role", "model", "input", "cache_write", "cache_read", "output",
}

# Substrings that must NEVER appear anywhere in the output file -- the
# privacy scope ruling ("no transcript content, no prompts, no tool output,
# no message text, no session ids"). Every one of these is a literal id or
# content string planted in the golden fixture; a leak has somewhere
# concrete to leak FROM.
FORBIDDEN_SUBSTRINGS = [
    "sessionId", "requestId", "uuid",
    "fake-session-a", "fake-session-b", "fake-session-c", "fake-session-e",
    "req-lead-1", "uuid-lead-1", "req-role2-1", "req-main-1",
    "req-qa76-1", "req-impl-1", "uuid-fallback-1", "req-subagent-1",
    "req-multi-issue-1", "req-impllead2-1",
    "synthetic placeholder user turn",
]


def run_backfill(
    args: list[str],
    cwd: Path | None = None,
    env: dict | None = None,
) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(SCRIPT_PATH), *args],
        capture_output=True, text=True,
        cwd=str(cwd) if cwd is not None else None,
        env=env,
    )


def run_backfill_in_process(args: list[str]) -> "types.SimpleNamespace":
    """PT-98 (architect's gate-1 ruling, process/cairn/issues/PT-98.md @
    04270d0, item (b)): calls `backfill_tokens.main(argv)` directly,
    capturing stdout/stderr via redirect, instead of spawning a real
    `python3 backfill_tokens.py` subprocess (~0.076s/call, measured).
    Returns an object carrying the same `.returncode`/`.stdout`/
    `.stderr` shape as `subprocess.CompletedProcess` so every existing
    test assertion needs no change beyond which helper builds `result`.

    NEVER used for a test that varies `cwd` or environment variables
    (`test_cwd_outside_the_repo_...`, `test_cairn_data_dir_...` below) --
    those exercise cwd inheritance / env var resolution a same-process
    call can't safely simulate (mutating this test process's own cwd/
    environ would leak across the suite's parallel workers); those stay
    real subprocesses, `run_backfill`."""
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        returncode = backfill_tokens.main(args)
    return types.SimpleNamespace(returncode=returncode, stdout=out.getvalue(), stderr=err.getvalue())


def read_jsonl(path: Path) -> list[dict]:
    lines = []
    with open(path, "r", encoding="utf-8") as f:
        for raw in f:
            raw = raw.strip()
            if not raw:
                continue
            lines.append(json.loads(raw))
    return lines


def bucket_map(lines: list[dict]) -> dict[tuple[str, str, str], dict]:
    """(issue, role, model) -> line, asserting no accidental duplicate
    bucket keys within a single output (merge semantics operate on whole
    lines, one line per bucket per source)."""
    out: dict[tuple[str, str, str], dict] = {}
    for line in lines:
        key = (line["issue"], line["role"], line["model"])
        assert key not in out, f"duplicate bucket line for {key!r} -- bucketing must fold into ONE line per (issue, role, model, source)"
        out[key] = line
    return out


class BackfillGoldenPathTests(unittest.TestCase):
    """Runs against fixtures/transcripts/golden/ -- the kitchen-sink
    synthetic tree covering every case named in both the original AC5 list
    and the architect's own QA fixture-case list (duplicate requestId
    across two files, a lead record with no agentName, a nested
    subagents/agent-*.jsonl record, a main record, agentName:
    qa-engineer-76, model: "<synthetic>", an uppercase feature/POLY-47
    branch, a chore/pt-0.11-* milestone branch).

    RESTRUCTURED (PT-87, architect's per-test ruling at 4bd40f9, on top
    of the addendum at 0aa49be): role resolution moved from per-record
    to per-FILE (both agentName and the new agentSetting are measured
    session-constant on every real transcript -- 0/53 and 0/69 vary
    within a file). The four original files here each mixed several
    DIFFERENT agentName values across their records -- a shape real
    transcripts never produce -- so each now lives as several
    single-role files instead. Every field VALUE (branch, requestId,
    uuid, model, usage counters, timestamp) is preserved byte-for-byte
    from the original session-a/b/c/e.jsonl; only which FILE each
    record lives in changed. The 9 hand-counted bucket totals below are
    therefore unchanged from before the split -- re-derived by hand from
    these fixture files' own record contents, NOT recomputed from the
    implementation's own output (the architect's explicit warning: a
    total computed from the code under test proves only
    self-consistency)."""

    def setUp(self):
        self.tmp = helpers.make_empty_tmp_dir(self)
        self.out_path = self.tmp / "token-usage.jsonl"

    def _run_golden(self, extra_args: list[str] | None = None) -> "types.SimpleNamespace":
        # PT-98: in-process (item (b)) -- every OTHER test in this class
        # asserts on OUTPUT CONTENT (buckets/schema/ordering), not on
        # anything a subprocess boundary is needed to exercise. The one
        # CLI-boundary shape this class contributes (the bare
        # `--transcripts-dir`/`--out-file` happy path, argv-shape #1 on
        # the issue) is covered by test_exits_zero_and_writes_the_output_
        # file below, which calls run_backfill directly instead of
        # through this helper.
        return run_backfill_in_process([
            "--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "golden"),
            "--out-file", str(self.out_path),
            *(extra_args or []),
        ])

    def test_exits_zero_and_writes_the_output_file(self):
        # PT-98 argv shape #1: `--transcripts-dir X --out-file Y`, the
        # bare happy-path shape every other test in this class also
        # uses -- kept as the ONE real subprocess covering it, per a
        # real CLI invocation (argv, exit code, process boundary), not
        # through _run_golden's in-process shortcut.
        result = run_backfill([
            "--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "golden"),
            "--out-file", str(self.out_path),
        ])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertTrue(self.out_path.is_file(), "backfill must write --out on a clean run")

    def test_bucketing_by_issue_role_and_model_matches_the_hand_counted_totals(self):
        # Hand-derived from the golden fixture -- see this file's module
        # docstring / the fixture files themselves for how each of these
        # 10 buckets was built. Every count below is the value of the
        # single (deduped) contributing record for that bucket.
        result = self._run_golden()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        lines = read_jsonl(self.out_path)
        buckets = bucket_map(lines)

        expected = {
            ("POLY-7", "impl2", "claude-sonnet-5"): (3, 4, 5, 1),
            ("POLY-19", "custom-worker-7", "claude-sonnet-5"): (9, 9, 9, 9),
            ("POLY-28", "team-lead", "claude-sonnet-5"): (100, 200, 300, 50),
            ("POLY-28", "backend-lead", "claude-fable-5-1"): (10, 20, 30, 5),
            ("POLY-28", "qa-engineer", "claude-sonnet-5"): (50, 60, 70, 20),
            ("POLY-28", "devops-engineer", "claude-sonnet-5"): (6, 7, 8, 2),
            ("POLY-47", "qa-engineer", "claude-sonnet-5"): (11, 22, 33, 4),
            ("POLY-90", "team-lead", "claude-sonnet-5"): (15, 16, 17, 3),
            ("main", "team-lead", "claude-sonnet-5"): (7, 8, 9, 2),
            ("main", "impl", "claude-sonnet-5"): (5, 6, 7, 1),
        }
        self.assertEqual(set(buckets.keys()), set(expected.keys()), buckets)
        for key, (inp, cw, cr, out) in expected.items():
            line = buckets[key]
            self.assertEqual(line["input"], inp, key)
            self.assertEqual(line["cache_write"], cw, key)
            self.assertEqual(line["cache_read"], cr, key)
            self.assertEqual(line["output"], out, key)

    def test_dedupe_by_request_id_across_files_counts_the_pair_once(self):
        # req-lead-1 appears in BOTH team_lead_pt28.jsonl and
        # team_lead_pt28_dup.jsonl (different uuid each time, same
        # requestId, same values -- the architect measured zero
        # disagreeing duplicates in the real corpus). Both files resolve
        # to the SAME role (team-lead, no name field in either) --
        # deliberate, per the architect's per-test ruling (4bd40f9): a
        # cross-file dedupe pair spanning two DIFFERENT roles would be
        # order-dependent under per-file resolution (whichever file the
        # scan reaches first keeps the contribution). Global cross-file
        # dedupe must fold this pair to ONE record, not two -- caught by
        # both the totals (100, not 200) and `records` if the script
        # fills that optional field.
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        buckets = bucket_map(lines)
        line = buckets[("POLY-28", "team-lead", "claude-sonnet-5")]
        self.assertEqual(line["input"], 100, "duplicate requestId across two files must be deduped, not double-counted")
        if "records" in line:
            self.assertEqual(line["records"], 1, "exactly one unique requestId contributed to this bucket")

    def test_dedupe_fallback_to_uuid_when_request_id_is_absent(self):
        # team_lead_pt90.jsonl and team_lead_pt90_dup.jsonl both omit
        # `requestId` entirely and share the same `uuid` -- dedupe must
        # fall back to uuid and still fold this pair to one contribution.
        # Both files are nameless (team-lead) -- same same-role
        # constraint as the requestId dedupe pair above, and deliberately
        # NOT bundled into golden/subagents/agent-1.jsonl (which carries
        # a real qa-engineer record) for the same reason.
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        buckets = bucket_map(lines)
        line = buckets[("POLY-90", "team-lead", "claude-sonnet-5")]
        self.assertEqual(line["input"], 15, "uuid-fallback dedupe must fold the pair sharing uuid-fallback-1 to one contribution")
        if "records" in line:
            self.assertEqual(line["records"], 1)

    def test_role_defaults_to_team_lead_when_agent_name_is_absent(self):
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        buckets = bucket_map(lines)
        self.assertIn(("POLY-28", "team-lead", "claude-sonnet-5"), buckets)
        self.assertIn(("main", "team-lead", "claude-sonnet-5"), buckets)

    def test_roster_suffixed_role_name_is_normalised(self):
        # agentName "qa-engineer-76" -- stem "qa-engineer" IS a roster
        # file (.claude/agents/qa-engineer.md) -- must normalise to
        # "qa-engineer", not stay "qa-engineer-76". Architect's own
        # warning (per-test ruling, 4bd40f9): a bare "'qa-engineer' is
        # SOMEWHERE in the output" check would pass even if the
        # stripping rule were never exercised, since golden/subagents/
        # agent-1.jsonl ALSO produces role "qa-engineer" via a plain,
        # unrelated, no-stripping-needed pass-through. Scoped to the
        # POLY-47 bucket specifically -- the ONE bucket only
        # qa_engineer_suffix_stripped_pt47.jsonl's stripped record can
        # produce -- so this test can only pass for the right reason.
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        buckets = bucket_map(lines)
        self.assertIn(
            ("POLY-47", "qa-engineer", "claude-sonnet-5"), buckets,
            "qa-engineer-76's stem (qa-engineer) IS a roster name -- must normalise, and POLY-47 is the only "
            "bucket this specific record can produce",
        )
        roles = {line["role"] for line in lines}
        self.assertNotIn("qa-engineer-76", roles)

    def test_adhoc_role_name_stays_verbatim_even_with_a_trailing_digit(self):
        # CORRECTED comment (architect's per-test ruling, 2af05ed): agentName
        # "impl2" stays verbatim NOT because the roster gate declines a
        # match -- `_normalize_role`'s pattern is `^(.+)-\d+$`, which
        # requires a literal HYPHEN before the digits, and "impl2" has
        # none (it's "impl" + "2" concatenated, not "impl-2"). The
        # pattern simply never matches, so this case alone cannot tell
        # "roster-gated strip" apart from "the strip never fires" --
        # verbatim by NON-MATCH, not by the roster gate. Separately,
        # "impl" (impl_adhoc_milestone_branch_main.jsonl, no trailing
        # digit at all) is unambiguously ad-hoc and must also stay
        # verbatim -- same non-match reasoning, no hyphen-digit suffix
        # to even consider stripping.
        #
        # custom_worker_adhoc_pt19.jsonl's "custom-worker-7" is the
        # record that actually exercises the roster gate: its pattern
        # DOES match (`^(.+)-\d+$` -> stem "custom-worker"), and that
        # stem IS absent from the roster -- so the gate is what declines
        # the strip here, not a regex non-match. This is what
        # discriminates "roster-gated" from "always strip when the
        # pattern matches" (the mutation-matrix's row 6 for this test,
        # 9d28e54/2af05ed) -- "impl2" alone stays green under an
        # unconditional-strip mutation, since the pattern never matches
        # it either way.
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        roles = {line["role"] for line in lines}
        self.assertIn("impl2", roles, "impl2 has no hyphen at all -- the -<digits> pattern never matches it, verbatim by non-match")
        self.assertIn("impl", roles)
        buckets = bucket_map(lines)
        self.assertIn(
            ("POLY-19", "custom-worker-7", "claude-sonnet-5"), buckets,
            "custom-worker-7's pattern DOES match (stem custom-worker, not a roster name) -- the roster "
            "gate, not a regex non-match, is what keeps it verbatim here",
        )

    def test_roster_suffixed_role_with_multi_word_stem_is_normalised(self):
        # agentName "devops-engineer-2" -- stem "devops-engineer"
        # IS a roster file -- must normalise to "devops-engineer".
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        roles = {line["role"] for line in lines}
        self.assertIn("devops-engineer", roles)
        self.assertNotIn("devops-engineer-2", roles)

    def test_main_bucket_is_kept_separate_not_spread_across_issues(self):
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        issues = {line["issue"] for line in lines}
        self.assertIn("main", issues)
        # A phase/* branch (team_lead_main.jsonl) and a chore/poly-0.11-*
        # MILESTONE branch (impl_adhoc_milestone_branch_main.jsonl) both
        # land in main, not POLY-0 or POLY-0.11 -- only a genuine numeric
        # issue id or "main" may appear.
        for issue in issues:
            self.assertTrue(
                issue == "main" or (issue.startswith("POLY-") and issue[5:].isdigit()),
                f"unexpected issue bucket {issue!r} -- a milestone branch (chore/poly-0.11-*) must land in main, not a fabricated POLY-0/POLY-0.11",
            )

    def test_case_insensitive_uppercase_branch_still_buckets(self):
        # qa_engineer_suffix_stripped_pt47.jsonl's record is on
        # "feature/POLY-47" (uppercase, no trailing slug) -- must still
        # bucket to POLY-47.
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        issues = {line["issue"] for line in lines}
        self.assertIn("POLY-47", issues)

    def test_multi_issue_branch_attributes_wholly_to_the_first_id(self):
        # feature/poly-7-8-9-13-cli-hardening -- must land entirely on POLY-7,
        # never split or attributed to PT-8/PT-9/PT-13.
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        issues = {line["issue"] for line in lines}
        self.assertIn("POLY-7", issues)
        self.assertNotIn("PT-8", issues)
        self.assertNotIn("PT-9", issues)
        self.assertNotIn("PT-13", issues)

    def test_subagent_record_in_nested_subdirectory_is_picked_up(self):
        # golden/subagents/agent-1.jsonl -- must be found by the
        # recursive scan, not just top-level *.jsonl files. Deliberately
        # the ONLY record in that file (see its own comment in the
        # fixture-generation script/commit message) -- a nameless
        # (team-lead) record used to share this file and was moved out
        # specifically so this file resolves to exactly one role.
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        buckets = bucket_map(lines)
        self.assertIn(("POLY-28", "qa-engineer", "claude-sonnet-5"), buckets)

    def test_two_roles_two_models_on_one_issue_are_kept_distinct(self):
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        pt28_lines = [line for line in lines if line["issue"] == "POLY-28"]
        role_model_pairs = {(line["role"], line["model"]) for line in pt28_lines}
        self.assertIn(("team-lead", "claude-sonnet-5"), role_model_pairs)
        self.assertIn(("backend-lead", "claude-fable-5-1"), role_model_pairs)
        self.assertGreaterEqual(len(role_model_pairs), 2, "POLY-28 must carry at least two distinct role/model pairs, not one merged bucket")

    def test_non_assistant_record_with_no_usage_is_skipped_without_error(self):
        # non_assistant_no_usage.jsonl's type:"user" record carries no
        # message.usage at all -- must be silently skipped, must NOT
        # trigger the fail-loudly path (that's reserved for a malformed
        # ASSISTANT record).
        result = self._run_golden()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_assistant_record_with_no_usage_key_at_all_is_skipped_not_a_hard_fail(self):
        # Separate, dedicated fixture (not the kitchen-sink golden one):
        # an otherwise-complete `assistant` record whose `message` has NO
        # `usage` key at all. Per the architect's addendum (03f758e) step
        # 2, "carrying message.usage" is part of the KEEP filter itself --
        # same tier as filtering out a non-assistant type -- so this is a
        # SILENT SKIP, not the fail-loudly path (that's reserved for a
        # record whose `usage` key IS present but incomplete/empty).
        result = run_backfill_in_process([
            "--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "skipped_no_usage_key"),
            "--out-file", str(self.out_path),
        ])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        if self.out_path.exists():
            lines = read_jsonl(self.out_path)
            backfill_lines = [line for line in lines if line.get("source") == "transcript-backfill"]
            self.assertEqual(backfill_lines, [], "a usage-key-less assistant record must not produce any output bucket")

    def test_synthetic_model_record_is_skipped_and_not_counted(self):
        # synthetic_model_filtered.jsonl's model:"<synthetic>" record has
        # no requestId, all-zero usage -- must be filtered before
        # dedupe/bucketing, not counted anywhere (including not silently
        # folded into POLY-28 via uuid fallback).
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        total_records = sum(line.get("records", 1) for line in lines)
        # 10 real contributing records total (see the bucketing test,
        # which carries 10 buckets since custom_worker_adhoc_pt19.jsonl
        # was added for row 6 of the mutation matrix, 2af05ed); the
        # <synthetic> record and the type:"user" record must not appear
        # in this count under any bucket.
        self.assertEqual(total_records, 10, "the <synthetic>-model record and the non-assistant record must not be counted anywhere")

    def test_output_contains_no_session_ids_uuids_or_message_text(self):
        result = self._run_golden()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        raw = self.out_path.read_text(encoding="utf-8")
        for forbidden in FORBIDDEN_SUBSTRINGS:
            self.assertNotIn(forbidden, raw, f"{forbidden!r} leaked into the committed output -- privacy scope ruling forbids any transcript-internal id or message content")

    def test_output_lines_carry_only_the_allowed_schema_keys(self):
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        self.assertTrue(lines, "golden fixture must produce at least one output line")
        for line in lines:
            extra = set(line.keys()) - ALLOWED_LINE_KEYS
            self.assertFalse(extra, f"unexpected keys in output line: {extra} -- ruling says 'No other keys.'")
            missing = REQUIRED_LINE_KEYS - set(line.keys())
            self.assertFalse(missing, f"missing required keys in output line: {missing}")
            self.assertEqual(line["source"], "transcript-backfill")

    def test_window_start_is_the_earliest_record_date_of_its_own_bucket_not_today(self):
        # PT-103 addendum 1 (architect, PT-103.md @ 1052006): measured
        # per-file spans in the golden fixture, hard-coded here, never
        # computed with the code's own derivation. min(window_start)
        # across every line is 2026-08-18, carried by the
        # milestone-branch bucket (impl_adhoc_milestone_branch_main.jsonl
        # -> main/impl) -- and NOT shared by every line (that was the
        # defect: 330 real records all sharing one 3-week span).
        result = self._run_golden()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        lines = read_jsonl(self.out_path)
        buckets = bucket_map(lines)
        window_starts = {line["window_start"] for line in lines}
        self.assertEqual(min(window_starts), "2026-08-18", f"got {window_starts}")
        self.assertGreater(
            len(window_starts), 1,
            f"per-bucket windows must NOT collapse to one uniform value across the golden fixture's "
            f"seven-day spread -- got {window_starts}",
        )
        self.assertEqual(buckets[("main", "impl", "claude-sonnet-5")]["window_start"], "2026-08-18")

    def test_window_end_is_the_latest_record_date_of_its_own_bucket_not_generated(self):
        # PT-103 addendum 1: max(window_end) across every line is
        # 2026-08-24 (the subagent file -> POLY-28/qa-engineer), still !=
        # today, and explicitly not shared by every line. Architect's
        # amendment (9e94514) struck the original ruling's §2 sentence
        # ("the backfill sets window_end to its generated date") --
        # window_end is DATA-derived, the latest contributing record's
        # date, narrowed by PT-103 to the record's own bucket.
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        buckets = bucket_map(lines)
        today = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
        window_ends = {line["window_end"] for line in lines}
        self.assertEqual(max(window_ends), "2026-08-24", f"got {window_ends}")
        self.assertGreater(len(window_ends), 1, f"per-bucket window_end must not collapse to one value -- got {window_ends}")
        self.assertEqual(buckets[("POLY-28", "qa-engineer", "claude-sonnet-5")]["window_end"], "2026-08-24")
        self.assertNotIn(today, window_ends, "window_end must not silently equal today -- that would be the struck reading")

    def test_window_end_tracks_the_record_not_the_clock_on_a_dedicated_fixture(self):
        # The architect explicitly asked for this: "a run whose newest
        # record is well before generated, asserting window_end tracks
        # the record and not the clock. That is exactly the case the
        # struck sentence would have got wrong." Isolated 2-record fixture
        # so the discriminator is impossible to miss (both dates are
        # 2026-07, guaranteed months before any real test run's "today").
        tmp = helpers.make_empty_tmp_dir(self)
        out_path = tmp / "token-usage.jsonl"
        result = run_backfill_in_process([
            "--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "window_end"),
            "--out-file", str(out_path),
        ])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        lines = read_jsonl(out_path)
        self.assertTrue(lines)
        window_starts = {line["window_start"] for line in lines}
        window_ends = {line["window_end"] for line in lines}
        self.assertEqual(window_starts, {"2026-07-01"})
        self.assertEqual(window_ends, {"2026-07-15"})

    def test_different_buckets_carry_different_window_pairs(self):
        # PT-103 addendum 1 (architect, PT-103.md @ 1052006, item 4):
        # supersedes the pre-PT-103 "every line shares one pair" property
        # this test used to assert -- that WAS the defect (a record
        # claiming a three-week span for rows that may cover one day).
        # Each line's (window_start, window_end) equals the min/max date
        # of its own bucket's contributing records; at least two distinct
        # pairs on the golden fixture, with LITERAL (hard-coded, never
        # code-derived) expectations for two named buckets: POLY-90/
        # team-lead (2026-08-23/2026-08-23) and POLY-47/qa-engineer
        # (2026-08-22/2026-08-22). Mutation: revert to a run-level window
        # computed once and repeated on every line -> both named buckets
        # collapse to the run span (2026-08-18/2026-08-24) and this goes
        # red on all three assertions.
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        self.assertTrue(lines)
        buckets = bucket_map(lines)
        pairs = {(line["window_start"], line["window_end"]) for line in lines}
        self.assertGreater(
            len(pairs), 1,
            f"different (issue, role, model) buckets active on different days must carry DIFFERENT "
            f"window pairs -- got a single uniform pair {pairs}, the exact defect PT-103 fixes",
        )
        pt90 = buckets[("POLY-90", "team-lead", "claude-sonnet-5")]
        self.assertEqual((pt90["window_start"], pt90["window_end"]), ("2026-08-23", "2026-08-23"))
        pt47 = buckets[("POLY-47", "qa-engineer", "claude-sonnet-5")]
        self.assertEqual((pt47["window_start"], pt47["window_end"]), ("2026-08-22", "2026-08-22"))

    def test_two_issues_active_on_different_days_get_different_windows(self):
        # Ruling guard (a): a fixture transcript, two issues active on
        # different days -> two records with different windows, each
        # equal to its own bucket's first/last day.
        tmp = helpers.make_empty_tmp_dir(self)
        out_path = tmp / "token-usage.jsonl"
        result = run_backfill_in_process([
            "--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "two_issues_different_days"),
            "--out-file", str(out_path),
        ])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        lines = read_jsonl(out_path)
        buckets = bucket_map(lines)
        self.assertEqual(set(buckets.keys()), {("POLY-30", "team-lead", "claude-sonnet-5"), ("POLY-31", "team-lead", "claude-sonnet-5")})
        pt30 = buckets[("POLY-30", "team-lead", "claude-sonnet-5")]
        pt31 = buckets[("POLY-31", "team-lead", "claude-sonnet-5")]
        self.assertEqual((pt30["window_start"], pt30["window_end"]), ("2026-07-05", "2026-07-05"))
        self.assertEqual((pt31["window_start"], pt31["window_end"]), ("2026-07-10", "2026-07-10"))
        self.assertNotEqual(
            (pt30["window_start"], pt30["window_end"]), (pt31["window_start"], pt31["window_end"]),
            "two issues active on different days must not share a window",
        )

    def test_out_of_chronological_order_records_still_yield_start_before_end(self):
        # Ruling guard (b): a bucket spanning several days with its
        # records OUT OF CHRONOLOGICAL ORDER in the file -> window_start
        # < window_end. Mutation: first-seen/last-seen assignment instead
        # of min/max -- the fixture's file order is 07-20, 07-10, 07-15,
        # so first-seen/last-seen would produce window_start=07-20,
        # window_end=07-15 (INVERTED, start > end).
        tmp = helpers.make_empty_tmp_dir(self)
        out_path = tmp / "token-usage.jsonl"
        result = run_backfill_in_process([
            "--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "out_of_order_bucket"),
            "--out-file", str(out_path),
        ])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        lines = read_jsonl(out_path)
        self.assertEqual(len(lines), 1, f"expected exactly one bucket -- got {lines!r}")
        line = lines[0]
        self.assertEqual(line["window_start"], "2026-07-10", "window_start must be the MINIMUM day across the bucket's records, not the first seen in file order")
        self.assertEqual(line["window_end"], "2026-07-20", "window_end must be the MAXIMUM day across the bucket's records, not the last seen in file order")
        self.assertLess(line["window_start"], line["window_end"])

    def test_run_level_span_printed_to_stdout_equals_min_max_across_produced_lines(self):
        # Ruling guard (c): min/max across all produced lines equals the
        # run-level span the CLI prints (`print(f"window: {start} ..
        # {end}")`) -- the invariant the ruling names as both a qa
        # assertion and the data-re-run's data-loss detector.
        result = self._run_golden()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        lines = read_jsonl(self.out_path)
        self.assertTrue(lines)
        min_start = min(line["window_start"] for line in lines)
        max_end = max(line["window_end"] for line in lines)
        m = re.search(r"window: (\S+) \.\. (\S+)", result.stdout)
        self.assertIsNotNone(m, f"expected a 'window: X .. Y' line on stdout -- got {result.stdout!r}")
        self.assertEqual(
            (m.group(1), m.group(2)), (min_start, max_end),
            "the run-level span printed to stdout must equal min(window_start)/max(window_end) across "
            "every produced line -- the invariant build_tokens_payload's own min/max already relies on",
        )

    def test_generated_timestamp_is_rfc3339_utc_with_z_suffix(self):
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        generated_values = {line["generated"] for line in lines}
        self.assertEqual(len(generated_values), 1, "every line from one run must share the same generated timestamp")
        generated = next(iter(generated_values))
        self.assertRegex(generated, r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$", "generated must be RFC3339 UTC with a Z suffix")

    def test_line_order_is_deterministic_issue_ascending_main_last(self):
        result = self._run_golden()
        lines = read_jsonl(self.out_path)
        issue_sequence = [line["issue"] for line in lines]
        numeric_part = [i for i in issue_sequence if i != "main"]
        self.assertEqual(
            numeric_part,
            sorted(numeric_part, key=lambda i: int(i.split("-")[1])),
            "issue buckets must sort numerically ascending",
        )
        if "main" in issue_sequence:
            self.assertEqual(issue_sequence[-1], "main", "main must sort last, not interleaved with numeric issues")

    def test_dry_run_prints_a_summary_and_writes_nothing(self):
        # PT-98 argv shape #2: `--dry-run`. Kept as a real subprocess --
        # a real CLI invocation exercising this flag's own parse_args()
        # path, not through _run_golden's in-process shortcut.
        result = run_backfill([
            "--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "golden"),
            "--out-file", str(self.out_path),
            "--dry-run",
        ])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertFalse(self.out_path.exists(), "--dry-run must never create --out")
        self.assertTrue((result.stdout + result.stderr).strip(), "--dry-run must print a summary somewhere")

    def test_cairn_check_still_passes_after_the_output_file_is_written(self):
        # AC7: `cairn check` passes. process/cairn/metrics/ is a new
        # top-level subdir cairn's engine has never seen before -- confirm
        # check_repo tolerates it rather than choking on an unrecognised
        # entry.
        data_dir = helpers.make_tmp_data_dir(self)
        metrics_dir = data_dir / "metrics"
        metrics_dir.mkdir()
        out_path = metrics_dir / "token-usage.jsonl"
        result = run_backfill_in_process([
            "--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "golden"),
            "--out-file", str(out_path),
        ])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        errors = cairn.check_repo(data_dir)
        self.assertEqual(errors, [], "cairn check must stay clean with process/cairn/metrics/token-usage.jsonl present")


class BackfillOrderingTests(unittest.TestCase):
    """Isolated fixture (4 records, 3 buckets) purely for the line-order
    tiebreak -- kept separate from the kitchen-sink golden fixture so this
    assertion doesn't ride on the golden fixture's larger, harder-to-eyeball
    bucket set.

    RESTRUCTURED (PT-87, architect's per-test ruling, row 8: "Two files,
    same issue"): per-file role resolution means the original single
    4-record file (agentName zzz-role/aaa-role/aaa-role/aaa-role across
    its records) can no longer produce two roles from one file. Split
    into 4 single-role files -- the POLY-5 pair (zzz_role_pt5.jsonl,
    aaa_role_pt5.jsonl) is the one that must stay two SEPARATE files to
    prove "role lexicographic within one issue" at all; POLY-2 and main
    each only ever needed one role and one record. Every value/timestamp
    preserved from the original ordering/session.jsonl."""

    def setUp(self):
        self.tmp = helpers.make_empty_tmp_dir(self)
        self.out_path = self.tmp / "token-usage.jsonl"

    def test_role_ordering_within_one_issue_is_lexicographic(self):
        result = run_backfill_in_process([
            "--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "ordering"),
            "--out-file", str(self.out_path),
        ])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        lines = read_jsonl(self.out_path)
        sequence = [(line["issue"], line["role"]) for line in lines]
        self.assertEqual(
            sequence,
            [("POLY-2", "aaa-role"), ("POLY-5", "aaa-role"), ("POLY-5", "zzz-role"), ("main", "aaa-role")],
            "expected order: issue numeric ascending, main last, role lexicographic within an issue",
        )


class BackfillFailLoudlyTests(unittest.TestCase):
    """Every case here must (a) exit non-zero, (b) name something SPECIFIC
    to the fixture/failure (not just the generic python
    can't-open-the-script message, which would let these tests pass
    trivially before the script even exists), and (c) leave a pre-existing
    --out file byte-for-byte untouched -- 'the script fails loudly on a
    missing field; it never silently under-counts' (AC4) means nothing
    partial gets written either."""

    def _run_against(self, fixture_name: str, out_path: Path) -> "types.SimpleNamespace":
        # PT-98: in-process (item (b)) -- every test here asserts on
        # error-message CONTENT and exit code, not on anything a
        # subprocess boundary is needed for; argv shape #1 (bare
        # `--transcripts-dir`/`--out-file`) is already covered by
        # test_exits_zero_and_writes_the_output_file.
        return run_backfill_in_process([
            "--transcripts-dir", str(TRANSCRIPTS_FIXTURES / fixture_name),
            "--out-file", str(out_path),
        ])

    def _assert_hard_fail_leaves_sentinel_untouched(self, fixture_name: str, must_mention: list[str]):
        tmp = helpers.make_empty_tmp_dir(self)
        out_path = tmp / "token-usage.jsonl"
        sentinel = '{"source":"otel","sentinel":true}\n'
        out_path.write_text(sentinel, encoding="utf-8")

        result = self._run_against(fixture_name, out_path)
        self.assertNotEqual(result.returncode, 0, f"{fixture_name} must exit non-zero: {result.stdout + result.stderr}")
        combined = result.stdout + result.stderr
        for token in must_mention:
            self.assertIn(token, combined, f"error output must name {token!r} specifically (not just a generic failure) -- got: {combined!r}")
        self.assertEqual(out_path.read_text(encoding="utf-8"), sentinel, "a hard-fail run must leave a pre-existing --out file completely untouched")

    def test_empty_usage_object_fails_loudly(self):
        # `message.usage` key IS present but empty (`{}`) -- distinct from
        # the skipped_no_usage_key fixture (no `usage` key at all, a
        # silent skip per the architect's addendum). A present-but-empty
        # usage object passes the keep filter and must hard-fail
        # validation (all four counters missing).
        self._assert_hard_fail_leaves_sentinel_untouched(
            "malformed_empty_usage_object", must_mention=["session.jsonl"],
        )

    def test_missing_one_of_the_four_counters_fails_loudly(self):
        self._assert_hard_fail_leaves_sentinel_untouched(
            "malformed_missing_counter", must_mention=["session.jsonl"],
        )

    def test_missing_git_branch_fails_loudly(self):
        self._assert_hard_fail_leaves_sentinel_untouched(
            "malformed_missing_branch", must_mention=["session.jsonl"],
        )

    def test_missing_model_fails_loudly(self):
        self._assert_hard_fail_leaves_sentinel_untouched(
            "malformed_missing_model", must_mention=["session.jsonl"],
        )

    def test_malformed_json_line_in_the_middle_of_a_file_is_a_hard_fail(self):
        # Distinct from the tolerated-truncated-LAST-line case below --
        # this garbage line sits at line 2 of 3, with a valid line
        # following it. The tolerance is specifically for a file caught
        # mid-flush at EOF, not for garbage anywhere in the file.
        self._assert_hard_fail_leaves_sentinel_untouched(
            "malformed_middle_of_file", must_mention=["session.jsonl"],
        )

    def test_missing_transcript_dir_is_a_loud_error_never_an_empty_result(self):
        # PT-98 argv shape #3: a nonexistent --transcripts-dir value.
        # Kept as a real subprocess -- the loud-error/no-output-file
        # contract at the actual CLI boundary, not through an in-process
        # shortcut.
        tmp = helpers.make_empty_tmp_dir(self)
        out_path = tmp / "token-usage.jsonl"
        nonexistent = tmp / "does-not-exist-at-all"
        result = run_backfill(["--transcripts-dir", str(nonexistent), "--out-file", str(out_path)])
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertFalse(out_path.exists(), "a missing transcript dir must never produce an (empty) output file -- 'no data here' and 'no tracker here' must not render identically")


class BackfillWorkingDirectoryAndConfigResolutionTests(unittest.TestCase):
    """Architect's blocking finding on the 99725d0 review (0e8832c): the
    tracker prefix was resolved via `cairn.find_data_dir()`, which walks up
    from `Path.cwd()` rather than the repo root the script already
    computes. Combined with `load_config`'s SILENT default of
    `prefix: "ISS"` when `config.yml` is missing, a run from outside the
    repo collapses every issue bucket into `main` at exit 0 -- a total
    mis-attribution that looks like a successful run, exactly what AC4
    exists to prevent. Every OTHER test in this file runs with an implicit
    cwd of the repo root (subprocess.run inherits the parent's cwd), so
    none of them could ever have caught this -- these three are the ones
    that actually vary cwd/CAIRN_DATA_DIR.

    PT-98: only the first two of these (`test_cwd_outside_...`,
    `test_cairn_data_dir_...`) genuinely need `run_backfill`'s real
    subprocess -- cwd inheritance and env var resolution can't be
    exercised any other way. `test_existing_output_line_missing_role_...`
    doesn't vary cwd/env at all and converted to `run_backfill_in_process`
    (item (b))."""

    def test_cwd_outside_the_repo_still_resolves_issue_buckets_correctly(self):
        # The architect's own repro: same script, same fixtures, cwd =
        # somewhere outside the repo -- must still see real PT-N buckets,
        # not collapse to ['main'] only. --transcripts-dir/--out-file are
        # absolute paths, so only the PREFIX resolution (which depends on
        # finding process/cairn/config.yml) is under test here.
        outside_cwd = helpers.make_empty_tmp_dir(self)
        out_dir = helpers.make_empty_tmp_dir(self)
        out_path = out_dir / "token-usage.jsonl"

        result = run_backfill(
            ["--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "golden"), "--out-file", str(out_path)],
            cwd=outside_cwd,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertTrue(out_path.is_file(), "a run from outside the repo must still write real output, not silently produce nothing")
        lines = read_jsonl(out_path)
        issues = {line["issue"] for line in lines}
        self.assertTrue(
            any(issue != "main" for issue in issues),
            f"cwd outside the repo must not collapse every issue bucket into 'main' -- got {issues!r}. "
            f"This is the architect's blocking finding on 99725d0: the prefix must resolve from the "
            f"script's own repo root, not from cwd via cairn.find_data_dir().",
        )
        self.assertIn("POLY-28", issues, "the golden fixture's POLY-28 records must still bucket correctly regardless of cwd")

    def test_cairn_data_dir_pointing_at_a_dir_with_no_config_yml_is_a_loud_error(self):
        # CAIRN_DATA_DIR is a real seam (cairn.py itself honors it) -- but
        # per the architect's required fix, pointing it at a directory
        # with NO config.yml must be a loud, named error (exit 1, message
        # names the path), never the silent prefix:"ISS" fallback
        # cairn.load_config provides for every OTHER cairn.py caller.
        bogus_data_dir = helpers.make_empty_tmp_dir(self)  # deliberately no config.yml inside
        out_dir = helpers.make_empty_tmp_dir(self)
        out_path = out_dir / "token-usage.jsonl"
        # A WELL-FORMED pre-existing line -- deliberately not the minimal
        # sentinel used elsewhere in this file. A minimal/incomplete
        # sentinel here would confound this test with the unrelated
        # architect's-minor-2 bug (a malformed existing line crashing
        # _sort_key with a raw KeyError) instead of cleanly isolating the
        # CAIRN_DATA_DIR/prefix-resolution bug this test targets -- verified
        # by hand against 99725d0: a minimal sentinel crashes on missing
        # "issue" before ever reaching the prefix-resolution code path.
        sentinel = json.dumps({
            "source": "otel", "generated": "2026-09-01T00:00:00Z",
            "window_start": "2026-09-01", "window_end": "2026-09-01",
            "issue": "PT-1", "role": "frontend-lead", "model": "claude-sonnet-5",
            "input": 1, "cache_write": 1, "cache_read": 1, "output": 1,
        }) + "\n"
        out_path.write_text(sentinel, encoding="utf-8")

        env = dict(os.environ)
        env["CAIRN_DATA_DIR"] = str(bogus_data_dir)
        result = run_backfill(
            ["--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "golden"), "--out-file", str(out_path)],
            env=env,
        )
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        combined = result.stdout + result.stderr
        self.assertIn(str(bogus_data_dir), combined, f"error must name the offending path -- got: {combined!r}")
        self.assertEqual(out_path.read_text(encoding="utf-8"), sentinel, "a loud config-resolution error must leave a pre-existing --out-file completely untouched")

    def test_existing_output_line_missing_role_fails_cleanly_not_a_traceback(self):
        # Architect's minor 2: an existing (foreign-source) line missing a
        # required key (role) currently raises a bare KeyError out of the
        # sort key, dumping a Python traceback. Required: a clean,
        # named BackfillError-style message instead -- still exit
        # non-zero, still nothing corrupted (the atomic write means the
        # bad pre-existing content itself must also survive untouched,
        # same contract as every other hard-fail path in this file).
        out_dir = helpers.make_empty_tmp_dir(self)
        out_path = out_dir / "token-usage.jsonl"
        broken_foreign_line = '{"source":"otel","generated":"2026-09-01T00:00:00Z","window_start":"2026-09-01","window_end":"2026-09-01","issue":"PT-1","model":"claude-sonnet-5","input":1,"cache_write":1,"cache_read":1,"output":1}\n'
        out_path.write_text(broken_foreign_line, encoding="utf-8")  # no "role" key

        result = run_backfill_in_process([
            "--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "golden"),
            "--out-file", str(out_path),
        ])
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        combined = result.stdout + result.stderr
        self.assertNotIn("Traceback (most recent call last)", combined, f"a malformed existing line must produce a clean, named error, not a raw Python traceback -- got: {combined!r}")
        self.assertIn("role", combined, f"the error should name the specific missing field -- got: {combined!r}")
        self.assertEqual(out_path.read_text(encoding="utf-8"), broken_foreign_line, "a hard-fail on a malformed existing line must leave the file completely untouched")


class BackfillTruncatedFinalLineTests(unittest.TestCase):
    """The ONE tolerated skip: a malformed final line, warned about and
    skipped, run still succeeds and still writes real output for every
    OTHER valid record in the file."""

    def test_truncated_final_line_is_tolerated_and_the_valid_line_still_counts(self):
        tmp = helpers.make_empty_tmp_dir(self)
        out_path = tmp / "token-usage.jsonl"
        result = run_backfill_in_process([
            "--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "tolerated_truncated_last_line"),
            "--out-file", str(out_path),
        ])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertTrue(out_path.is_file())
        lines = read_jsonl(out_path)
        buckets = bucket_map(lines)
        self.assertIn(("POLY-15", "team-lead", "claude-sonnet-5"), buckets)
        line = buckets[("POLY-15", "team-lead", "claude-sonnet-5")]
        self.assertEqual(line["input"], 9)
        self.assertEqual(line["cache_write"], 8)
        self.assertEqual(line["cache_read"], 7)
        self.assertEqual(line["output"], 6)
        # A warning about the skip should surface somewhere, even on a
        # successful run -- not required to match exact wording, just
        # that the run isn't silent about dropping a line.
        self.assertTrue((result.stdout + result.stderr).strip(), "a tolerated skip should still be visible to the operator, even on a zero exit")


class BackfillMergeSemanticsTests(unittest.TestCase):
    """Re-running the backfill against an --out that already has content
    must rewrite ONLY its own source's lines. A line from a different
    source (simulating a future PT-78 'otel' contribution) must survive
    byte-for-byte; a STALE prior transcript-backfill line for a bucket the
    current scan no longer produces must be dropped, not accumulated
    alongside the fresh one."""

    def setUp(self):
        self.tmp = helpers.make_empty_tmp_dir(self)
        self.out_path = self.tmp / "token-usage.jsonl"

    def _golden_run(self) -> "types.SimpleNamespace":
        # PT-98: in-process (item (b)) -- these tests assert on OUTPUT
        # CONTENT (merge semantics), not on subprocess-boundary
        # behaviour; argv shape #1 is already covered elsewhere.
        return run_backfill_in_process([
            "--transcripts-dir", str(TRANSCRIPTS_FIXTURES / "golden"),
            "--out-file", str(self.out_path),
        ])

    def test_otel_source_line_survives_a_backfill_rerun_untouched(self):
        otel_line = {
            "source": "otel", "generated": "2026-09-01T00:00:00Z",
            "window_start": "2026-09-01", "window_end": "2026-09-01",
            "issue": "PT-12", "role": "frontend-lead", "model": "claude-sonnet-5",
            "input": 999, "cache_write": 888, "cache_read": 777, "output": 666,
        }
        self.out_path.write_text(json.dumps(otel_line, separators=(",", ":")) + "\n", encoding="utf-8")

        result = self._golden_run()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

        lines = read_jsonl(self.out_path)
        otel_lines = [line for line in lines if line["source"] == "otel"]
        self.assertEqual(len(otel_lines), 1, "the pre-existing otel line must survive the backfill's own-source-only rewrite")
        self.assertEqual(otel_lines[0], otel_line, "an appending source's line must be byte-for-byte untouched by a regenerating source's rewrite")

        backfill_lines = [line for line in lines if line["source"] == "transcript-backfill"]
        self.assertTrue(backfill_lines, "the golden fixture's own contributions must still be present alongside the preserved otel line")

    def test_stale_backfill_line_for_a_bucket_no_longer_scanned_is_dropped_not_accumulated(self):
        stale_backfill_line = {
            "source": "transcript-backfill", "generated": "2026-08-01T00:00:00Z",
            "window_start": "2026-07-01", "window_end": "2026-08-01",
            "issue": "PT-99", "role": "somebody-who-left", "model": "some-old-model",
            "input": 1, "cache_write": 1, "cache_read": 1, "output": 1,
        }
        self.out_path.write_text(json.dumps(stale_backfill_line, separators=(",", ":")) + "\n", encoding="utf-8")

        result = self._golden_run()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

        lines = read_jsonl(self.out_path)
        pt99_lines = [line for line in lines if line["issue"] == "PT-99"]
        self.assertEqual(pt99_lines, [], "a stale transcript-backfill line for a bucket the CURRENT scan doesn't produce must be dropped on rewrite, not accumulated forever")

    def test_rerunning_against_the_same_transcripts_is_idempotent(self):
        first = self._golden_run()
        self.assertEqual(first.returncode, 0, first.stdout + first.stderr)
        first_lines = read_jsonl(self.out_path)
        first_backfill = sorted(
            [line for line in first_lines if line["source"] == "transcript-backfill"],
            key=lambda line: (line["issue"], line["role"], line["model"]),
        )

        second = self._golden_run()
        self.assertEqual(second.returncode, 0, second.stdout + second.stderr)
        second_lines = read_jsonl(self.out_path)
        second_backfill = sorted(
            [line for line in second_lines if line["source"] == "transcript-backfill"],
            key=lambda line: (line["issue"], line["role"], line["model"]),
        )

        self.assertEqual(len(second_backfill), len(first_backfill), "a rerun over unchanged transcripts must not duplicate bucket lines")
        for a, b in zip(first_backfill, second_backfill):
            for counter in ("input", "cache_write", "cache_read", "output"):
                self.assertEqual(a[counter], b[counter], f"{a['issue']}/{a['role']}/{a['model']} {counter} changed across an idempotent rerun")


def _write_sibling_fixture_record(
    path: Path,
    branch: str,
    agent_setting: Optional[str] = None,
    request_id: str = "req-1",
    uuid_val: str = "uuid-1",
) -> None:
    """One header record (PT-87 shape, `agent-setting` type when a role is
    given) followed by one in-scope `assistant`/`usage` record -- the
    minimal file `scan_transcripts`'s per-file walk needs to both resolve
    a role AND contribute a bucket. Scrubbed: no message content, no
    prompts, no tool output -- just the fields `_process_record` requires
    plus the two header fields `_scan_header_fields` reads."""
    path.parent.mkdir(parents=True, exist_ok=True)
    header: dict = {"type": "agent-setting" if agent_setting else "assistant"}
    if agent_setting:
        header["agentSetting"] = agent_setting
    record = {
        "type": "assistant",
        "gitBranch": branch,
        "requestId": request_id,
        "uuid": uuid_val,
        "timestamp": "2026-09-25T00:00:00Z",
        "message": {
            "model": "claude-sonnet-5",
            "usage": {
                "input_tokens": 1,
                "cache_creation_input_tokens": 2,
                "cache_read_input_tokens": 3,
                "output_tokens": 4,
            },
        },
    }
    with open(path, "w", encoding="utf-8") as f:
        f.write(json.dumps(header) + "\n")
        f.write(json.dumps(record) + "\n")


class BackfillWorktreeSiblingScanTests(unittest.TestCase):
    """POLY-26 gate-1 ruling (`process/cairn/reviews/POLY-26/ruling.md`
    §4): `scan_transcripts` must walk the repo's own worktree-
    sibling transcript dirs (`<slug>--claude-worktrees-*`) alongside the
    main slug dir, using the SAME anchored-prefix resolver §1 moves into
    this module (out of `otel_receiver.py`, which keeps no copy).

    Fixture (built once in setUp, mirroring §4's named tree exactly):
        <tmp>/projects/<slug>/lead-session.jsonl                    team-lead, POLY-7 (no header fields)
        <tmp>/projects/<slug>--claude-worktrees-arch/arch-session.jsonl        architect, POLY-7
        <tmp>/projects/<slug>--claude-worktrees-arch/arch-session/subagents/agent-1.jsonl  architect, POLY-7 (nested)
        <tmp>/projects/<slug>-old--claude-worktrees-x/decoy1-session.jsonl     qa-engineer decoy (near-neighbour sibling)
        <tmp>/projects/<slug>-old/decoy2-session.jsonl                        qa-engineer decoy (near-neighbour main-shaped dir)
    """

    def setUp(self):
        self.tmp = helpers.make_empty_tmp_dir(self)
        self.projects_dir = self.tmp / "projects"
        self.slug = "-fake-slug"
        self.main_dir = self.projects_dir / self.slug
        self.sibling_dir = self.projects_dir / f"{self.slug}--claude-worktrees-arch"
        self.decoy_sibling_dir = self.projects_dir / f"{self.slug}-old--claude-worktrees-x"
        self.decoy_main_dir = self.projects_dir / f"{self.slug}-old"

        _write_sibling_fixture_record(
            self.main_dir / "lead-session.jsonl",
            branch="feature/POLY-7-x", request_id="req-lead-1", uuid_val="uuid-lead-1",
        )
        _write_sibling_fixture_record(
            self.sibling_dir / "arch-session.jsonl",
            branch="feature/POLY-7-x", agent_setting="architect",
            request_id="req-arch-1", uuid_val="uuid-arch-1",
        )
        _write_sibling_fixture_record(
            self.sibling_dir / "arch-session" / "subagents" / "agent-1.jsonl",
            branch="feature/POLY-7-x", agent_setting="architect",
            request_id="req-arch-nested-1", uuid_val="uuid-arch-nested-1",
        )
        _write_sibling_fixture_record(
            self.decoy_sibling_dir / "decoy1-session.jsonl",
            branch="feature/POLY-7-x", agent_setting="qa-engineer",
            request_id="req-decoy1-1", uuid_val="uuid-decoy1-1",
        )
        _write_sibling_fixture_record(
            self.decoy_main_dir / "decoy2-session.jsonl",
            branch="feature/POLY-7-x", agent_setting="qa-engineer",
            request_id="req-decoy2-1", uuid_val="uuid-decoy2-1",
        )

    def _scan(self):
        return backfill_tokens.scan_transcripts(
            self.main_dir, prefix="POLY", roster={"architect", "team-lead", "qa-engineer"},
            repo_root=helpers.CAIRN_DIR.parent.parent,
        )

    def test_sibling_transcript_is_scanned_and_attributed(self):
        buckets, stats, files, _ = self._scan()
        keys = set(buckets.keys())
        self.assertIn(("POLY-7", "architect", "claude-sonnet-5"), keys, keys)
        self.assertIn(("POLY-7", "team-lead", "claude-sonnet-5"), keys, keys)

    def test_near_neighbour_dirs_are_never_scanned(self):
        buckets, stats, files, _ = self._scan()
        roles = {role for (_issue, role, _model) in buckets}
        self.assertNotIn("qa-engineer", roles, f"a near-neighbour dir's role must never contribute a bucket -- got {roles!r}")
        self.assertNotIn(
            self.decoy_sibling_dir / "decoy1-session.jsonl", files,
            "the `<slug>-old--claude-worktrees-*` decoy must never be scanned",
        )
        self.assertNotIn(
            self.decoy_main_dir / "decoy2-session.jsonl", files,
            "the `<slug>-old` decoy must never be scanned",
        )

    def test_nested_subagent_transcript_under_a_sibling_is_scanned(self):
        buckets, stats, files, _ = self._scan()
        self.assertIn(
            self.sibling_dir / "arch-session" / "subagents" / "agent-1.jsonl", files,
            f"a nested subagents/ transcript under a worktree-sibling dir must be scanned -- got {files!r}",
        )

    def test_record_duplicated_across_roots_counts_once(self):
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "-dup-slug"
        sibling_dir = tmp / "projects" / "-dup-slug--claude-worktrees-x"
        _write_sibling_fixture_record(
            main_dir / "session-a.jsonl", branch="feature/POLY-7-x",
            request_id="dup-1", uuid_val="uuid-a",
        )
        _write_sibling_fixture_record(
            sibling_dir / "session-b.jsonl", branch="feature/POLY-7-x", agent_setting="architect",
            request_id="dup-1", uuid_val="uuid-b",
        )
        _buckets, stats, _files, _ = backfill_tokens.scan_transcripts(
            main_dir, prefix="POLY", roster={"architect"}, repo_root=helpers.CAIRN_DIR.parent.parent,
        )
        self.assertEqual(
            stats["duplicates"], 1,
            f"the same requestId seen across main + sibling roots must dedupe to ONE record, not two -- stats={stats!r}",
        )

    def test_cli_reports_sibling_counts(self):
        out_path = self.tmp / "token-usage.jsonl"
        result = run_backfill_in_process([
            "--transcripts-dir", str(self.main_dir),
            "--out-file", str(out_path),
            "--dry-run",
        ])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn(
            f"scanned 3 transcript file(s) under {self.main_dir}", result.stdout,
            result.stdout,
        )
        self.assertIn(
            f"  of which 2 under 1 worktree sibling dir(s) {self.slug}--claude-worktrees-*", result.stdout,
            result.stdout,
        )

    def test_resolver_lives_in_backfill_only(self):
        direct = backfill_tokens._transcript_path_for("lead-session", self.main_dir)
        self.assertEqual(direct, self.main_dir / "lead-session.jsonl", "a direct hit in the main dir must resolve unchanged")

        sibling = backfill_tokens._transcript_path_for("arch-session", self.main_dir)
        self.assertEqual(sibling, self.sibling_dir / "arch-session.jsonl", "a miss in the main dir must fall through to the true sibling")

        decoy = backfill_tokens._transcript_path_for("decoy1-session", self.main_dir)
        self.assertIsNone(decoy, "a session id that exists ONLY under a near-neighbour decoy dir must resolve to None")

        self.assertFalse(
            hasattr(otel_receiver, "_transcript_path_for"),
            "the resolver must move into backfill_tokens.py -- no alias/duplicate left behind in otel_receiver.py",
        )

    def test_glob_metacharacters_in_the_slug_are_literal(self):
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "p[1]"
        sibling_dir = tmp / "projects" / "p[1]--claude-worktrees-x"
        _write_sibling_fixture_record(
            sibling_dir / "bracket-session.jsonl", branch="feature/POLY-7-x", agent_setting="architect",
            request_id="req-bracket-1", uuid_val="uuid-bracket-1",
        )
        main_dir.mkdir(parents=True, exist_ok=True)
        siblings = backfill_tokens._worktree_sibling_dirs(main_dir)
        self.assertEqual(
            siblings, [sibling_dir],
            f"a `[`/`]` in the slug (from a repo path containing them) must be matched literally, not as glob syntax -- got {siblings!r}",
        )


# --------------------------------------------------------------------------
# POLY-50 gate-1 ruling (process/cairn/reviews/POLY-50/ruling.md §§1-2): a
# worktree-*/HEAD record resolves through the lead's own main-checkout
# branch timeline (§1, POLY-45), and a write excludes every record
# at/after the earliest otel day (§2, POLY-46).
# --------------------------------------------------------------------------

def _assistant_usage_record(
    branch: str, timestamp: str, request_id: str, uuid_val: str, model: str = "claude-sonnet-5",
) -> dict:
    """Same minimal in-scope `assistant`/`usage` shape as
    `_write_sibling_fixture_record`'s inner record, but with `branch`/
    `timestamp` as free parameters -- these tests need precise control
    over both to exercise the lead's branch-timeline resolver and the
    otel cutoff, neither of which `_write_sibling_fixture_record` (fixed
    timestamp) can express."""
    return {
        "type": "assistant",
        "gitBranch": branch,
        "requestId": request_id,
        "uuid": uuid_val,
        "timestamp": timestamp,
        "message": {
            "model": model,
            "usage": {
                "input_tokens": 1,
                "cache_creation_input_tokens": 2,
                "cache_read_input_tokens": 3,
                "output_tokens": 4,
            },
        },
    }


def _timeline_marker_record(branch: str, timestamp: str) -> dict:
    """A record carrying only what `_lead_branch_timeline` needs
    (`timestamp` + `gitBranch`) -- `type: "user"`, no `message.usage`,
    so it is a timeline INPUT only and never itself becomes a scored
    bucket (`_process_record`'s own `type == "assistant"` keep filter
    already excludes it)."""
    return {"type": "user", "gitBranch": branch, "timestamp": timestamp}


def _write_jsonl(path: Path, records: list, agent_setting: "str | None" = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    lines = []
    if agent_setting:
        lines.append(json.dumps({"type": "agent-setting", "agentSetting": agent_setting}))
    for record in records:
        lines.append(json.dumps(record))
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


def _run_git(cwd: Path, *args: str, env: "dict | None" = None) -> subprocess.CompletedProcess:
    result = subprocess.run(["git", *args], cwd=str(cwd), capture_output=True, text=True, env=env)
    if result.returncode != 0:
        raise AssertionError(f"git {' '.join(args)} failed: {result.stderr}")
    return result


def _make_single_milestone_repo(testcase, milestone_id: str, created: str) -> Path:
    """A throwaway git repo with exactly ONE milestone file -- deliberately
    isolated from the tied-milestone collision fix (that seam has its own
    tests in test_milestone_overhead.py); this repo exists only so the
    between-loops fallback below has a real, non-colliding milestone
    window to land in. `created`: git raw date, e.g.
    '2026-09-20 00:00:00 +0000' (always UTC, matching every other fixture
    in this suite)."""
    tmp = helpers.make_empty_tmp_dir(testcase)
    _run_git(tmp, "init", "-q", "-b", "main")
    _run_git(tmp, "config", "user.email", "test@example.com")
    _run_git(tmp, "config", "user.name", "Test")
    milestones_dir = tmp / "process" / "cairn" / "milestones"
    milestones_dir.mkdir(parents=True)
    (milestones_dir / f"{milestone_id}.md").write_text(
        f"---\nid: {milestone_id}\nname: fixture milestone\nkind: product\nmajor: PT-V1\n"
        f"status: in-progress\ntarget_tag: null\nga: false\n---\n\nBody.\n",
        encoding="utf-8",
    )
    env = dict(os.environ)
    env.update({
        "GIT_AUTHOR_DATE": created, "GIT_COMMITTER_DATE": created,
        "GIT_AUTHOR_NAME": "Test", "GIT_AUTHOR_EMAIL": "test@example.com",
        "GIT_COMMITTER_NAME": "Test", "GIT_COMMITTER_EMAIL": "test@example.com",
    })
    _run_git(tmp, "add", "-A", env=env)
    _run_git(tmp, "commit", "-q", "-m", "add milestone", env=env)
    return tmp


class WorktreeBranchTimelineResolutionTests(unittest.TestCase):
    """POLY-50 gate-1 ruling §1 (POLY-45): a `worktree-*`/`HEAD` record's
    branch is meaningless on its own (Claude Code names it after the
    worktree dir, never the issue branch checked out inside it) --
    resolved instead through `_lead_branch_timeline` (every non-`worktree-
    */HEAD` `(timestamp, gitBranch)` pair from the MAIN transcript dir
    only) via `_branch_at` (the branch of the LAST timeline entry with
    `entry_ts <= ts`). Each test uses its own throwaway `<tmp>/projects/
    -fake-slug[...]` tree -- no shared setUp, matching this file's own
    `test_record_duplicated_across_roots_counts_once` precedent."""

    def _no_git_root(self):
        # `cairn.milestone_windows` degrades to `[]` (no git repo, no
        # directory) -- every "main" fallback in this class therefore
        # stays plain `"main"`, deterministically, with no dependence on
        # this checkout's own (colliding) POLY-A/POLY-B milestone files.
        return helpers.make_empty_tmp_dir(self)

    def test_worktree_record_resolves_to_lead_issue_branch(self):
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "-fake-slug"
        sibling_dir = tmp / "projects" / "-fake-slug--claude-worktrees-arch"
        _write_jsonl(main_dir / "lead-session.jsonl", [
            _assistant_usage_record("feature/POLY-7-x", "2026-09-23T00:00:00Z", "req-lead-1", "uuid-lead-1"),
        ])
        _write_jsonl(
            sibling_dir / "arch-session.jsonl",
            [_assistant_usage_record("worktree-arch", "2026-09-23T01:00:00Z", "req-arch-1", "uuid-arch-1")],
            agent_setting="architect",
        )
        buckets, stats, files, _ = backfill_tokens.scan_transcripts(
            main_dir, prefix="POLY", roster={"architect", "team-lead"}, repo_root=self._no_git_root(),
        )
        self.assertIn(
            ("POLY-7", "architect", "claude-sonnet-5"), buckets,
            f"a worktree-branch sibling record must resolve through the lead's own POLY-7 branch at its timestamp -- got {buckets.keys()!r}",
        )

    def test_head_record_resolves_via_timeline(self):
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "-fake-slug"
        sibling_dir = tmp / "projects" / "-fake-slug--claude-worktrees-arch"
        _write_jsonl(main_dir / "lead-session.jsonl", [
            _assistant_usage_record("feature/POLY-7-x", "2026-09-23T00:00:00Z", "req-lead-1", "uuid-lead-1"),
        ])
        _write_jsonl(
            sibling_dir / "arch-session.jsonl",
            [_assistant_usage_record("HEAD", "2026-09-23T01:00:00Z", "req-arch-1", "uuid-arch-1")],
            agent_setting="architect",
        )
        buckets, stats, files, _ = backfill_tokens.scan_transcripts(
            main_dir, prefix="POLY", roster={"architect", "team-lead"}, repo_root=self._no_git_root(),
        )
        self.assertIn(
            ("POLY-7", "architect", "claude-sonnet-5"), buckets,
            f"a detached-HEAD sibling record must resolve via the timeline exactly like `worktree-*` -- got {buckets.keys()!r}",
        )

    def test_timeline_excludes_worktree_and_head_entries(self):
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "-fake-slug"
        sibling_dir = tmp / "projects" / "-fake-slug--claude-worktrees-arch"
        _write_jsonl(main_dir / "lead-session.jsonl", [
            _assistant_usage_record("feature/POLY-7-x", "2026-09-23T00:00:00Z", "req-lead-1", "uuid-lead-1"),
            # N2: the lead itself sat in a worktree early on -- this entry
            # is timestamped AFTER the POLY-7 record above and must never
            # shadow it in the timeline.
            _timeline_marker_record("worktree-old", "2026-09-23T00:30:00Z"),
        ])
        _write_jsonl(
            sibling_dir / "arch-session.jsonl",
            [_assistant_usage_record("worktree-arch", "2026-09-23T01:00:00Z", "req-arch-1", "uuid-arch-1")],
            agent_setting="architect",
        )
        buckets, stats, files, _ = backfill_tokens.scan_transcripts(
            main_dir, prefix="POLY", roster={"architect", "team-lead"}, repo_root=self._no_git_root(),
        )
        self.assertIn(("POLY-7", "architect", "claude-sonnet-5"), buckets, buckets.keys())
        self.assertNotIn(
            ("main", "architect", "claude-sonnet-5"), buckets,
            f"a `worktree-*` entry IN THE MAIN DIR must never enter the timeline -- got {buckets.keys()!r}",
        )

    def test_timeline_ignores_sibling_dirs(self):
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "-fake-slug"
        sibling_dir = tmp / "projects" / "-fake-slug--claude-worktrees-arch"
        _write_jsonl(main_dir / "lead-session.jsonl", [
            _assistant_usage_record("feature/POLY-7-x", "2026-09-23T00:00:00Z", "req-lead-1", "uuid-lead-1"),
        ])
        _write_jsonl(
            sibling_dir / "arch-session.jsonl",
            [
                # A sibling record already on its OWN issue branch, LATER
                # than the lead's POLY-7 entry -- must never leak into the
                # (main-dir-only) timeline.
                _assistant_usage_record("feature/POLY-9-x", "2026-09-23T01:00:00Z", "req-arch-own-1", "uuid-arch-own-1"),
                _assistant_usage_record("worktree-arch", "2026-09-23T02:00:00Z", "req-arch-wt-1", "uuid-arch-wt-1"),
            ],
            agent_setting="architect",
        )
        buckets, stats, files, _ = backfill_tokens.scan_transcripts(
            main_dir, prefix="POLY", roster={"architect", "team-lead"}, repo_root=self._no_git_root(),
        )
        self.assertIn(("POLY-9", "architect", "claude-sonnet-5"), buckets, buckets.keys())
        self.assertIn(
            ("POLY-7", "architect", "claude-sonnet-5"), buckets,
            f"the worktree-arch record must resolve via the MAIN dir's own POLY-7 timeline, not the sibling's POLY-9 -- got {buckets.keys()!r}",
        )

    def test_record_at_switch_instant_takes_new_branch(self):
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "-fake-slug"
        sibling_dir = tmp / "projects" / "-fake-slug--claude-worktrees-arch"
        _write_jsonl(main_dir / "lead-session.jsonl", [
            # Two lead entries at the EXACT same instant -- a same-second
            # branch switch. `_branch_at` must return the LAST one
            # (bisect_right), never the first (bisect_left/`<`).
            _assistant_usage_record("feature/POLY-7-x", "2026-09-23T00:00:00Z", "req-lead-1", "uuid-lead-1"),
            _assistant_usage_record("feature/POLY-8-x", "2026-09-23T00:00:00Z", "req-lead-2", "uuid-lead-2"),
        ])
        _write_jsonl(
            sibling_dir / "arch-session.jsonl",
            [_assistant_usage_record("worktree-arch", "2026-09-23T00:00:00Z", "req-arch-1", "uuid-arch-1")],
            agent_setting="architect",
        )
        buckets, stats, files, _ = backfill_tokens.scan_transcripts(
            main_dir, prefix="POLY", roster={"architect", "team-lead"}, repo_root=self._no_git_root(),
        )
        self.assertIn(
            ("POLY-8", "architect", "claude-sonnet-5"), buckets,
            f"a record at the exact switch instant must take the NEW (last) branch -- got {buckets.keys()!r}",
        )
        self.assertNotIn(("POLY-7", "architect", "claude-sonnet-5"), buckets, buckets.keys())

    def test_between_loops_resolves_to_milestone(self):
        milestone_repo = _make_single_milestone_repo(self, "PT-M1", "2026-09-20 00:00:00 +0000")
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "-fake-slug"
        sibling_dir = tmp / "projects" / "-fake-slug--claude-worktrees-arch"
        _write_jsonl(main_dir / "lead-session.jsonl", [
            _assistant_usage_record("main", "2026-09-23T00:00:00Z", "req-lead-1", "uuid-lead-1"),
        ])
        _write_jsonl(
            sibling_dir / "arch-session.jsonl",
            [_assistant_usage_record("worktree-arch", "2026-09-23T01:00:00Z", "req-arch-1", "uuid-arch-1")],
            agent_setting="architect",
        )
        buckets, stats, files, _ = backfill_tokens.scan_transcripts(
            main_dir, prefix="POLY", roster={"architect", "team-lead"}, repo_root=milestone_repo,
        )
        self.assertIn(
            ("milestone:PT-M1", "architect", "claude-sonnet-5"), buckets,
            f"between loops (lead on `main`) a worktree record must fall to the ACTIVE MILESTONE, never a plain `main` bucket -- got {buckets.keys()!r}",
        )

    def test_before_first_lead_record_is_unresolved(self):
        self.assertIsNone(
            backfill_tokens._branch_at("2026-09-22T23:59:59Z", [("2026-09-23T00:00:00Z", "feature/POLY-7-x")]),
            "a timestamp before the timeline's first entry must resolve to None, never the first entry's branch",
        )
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "-fake-slug"
        sibling_dir = tmp / "projects" / "-fake-slug--claude-worktrees-arch"
        _write_jsonl(main_dir / "lead-session.jsonl", [
            _assistant_usage_record("feature/POLY-7-x", "2026-09-23T00:00:00Z", "req-lead-1", "uuid-lead-1"),
        ])
        _write_jsonl(
            sibling_dir / "arch-session.jsonl",
            [_assistant_usage_record("worktree-arch", "2026-09-22T00:00:00Z", "req-arch-1", "uuid-arch-1")],
            agent_setting="architect",
        )
        buckets, stats, files, _ = backfill_tokens.scan_transcripts(
            main_dir, prefix="POLY", roster={"architect", "team-lead"}, repo_root=self._no_git_root(),
        )
        self.assertIn(("main", "architect", "claude-sonnet-5"), buckets, buckets.keys())
        self.assertEqual(
            stats.get("worktree_unresolved"), 1,
            f"a worktree record before the timeline's first entry must count as unresolved -- got stats={stats!r}",
        )

    def test_own_issue_branch_is_not_rewritten(self):
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "-fake-slug"
        sibling_dir = tmp / "projects" / "-fake-slug--claude-worktrees-arch"
        _write_jsonl(main_dir / "lead-session.jsonl", [
            _assistant_usage_record("feature/POLY-7-x", "2026-09-23T00:00:00Z", "req-lead-1", "uuid-lead-1"),
            # The lead moves to `main` shortly after -- if the resolution
            # predicate were ever widened to cover an ALREADY-issue-shaped
            # sibling branch too, this would wrongly redirect it below.
            _assistant_usage_record("main", "2026-09-23T00:30:00Z", "req-lead-2", "uuid-lead-2"),
        ])
        _write_jsonl(
            sibling_dir / "arch-session.jsonl",
            [_assistant_usage_record("feature/POLY-9-x", "2026-09-23T01:00:00Z", "req-arch-1", "uuid-arch-1")],
            agent_setting="architect",
        )
        buckets, stats, files, _ = backfill_tokens.scan_transcripts(
            main_dir, prefix="POLY", roster={"architect", "team-lead"}, repo_root=self._no_git_root(),
        )
        self.assertIn(
            ("POLY-9", "architect", "claude-sonnet-5"), buckets,
            f"a sibling record ALREADY on its own issue branch must keep it, never rerouted through the lead's timeline -- got {buckets.keys()!r}",
        )
        self.assertNotIn(("main", "architect", "claude-sonnet-5"), buckets, buckets.keys())


def _write_otel_lines(path: Path, overrides: list) -> None:
    """Minimal, schema-valid `source: "otel"` lines -- every field
    `_otel_cutoff`'s tests vary is passed via `overrides`; everything
    else is a fixed, harmless placeholder (a real `/api/tokens` reader
    never sees these files -- they live under a throwaway tmp dir)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    lines = []
    for override in overrides:
        line = {
            "source": "otel", "generated": "2026-09-24T00:00:00Z",
            "window_start": "2026-09-24", "window_end": "2026-09-24",
            "issue": "POLY-1", "role": "team-lead", "model": "claude-sonnet-5",
            "input": 1, "cache_write": 0, "cache_read": 0, "output": 1,
        }
        line.update(override)
        lines.append(line)
    with open(path, "w", encoding="utf-8") as f:
        for line in lines:
            f.write(json.dumps(line) + "\n")


class OtelCutoffTests(unittest.TestCase):
    """POLY-50 gate-1 ruling §2 (POLY-46): a write excludes every record
    at/after the earliest `otel` day (`_otel_cutoff(out_path)` = min
    `window_start` over `source == "otel"` lines, day-start), so a
    transcript-backfill write never double-counts against the receiver's
    own ongoing collection."""

    def test_cutoff_is_earliest_otel_day_start(self):
        tmp = helpers.make_empty_tmp_dir(self)
        out_path = tmp / "token-usage.jsonl"
        _write_otel_lines(out_path, [
            {"window_start": "2026-09-25", "generated": "2026-09-24T06:00:00Z"},
            {"window_start": "2026-09-24", "generated": "2026-09-25T00:00:00Z"},
        ])
        cutoff = backfill_tokens._otel_cutoff(out_path)
        self.assertEqual(
            cutoff, "2026-09-24T00:00:00Z",
            f"the cutoff must be the EARLIEST otel window_start's day-start, never the latest or a `generated` value -- got {cutoff!r}",
        )

    def test_cutoff_ignores_backfill_lines(self):
        tmp = helpers.make_empty_tmp_dir(self)
        out_path = tmp / "token-usage.jsonl"
        _write_otel_lines(out_path, [{"window_start": "2026-09-25", "generated": "2026-09-25T06:00:00Z"}])
        with open(out_path, "a", encoding="utf-8") as f:
            f.write(json.dumps({
                "source": "transcript-backfill", "generated": "2026-09-01T00:00:00Z",
                "window_start": "2026-09-01", "window_end": "2026-09-01",
                "issue": "POLY-2", "role": "team-lead", "model": "claude-sonnet-5",
                "input": 1, "cache_write": 0, "cache_read": 0, "output": 1,
            }) + "\n")
        cutoff = backfill_tokens._otel_cutoff(out_path)
        self.assertEqual(
            cutoff, "2026-09-25T00:00:00Z",
            f"a pre-existing transcript-backfill line must never widen the cutoff -- only source == 'otel' counts -- got {cutoff!r}",
        )

    def test_record_at_cutoff_is_excluded(self):
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "-fake-slug"
        _write_jsonl(main_dir / "lead-session.jsonl", [
            _assistant_usage_record("feature/POLY-7-x", "2026-09-23T23:59:59Z", "req-before-1", "uuid-before-1"),
            _assistant_usage_record("feature/POLY-7-x", "2026-09-24T00:00:00Z", "req-at-1", "uuid-at-1"),
        ])
        buckets, stats, files, _ = backfill_tokens.scan_transcripts(
            main_dir, prefix="POLY", roster=set(), repo_root=helpers.make_empty_tmp_dir(self),
            cutoff="2026-09-24T00:00:00Z",
        )
        bucket = buckets.get(("POLY-7", "team-lead", "claude-sonnet-5"))
        self.assertIsNotNone(bucket, buckets.keys())
        self.assertEqual(
            bucket["records"], 1,
            f"a record at exactly the cutoff must be excluded (`>=`, not `>`) -- one second earlier must still be kept -- got {bucket!r}",
        )
        self.assertEqual(stats.get("after_cutoff"), 1, stats)

    def test_fractional_seconds_straddling_the_cutoff(self):
        """POLY-59 gate-1 ruling §3: the sibling test above only covers
        whole-second stamps. A transcript record's own `timestamp`
        commonly carries milliseconds; `_truncate_fractional_seconds`
        must strip that fraction before the `>=` compare or the straddle
        goes the wrong way -- a bare string compare puts `.` before `Z`,
        so `"...59.999Z" < "...00Z"` even though 23:59:59.999 is one
        millisecond BEFORE 00:00:00, not after. Measured (ruling): the
        truncated compare gives False/True (kept/excluded, correct); an
        identity (untruncated) compare gives False/False (both wrongly
        kept)."""
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "-fake-slug"
        _write_jsonl(main_dir / "lead-session.jsonl", [
            _assistant_usage_record("feature/POLY-7-x", "2026-09-23T23:59:59.999Z", "req-before-1", "uuid-before-1"),
            _assistant_usage_record("feature/POLY-7-x", "2026-09-24T00:00:00.326Z", "req-at-1", "uuid-at-1"),
        ])
        buckets, stats, files, _ = backfill_tokens.scan_transcripts(
            main_dir, prefix="POLY", roster=set(), repo_root=helpers.make_empty_tmp_dir(self),
            cutoff="2026-09-24T00:00:00Z",
        )
        bucket = buckets.get(("POLY-7", "team-lead", "claude-sonnet-5"))
        self.assertIsNotNone(bucket, buckets.keys())
        self.assertEqual(
            bucket["records"], 1,
            f"the pre-cutoff record (23:59:59.999, one ms before) must be kept -- got {bucket!r}",
        )
        self.assertEqual(
            stats.get("after_cutoff"), 1,
            f"the post-cutoff record (00:00:00.326) must be excluded -- got {stats!r}",
        )

    def test_no_otel_lines_means_no_cutoff(self):
        tmp = helpers.make_empty_tmp_dir(self)
        out_path = tmp / "token-usage.jsonl"  # never created -- no otel lines at all
        cutoff = backfill_tokens._otel_cutoff(out_path)
        self.assertIsNone(cutoff, f"no otel lines must mean no cutoff at all, never `now`/epoch -- got {cutoff!r}")

    def test_generated_is_stamped_to_cutoff(self):
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "-fake-slug"
        out_path = tmp / "token-usage.jsonl"
        _write_otel_lines(out_path, [{"window_start": "2026-09-24", "generated": "2026-09-24T06:00:00Z"}])
        _write_jsonl(main_dir / "lead-session.jsonl", [
            _assistant_usage_record("feature/POLY-7-x", "2026-09-23T00:00:00Z", "req-lead-1", "uuid-lead-1"),
        ])
        result = run_backfill_in_process([
            "--transcripts-dir", str(main_dir), "--out-file", str(out_path),
        ])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        backfill_lines = [l for l in read_jsonl(out_path) if l["source"] == "transcript-backfill"]
        self.assertTrue(backfill_lines, "the golden POLY-7 record must still produce a backfill line")
        for line in backfill_lines:
            self.assertEqual(
                line["generated"], "2026-09-24T00:00:00Z",
                f"when a cutoff applies, every line's generated must be stamped to the cutoff, never `now` -- got {line!r}",
            )

    def test_dry_run_reports_cutoff_and_excluded_count(self):
        tmp = helpers.make_empty_tmp_dir(self)
        main_dir = tmp / "projects" / "-fake-slug"
        out_path = tmp / "token-usage.jsonl"
        _write_otel_lines(out_path, [{"window_start": "2026-09-24", "generated": "2026-09-24T06:00:00Z"}])
        _write_jsonl(main_dir / "lead-session.jsonl", [
            _assistant_usage_record("feature/POLY-7-x", "2026-09-23T00:00:00Z", "req-before-1", "uuid-before-1"),
            _assistant_usage_record("feature/POLY-7-x", "2026-09-24T00:00:00Z", "req-at-1", "uuid-at-1"),
            _assistant_usage_record("feature/POLY-7-x", "2026-09-25T00:00:00Z", "req-after-1", "uuid-after-1"),
        ])
        result = run_backfill_in_process([
            "--transcripts-dir", str(main_dir), "--out-file", str(out_path), "--dry-run",
        ])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn(
            "otel cutoff: 2026-09-24T00:00:00Z (2 record(s) at/after it excluded)", result.stdout,
            f"--dry-run must report the cutoff and the excluded count exactly like a real write would -- got stdout={result.stdout!r}",
        )

    def test_write_refuses_when_otel_precedes_scan_cutoff(self):
        tmp = helpers.make_empty_tmp_dir(self)
        out_path = tmp / "token-usage.jsonl"
        _write_otel_lines(out_path, [{"window_start": "2026-09-24", "generated": "2026-09-24T06:00:00Z"}])
        scan_cutoff = backfill_tokens._otel_cutoff(out_path)
        self.assertEqual(scan_cutoff, "2026-09-24T00:00:00Z", scan_cutoff)

        # Simulate the race: an otel flush lands an EARLIER window between
        # this scan and merge_and_write's own locked re-read.
        _write_otel_lines(out_path, [
            {"window_start": "2026-09-24", "generated": "2026-09-24T06:00:00Z"},
            {"window_start": "2026-09-01", "generated": "2026-09-24T07:00:00Z"},
        ])

        with self.assertRaises(
            backfill_tokens.BackfillError,
            msg="a re-derived cutoff EARLIER than the scan's own cutoff must refuse the write, not merge past it",
        ):
            backfill_tokens.merge_and_write(out_path, [], scan_cutoff=scan_cutoff)

        after_lines = read_jsonl(out_path)
        self.assertEqual(
            len(after_lines), 2,
            f"a refused write must leave the file exactly as the simulated race left it -- got {after_lines!r}",
        )


class RetiredRosterNamesTests(unittest.TestCase):
    # POLY-319: a role whose agent file was deleted still names old transcripts' records.

    def _repo(self, retired=None) -> Path:
        import tempfile
        root = Path(tempfile.mkdtemp(prefix="poly319-roster-"))
        self.addCleanup(__import__("shutil").rmtree, root, ignore_errors=True)
        agents = root / ".claude" / "agents"
        agents.mkdir(parents=True)
        (agents / "qa-engineer.md").write_text("---\nname: qa-engineer\n---\n")
        if retired is not None:
            (agents / "retired-roles.txt").write_text(retired)
        return root

    def test_a_retired_role_is_still_a_roster_name(self):
        roster = backfill_tokens._roster_names(self._repo("# roles whose agent file is gone\nimplementation-lead\n\n  old-role  # gone in 2026\n"))
        self.assertEqual(roster, {"qa-engineer", "implementation-lead", "old-role"}, "retired role in roster")
        self.assertEqual(backfill_tokens._normalize_role("implementation-lead-213", roster), "implementation-lead", "suffixed retired name")

    def test_without_the_list_only_the_agent_files_count(self):
        # the control: the same name is unmapped when nothing lists it
        roster = backfill_tokens._roster_names(self._repo())
        self.assertEqual(roster, {"qa-engineer"})
        self.assertNotEqual(backfill_tokens._normalize_role("implementation-lead-213", roster), "implementation-lead")

    def test_the_repository_lists_the_role_this_project_retired(self):
        repo_root = Path(__file__).resolve().parents[3]
        self.assertIn("implementation-lead", backfill_tokens._roster_names(repo_root), "the project's retired role")


if __name__ == "__main__":
    unittest.main()
