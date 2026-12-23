"""コミット対象と公開対象に対するローカルの安全確認。"""

import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

UI_SUFFIXES = (".tsx", ".jsx", ".css", ".html", ".webmanifest", ".svg", ".png", ".ico", ".ttf", ".woff", ".woff2")
UI_PREFIXES = ("src/components/", "public/fonts/", "tailwind.config.", "postcss.config.", "vite.config.", "app.config.")


def git(*args):
    """作業中のインデックスを使ってGitの出力を取得する。"""
    return subprocess.check_output(["git", *args], text=True).rstrip("\n")


def require_approval(action, revision):
    """別の変更や別の操作に以前の承認を流用させない。"""
    key = f"TOKUTAN_APPROVED_{action}"
    if os.environ.get(key) != revision:
        sys.exit(f"{action} を停止しました。利用者が明示的に許可した場合のみ、今回の操作に {key}={revision} を指定してください。")


def check_commit():
    """未ステージのファイルで不具合が隠れないよう、インデックスの写しで検証する。"""
    paths = git("diff", "--cached", "--name-only", "--no-renames", "-z").split("\0")
    ui_changed = any(p.endswith(UI_SUFFIXES) or p.startswith(UI_PREFIXES) for p in paths)
    if ui_changed:
        require_approval("UI", git("write-tree"))
    check_staged(compare=ui_changed)


def check_staged(compare):
    """ステージ済みの内容を検証し、必要に応じてHEADの表示と比較する。"""
    with TemporaryDirectory(prefix="tokutan-") as tmp:
        subprocess.run(["git", "checkout-index", "--all", f"--prefix={tmp}/"], check=True)
        modules = Path.cwd() / "node_modules"
        Path(tmp, "node_modules").symlink_to(modules, target_is_directory=True)
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        subprocess.run(["npm", "run", "verify"], cwd=tmp, env=env, check=True)
        if compare:
            compare_builds(Path(tmp), modules, env)


def compare_builds(staged, modules, env):
    """HEADとステージ済みの内容を同じ依存関係でビルドして比較する。"""
    head_exists = subprocess.run(["git", "rev-parse", "--verify", "-q", "HEAD"], stdout=subprocess.DEVNULL)
    if head_exists.returncode == 1:
        print("初回コミットのため、比較対象となるHEADがありません。")
        return
    head_exists.check_returncode()
    with TemporaryDirectory(prefix="tokutan-head-") as head, TemporaryDirectory(prefix="tokutan-index-") as index:
        # git archiveでは属性設定により一部のファイルが変更・除外されるため、別のインデックスを使う。
        git_env = os.environ | {"GIT_INDEX_FILE": str(Path(index, "index"))}
        subprocess.run(["git", "read-tree", "HEAD"], env=git_env, check=True)
        subprocess.run(["git", "checkout-index", "--all", f"--prefix={head}/"], env=git_env, check=True)
        Path(head, "node_modules").symlink_to(modules, target_is_directory=True)
        for tree in (Path(head), staged):
            subprocess.run(["npm", "run", "build"], cwd=tree, env=env, check=True)
        subprocess.run(["node", "tests/compare-ui.ts", str(Path(head, ".output/public")),
                        str(staged / ".output/public")], cwd=staged, env=env, check=True)


def check_ui():
    """コミットの承認とは独立してステージ済みの表示を確認する。"""
    check_staged(compare=True)


def check_push():
    """承認したHEADだけを、削除や履歴の上書きなしで送信する。"""
    head = git("rev-parse", "HEAD")
    require_approval("PUSH", head)
    for line in sys.stdin:
        _, local, _, remote = line.split()
        if local != head:
            sys.exit("承認したHEAD以外の更新や削除はできません。")
        if remote != "0" * len(head):
            subprocess.run(["git", "merge-base", "--is-ancestor", remote, local], check=True)


def check_deploy():
    """未コミットの変更を本番に含めない。"""
    require_approval("DEPLOY", git("rev-parse", "HEAD"))
    if git("status", "--porcelain"):
        sys.exit("作業ツリーに変更があるため公開できません。")


if __name__ == "__main__":
    {"commit": check_commit, "compare-ui": check_ui, "push": check_push, "deploy": check_deploy}[sys.argv[1]]()
