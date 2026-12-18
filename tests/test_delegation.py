"""Codex の分担確認が実際の Git 作業ツリーで発火する条件を検証する。"""

import json
import os
from pathlib import Path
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
        reply = self.hook("UserPromptSubmit", prompt="PRIVATE")
        self.assertIn("サブエージェント", reply["hookSpecificOutput"]["additionalContext"])
        for entry in self.scratch.rglob("*"):
            if entry.is_file():
                self.assertNotIn("PRIVATE", entry.read_text())
        self.assertEqual(self.hook("Stop"), {})

    def test_delegation_survives_steering(self):
        self.hook("UserPromptSubmit")
        self.hook("SubagentStart", agent_id="child")
        self.hook("UserPromptSubmit")
        (self.repo / "file").write_text("x")
        self.assertEqual(self.hook("Stop"), {})

    def test_other_turn_or_session_does_not_count(self):
        (self.repo / "file").write_text("x")
        self.hook("UserPromptSubmit")
        self.hook("SubagentStart", agent_id="child", turn_id="t2")
        self.hook("SubagentStart", agent_id="child", session_id="another")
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


if __name__ == "__main__":
    unittest.main()
