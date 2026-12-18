"""Codex の変更を伴うターンで、作業分担を一度だけ促す。"""

import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


REMINDER = (
    "親エージェントは実装・調査を原則サブエージェントと分担してください。"
    "作業範囲を分け、独立した検証も活用してください。"
    "ユーザーが分担を望まない場合、簡単な応答や利用できない場合は除きます。"
)


def snapshot():
    """作業ツリーの変更とコミットを検出し、パスやファイルの中身は保存しない。"""
    status = subprocess.check_output([
        "git", "--no-optional-locks", "status", "--porcelain=v2", "--branch",
        "--no-renames", "-z", "--untracked-files=all",
    ])
    digest = hashlib.sha256()
    # 同じ未ステージのファイルを続けて編集しても status の表示は変化しない。
    for entry in status.split(b"\0"):
        if entry.startswith(b"# ") and not entry.startswith(b"# branch.oid "):
            continue
        digest.update(entry + b"\0")
        if entry.startswith((b"1 ", b"? ")):
            path = Path(os.fsdecode(entry.split(b" ", 8 if entry.startswith(b"1 ") else 1)[-1]))
            try:
                stat = path.lstat()
            except FileNotFoundError:
                continue
            digest.update(f"{stat.st_size}/{stat.st_mtime_ns}".encode())
    return digest.hexdigest()


def respond(event):
    """プロンプト本文や会話履歴を参照せず、同じ親セッション・ターンの起動のみ数える。"""
    kind = event["hook_event_name"]
    key = [str(Path.cwd()), event.get("session_id"), event.get("turn_id")]
    if not all(key):
        return {}
    folder = Path(tempfile.gettempdir()) / f"tokutan-delegation-{os.getuid()}"
    folder.mkdir(mode=0o700, exist_ok=True)
    if folder.is_symlink() or folder.stat().st_uid != os.getuid() or folder.stat().st_mode & 0o077:
        raise PermissionError("非公開の作業用ディレクトリが必要です")
    state = folder / hashlib.sha256(json.dumps(key).encode()).hexdigest()
    if kind == "UserPromptSubmit":
        if not state.exists():
            state.write_text(snapshot())
        return {"hookSpecificOutput": {"hookEventName": kind, "additionalContext": REMINDER}}
    if kind == "SubagentStart" and event.get("agent_id"):
        state.write_text("started")
    if kind == "Stop" and state.exists():
        before = state.read_text()
        state.unlink()
        if not event.get("stop_hook_active") and before != "started" and before != snapshot():
            return {
                "decision": "block",
                "reason": "このターンに変更があり、サブエージェントの起動記録がありません。"
                          "独立した確認を依頼してください。例外に当たる場合はそのまま完了できます。",
            }
    return {}


if __name__ == "__main__":
    os.chdir(Path(__file__).resolve().parents[1])
    print(json.dumps(respond(json.load(sys.stdin)), ensure_ascii=False))
