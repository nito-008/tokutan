"""ローカルのGitフックは一時リポジトリだけでテストする。"""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class GuardTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = Path(tmp.name)
        self.env = {k: v for k, v in os.environ.items()
                    if not k.startswith(("GIT_", "TOKUTAN_APPROVED_"))}
        self.git("init", "-q")
        self.git("config", "user.name", "Test")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "core.hooksPath", ".husky")
        (self.repo / "scripts").mkdir()
        shutil.copy(ROOT / "scripts/guard.py", self.repo / "scripts")
        for name in ("pre-commit", "pre-push"):
            hook = self.repo / ".husky" / name
            hook.parent.mkdir(exist_ok=True)
            hook.write_text("#!/bin/sh\n" + (ROOT / ".husky" / name).read_text())
            hook.chmod(0o755)
        (self.repo / "package.json").write_text(json.dumps({
            "scripts": {"verify": "test -f pass"}
        }))
        (self.repo / "pass").touch()
        self.git("add", ".")
        self.git("commit", "-qm", "initial")

    def git(self, *args, ok=True, **extra):
        """失敗するときも終了コードと理由を検証できるようにする。"""
        result = subprocess.run(["git", *args], cwd=self.repo, env=self.env | extra,
                                text=True, capture_output=True)
        self.assertEqual(result.returncode == 0, ok, result.stderr)
        return (result.stdout + result.stderr).strip()

    def test_only_staged_tree_is_verified(self):
        self.git("rm", "-q", "pass")
        (self.repo / "pass").touch()
        self.git("commit", "-qm", "broken", ok=False)

    def test_ui_approval_is_bound_to_the_exact_tree(self):
        path = self.repo / "example.tsx"
        path.write_text("first")
        self.git("add", "example.tsx")
        approval = self.git("write-tree")
        self.assertIn("TOKUTAN_APPROVED_UI", self.git("commit", "-qm", "ui", ok=False))
        path.write_text("second")
        self.git("add", "example.tsx")
        self.git("commit", "-qm", "ui", ok=False, TOKUTAN_APPROVED_UI=approval)
        self.git("commit", "-qm", "ui", TOKUTAN_APPROVED_UI=self.git("write-tree"))

    def test_publish_requires_separate_approval(self):
        head = self.git("rev-parse", "HEAD")
        push = (self.repo / ".husky/pre-push")
        for command, expected in [
            ([str(push)], "TOKUTAN_APPROVED_PUSH"),
            (["python3", "scripts/guard.py", "deploy"], "TOKUTAN_APPROVED_DEPLOY"),
        ]:
            result = subprocess.run(command, cwd=self.repo, env=self.env | {"TOKUTAN_APPROVED_UI": head},
                                    capture_output=True, text=True, input="")
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(expected, result.stderr)

    def test_no_extra_ref_or_deletion(self):
        head = self.git("rev-parse", "HEAD")
        zero = "0" * len(head)
        for local in [head, zero]:
            result = subprocess.run([str(self.repo / ".husky/pre-push")], cwd=self.repo,
                                    env=self.env | {"TOKUTAN_APPROVED_PUSH": head},
                                    capture_output=True, text=True,
                                    input=f"HEAD {local} refs/heads/main {zero}\n")
            self.assertEqual(result.returncode == 0, local == head, result.stderr)
