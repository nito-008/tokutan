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
                    if not k.startswith(("GIT_", "TOKUTAN_APPROVED_", "TOKUTAN_UI_SCOPE"))}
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
            "scripts": {"verify": "test -f pass", "build": "node tests/build.cjs"}
        }))
        (self.repo / "pass").touch()
        (self.repo / "node_modules").mkdir()
        (self.repo / "visual.txt").write_text("initial")
        (self.repo / "default.css").touch()
        tests = self.repo / "tests"
        tests.mkdir()
        (tests / "build.cjs").write_text("""
const fs = require('node:fs');
fs.mkdirSync('.output/public', {recursive: true});
fs.copyFileSync('visual.txt', '.output/public/visual.txt');
fs.writeFileSync('.output/public/modules.txt', fs.realpathSync('node_modules'));
""")
        (tests / "compare-ui.ts").write_text("""
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const [head, stage] = process.argv.slice(2);
assert(path.isAbsolute(head) && path.isAbsolute(stage));
const headRoot = path.resolve(head, '../..');
const stageRoot = path.resolve(stage, '../..');
assert.equal(process.cwd(), stageRoot);
assert.notEqual(headRoot, stageRoot);
assert(!headRoot.startsWith(stageRoot + path.sep));
assert(!stageRoot.startsWith(headRoot + path.sep));
const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');
assert.equal(read(head, 'modules.txt'), read(stage, 'modules.txt'));
assert.equal(read(head, 'visual.txt'), 'initial');
assert.notEqual(read(stage, 'visual.txt'), 'unstaged');
if (process.env.TOKUTAN_UI_SCOPE) {
  assert.equal(read(stage, 'visual.txt'), process.env.TOKUTAN_UI_SCOPE);
}
if (read(stage, 'visual.txt') === 'broken') throw new Error('UI comparison failed');
""")
        self.git("add", ".")
        self.git("commit", "-qm", "initial", TOKUTAN_APPROVED_UI=self.git("write-tree"))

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

    def test_ui_comparison_builds_head_and_stage(self):
        (self.repo / "tailwind.config.js").touch()
        visual = self.repo / "visual.txt"
        visual.write_text("staged")
        self.git("add", "tailwind.config.js", "visual.txt")
        approval = self.git("write-tree")
        visual.write_text("unstaged")
        (self.repo / "tests/compare-ui.ts").write_text("throw new Error('unstaged');")
        self.assertIn("TOKUTAN_APPROVED_UI", self.git("commit", "-qm", "ui", ok=False))
        self.git("commit", "-qm", "ui", TOKUTAN_APPROVED_UI=approval, TOKUTAN_UI_SCOPE="staged")

    def test_ui_comparison_failure_prevents_approved_commit(self):
        (self.repo / "example.tsx").touch()
        (self.repo / "visual.txt").write_text("broken")
        self.git("add", "example.tsx", "visual.txt")
        head = self.git("rev-parse", "HEAD")
        self.assertIn("UI comparison failed", self.git("commit", "-qm", "ui", ok=False,
                                                       TOKUTAN_APPROVED_UI=self.git("write-tree")))
        self.assertEqual(self.git("rev-parse", "HEAD"), head)

    def test_compare_ui_can_run_without_commit_approval(self):
        (self.repo / "visual.txt").write_text("broken")
        self.git("add", "visual.txt")
        head = self.git("rev-parse", "HEAD")
        result = subprocess.run(["python3", "scripts/guard.py", "compare-ui"], cwd=self.repo,
                                env=self.env, capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("UI comparison failed", result.stderr)
        self.assertEqual(self.git("rev-parse", "HEAD"), head)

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
        """承認した更新に別コミットや削除を続けても送信全体を拒否する。"""
        previous = self.git("rev-parse", "HEAD")
        self.git("commit", "--allow-empty", "-qm", "next")
        head = self.git("rev-parse", "HEAD")
        zero = "0" * len(head)
        approved = f"HEAD {head} refs/heads/main {zero}\n"
        extra = f"refs/heads/other {previous} refs/heads/other {zero}\n"
        deletion = f"(delete) {zero} refs/heads/other {previous}\n"
        for updates in [approved, deletion, approved + extra, approved + deletion]:
            with self.subTest(updates=updates):
                result = subprocess.run([str(self.repo / ".husky/pre-push")], cwd=self.repo,
                                        env=self.env | {"TOKUTAN_APPROVED_PUSH": head},
                                        capture_output=True, text=True, input=updates)
                self.assertEqual(result.returncode == 0, updates == approved, result.stderr)
