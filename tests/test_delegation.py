"""Codex の分担確認が実際の Git 作業ツリーで発火する条件を検証する。"""

import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest


class DelegationTest(unittest.TestCase):
    def setUp(self):
        """他のセッションの作業ツリーや index は使わない。"""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.repo = Path(folder.name) / "repo"
        self.scratch = Path(folder.name) / "scratch"
        self.scratch.mkdir()
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env["TMPDIR"] = str(self.scratch)
        subprocess.run(["git", "init", "-q", str(self.repo)], check=True, env=self.env)
        root = Path(__file__).resolve().parents[1]
        (self.repo / "scripts").mkdir()
        shutil.copy(root / "scripts/delegation.py", self.repo / "scripts")
        self.hooks = json.loads((root / ".codex/hooks.json").read_text())["hooks"]

    def hook(self, kind, **extra):
        """実際の設定のコマンドをサブディレクトリから呼んで返答を読む。"""
        event = dict(hook_event_name=kind, session_id="parent", turn_id="t1")
        result = subprocess.run(
            self.hooks[kind][0]["hooks"][0]["command"], shell=True, cwd=self.repo / "scripts",
            input=json.dumps(event | extra), capture_output=True, text=True,
            env=self.env, check=True,
        )
        return json.loads(result.stdout)

    def test_read_only_and_privacy(self):
        reply = self.hook("UserPromptSubmit", prompt="PRIVATE", transcript_path="UNREADABLE")
        context = reply["hookSpecificOutput"]["additionalContext"]
        for term in ("並列", "軽量モデル", "画像入力対応モデル", "推論力", "既定値を継承", "npm run verify"):
            self.assertIn(term, context)
        states = [entry for entry in self.scratch.rglob("*") if entry.is_file()]
        self.assertEqual(len(states), 1)
        self.assertRegex(states[0].read_text(), r"^[0-9a-f]{64}$")
        self.assertEqual(self.hook("Stop", last_assistant_message="PRIVATE"), {})

    def test_delegation_survives_steering(self):
        self.hook("UserPromptSubmit")
        self.hook("SubagentStart", agent_id="child", turn_id="child-t1")
        self.hook("PostToolUse", tool_name="spawn_agent", tool_input={"message": "PRIVATE"})
        self.hook("UserPromptSubmit")
        (self.repo / "file").write_text("x")
        self.assertEqual(self.hook("Stop"), {})

    def test_followup_counts_as_delegation(self):
        matcher = self.hooks["PostToolUse"][0]["matcher"]
        for tool in ("spawn_agent", "followup_task"):
            self.assertIsNotNone(re.search(matcher, tool))
        self.assertIsNone(re.search(matcher, "send_message"))
        self.hook("UserPromptSubmit")
        self.hook("PostToolUse", tool_name="followup_task", tool_input={"target": "child"})
        (self.repo / "file").write_text("x")
        self.assertEqual(self.hook("Stop"), {})

    def test_child_context_and_events_do_not_count_as_parent_delegation(self):
        self.hook("UserPromptSubmit")
        start = self.hook("SubagentStart", agent_id="child", turn_id="child-t1")
        prompt = self.hook("UserPromptSubmit", agent_id="child", turn_id="child-t1")
        self.assertIn("再委譲はしない", start["hookSpecificOutput"]["additionalContext"])
        self.assertEqual(start["hookSpecificOutput"]["additionalContext"], prompt["hookSpecificOutput"]["additionalContext"])
        self.assertEqual(len([entry for entry in self.scratch.rglob("*") if entry.is_file()]), 1)
        self.hook("PostToolUse", tool_name="spawn_agent", agent_id="child")
        self.hook("PostToolUse", tool_name="send_message")
        (self.repo / "file").write_text("x")
        self.assertEqual(self.hook("Stop")["decision"], "block")

    def test_other_turn_or_session_does_not_count(self):
        (self.repo / "file").write_text("x")
        self.hook("UserPromptSubmit")
        self.hook("PostToolUse", tool_name="spawn_agent", turn_id="t2")
        self.hook("PostToolUse", tool_name="spawn_agent", session_id="another")
        (self.repo / "file").write_text("another change")
        self.assertEqual(self.hook("Stop")["decision"], "block")
        self.assertEqual(self.hook("Stop"), {})

    def test_clean_tree_after_commit_still_requires_delegation(self):
        self.hook("UserPromptSubmit")
        (self.repo / "file").write_text("x")
        subprocess.run(["git", "add", "file"], cwd=self.repo, env=self.env, check=True)
        subprocess.run([
            "git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid",
            "-c", "commit.gpgSign=false", "commit", "-qm", "fixture",
        ], cwd=self.repo, env=self.env, check=True)
        self.assertEqual(self.hook("Stop")["decision"], "block")

    def test_continuation_is_never_blocked(self):
        self.hook("UserPromptSubmit")
        (self.repo / "new").touch()
        self.assertEqual(self.hook("Stop", stop_hook_active=True), {})
        self.assertEqual(self.hook("Stop"), {})

    def test_interruption_discards_baseline(self):
        self.hook("UserPromptSubmit")
        self.assertEqual(self.hook("Interrupt"), {})
        (self.repo / "file").write_text("x")
        self.assertEqual(self.hook("Stop"), {})

    def test_existing_work_is_not_a_change_in_this_turn(self):
        (self.repo / "file").write_text("x")
        self.hook("UserPromptSubmit")
        self.assertEqual(self.hook("Stop"), {})

    def test_missing_turn_id_keeps_guidance_without_tracking(self):
        reply = self.hook("UserPromptSubmit", turn_id=None)
        self.assertIn("オーケストレーター", reply["hookSpecificOutput"]["additionalContext"])
        (self.repo / "new").touch()
        self.assertEqual(self.hook("Stop", turn_id=None), {})
        self.assertEqual(list(self.scratch.iterdir()), [])

    def test_plan_mode_keeps_guidance_without_tracking(self):
        reply = self.hook("UserPromptSubmit", permission_mode="plan")
        self.assertIn("hookSpecificOutput", reply)
        self.assertEqual(list(self.scratch.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
