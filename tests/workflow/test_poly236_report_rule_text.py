"""POLY-236 ruling (process/cairn/reviews/POLY-236/ruling.md): a teammate's
closing text IS its report to the lead, the lead takes fewer steps, and a
helper does the routine work.

Quoted text is held word for word; the old rule's phrases must be gone from
every tracked instruction.
"""
from __future__ import annotations

import re
import subprocess
import unittest

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
AGENTS_DIR = ROOT / ".claude" / "agents"

FIRST_BULLET = (
    "- **Your closing text IS your report to the lead.** When your turn ends, its last text reaches "
    "the lead whole, as an idle notification. Write the report there and send the lead no "
    "`SendMessage` with the same news, before or after. At most 8 lines and 1,200 characters, sha "
    "first: what landed, paths changed, what is broken or was not run, and one bubble-up only if it "
    "changes a decision. A turn that ends only to wait closes with one line naming what you wait for."
)

REPORT_BULLETS = "\n".join([
    FIRST_BULLET,
    "- **`SendMessage` to the lead is for news that cannot wait for the end of your turn**: a failing "
    "check, a security finding, or a refused command, while you go on working. If you cannot go on, "
    "end the turn with the question as your closing text. One exception: at shutdown, send the memory "
    "line as a message, because an approved shutdown ends your process.",
    "- **Settle it with the teammate who owns it.** Questions about names, seams, paths, counts and "
    "test data go to that teammate by `SendMessage`, and the lead does not get a copy. The lead hears "
    "three things: done, blocked, or a decision that belongs to the lead or the Principal. Never "
    "settle between yourselves a change of scope, a crossed ruling, an accepted risk, or a "
    "permission: those go to the lead.",
])

LEAD_IDLE_BULLET = (
    "- **An idle notification is the report.** Read it as one. A direct message is something that "
    "could not wait. If a teammate sends both with the same news, remind it once; on the second "
    "time, tell the Principal."
)

LEAD_BUDGET_BULLETS = "\n".join([
    "- Each step re-reads your whole conversation, on the most expensive model. Fewer steps matter "
    "more than shorter ones: one command that answers the whole question, and no look at a result "
    "that changes nothing.",
    "- Routine reading goes to `loop-helper`: CI watching, long logs, tracker text, teardown lists. "
    "Keep for yourself the merge, staging reads, the Principal's decisions, and the final check "
    "against the tree.",
    "- ux-designer checks screenshots. Open one yourself only when the Principal needs your view of it.",
    "- A notice with nothing new gets no tool call and no status line to the Principal.",
])

OLD_RULE = [
    r"500 characters of closing text",
    r"never more than 500",
    r"closing-text rule",
    r"reaches no one",
    r"idle notification is not a report",
    r"last text of your turn is not a report",
    r"Address reports to the `teammate_id`",
    r"Your communication primitive is",
    r"team-lead with `SendMessage`",
    r"`SendMessage` the lead\b",
    r"`SendMessage` to the team-lead",
    r"Delivery is a message",
    r"completion via `SendMessage` to the lead",
    r"Report EXACTLY ONCE\*\* via `SendMessage`",
    r"One report per turn, sha-first, ≤ 8 lines; the turn ends on the report",
]


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def agent_files():
    return sorted(AGENTS_DIR.glob("*.md"))


class ReportingSectionTests(unittest.TestCase):
    def test_every_agent_file_opens_reporting_with_the_three_bullets(self):
        wrong = []
        for path in agent_files():
            m = re.search(r"^## Reporting[^\n]*\n\n(.*?)(?=^## |\Z)", path.read_text(encoding="utf-8"), re.M | re.S)
            if m is None or not m.group(1).startswith(REPORT_BULLETS + "\n"):
                wrong.append(path.name)
        self.assertEqual(wrong, [])


class OldRuleIsGoneTests(unittest.TestCase):
    def test_no_tracked_instruction_holds_the_old_rule(self):
        files = subprocess.run(
            ["git", "ls-files", ".claude", "process/WORKFLOW.md", "CLAUDE.md"],
            cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
        self.assertIn("CLAUDE.md", files)
        hits = [f"{rel}: {pat}" for rel in files for pat in OLD_RULE
                if re.search(pat, read(rel), re.I)]
        self.assertEqual(hits, [])


class LeadTextTests(unittest.TestCase):
    def test_spawn_brief_quotes_the_first_bullet(self):
        self.assertIn(FIRST_BULLET[2:], read(".claude/roles/team-lead.md"))

    def test_lead_reads_an_idle_notification_as_the_report(self):
        self.assertIn(LEAD_IDLE_BULLET, read(".claude/roles/team-lead.md"))

    def test_lead_has_the_context_budget_section(self):
        self.assertIn("## Your context is the budget\n\n" + LEAD_BUDGET_BULLETS, read(".claude/roles/team-lead.md"))

    def test_workflow_says_when_a_teammate_messages_the_lead(self):
        text = read("process/WORKFLOW.md")
        self.assertIn("closing text is its report to the lead", text)
        self.assertIn("news that cannot wait for the end of the turn", text)
        self.assertIn("done, blocked, or a decision", text)


class LoopHelperTests(unittest.TestCase):
    def test_model_effort_and_limits_are_in_the_agent_file(self):
        text = read(".claude/agents/loop-helper.md")
        self.assertRegex(text, r"(?m)^name: loop-helper$")
        self.assertRegex(text, r"(?m)^model: sonnet$")
        self.assertRegex(text, r"(?m)^effort: medium$")
        for limit in ("merges, opens or closes a PR", "pushes to `main`", "pushes a tag",
                      "approves or rules on anything", "accepts a risk", "reaches staging or any server",
                      "uses a key", "edits settings, hooks or another agent's memory",
                      "removes a worktree or a branch", "speaks for the Principal",
                      "ticks no criterion on its own judgement"):
            self.assertIn(limit, text)

    def test_workflow_states_the_role_model_and_limits(self):
        text = read("process/WORKFLOW.md")
        self.assertRegex(text, r"(?m)^\| `loop-helper` \| `sonnet` \| `medium` \|")
        section = re.search(r"^## Loop helper\n(.*?)(?=^## )", text, re.M | re.S)
        self.assertIsNotNone(section)
        for limit in ("never merges", "pushes a tag", "accepts a risk", "any server",
                      "removes a worktree", "speaks for the Principal", "`process/**`"):
            self.assertIn(limit, section.group(1))


if __name__ == "__main__":
    unittest.main()
