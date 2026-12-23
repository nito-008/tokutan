"""Codex の作業分担を案内し、親ターンでの委譲を確認する。"""

import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


PARENT_CONTEXT = """親エージェントはオーケストレーターとして、実装と調査を原則サブエージェントに分担してください。ユーザーの指示を優先し、単純な応答や委譲ツールを使えない場合は親が担当します。

1. 作業を始める前に、調査・実装・独立した検証のうち必要な担当を決めてください。編集範囲の重ならない作業を並列に進め、依存する作業は前の結果を受けて開始してください。
2. 起動前に、そのセッションのモデル一覧や起動ツールの説明で利用可能なモデルと推論設定を確認してください。限定的な調査・定型作業には軽量モデル、通常の実装にはコーディングに適した高速モデル、画像や画面の評価には画像入力対応モデル、複雑な設計・原因調査には推論力の高いモデルを選んでください。ユーザーのモデル指定を優先し、候補や指定方法を確認できなければモデル引数を省略して既定値を継承してください。
3. 各担当には目的、編集可能なファイルまたは読み取り専用の範囲、制約、成果物、検証方法を渡してください。
4. 親は必要な結果が揃うまで待ち、独立した検証結果と実際の差分を照合してください。結果を統合し、変更のあるタスクは npm run fix、npm run typecheck、npm run verify まで実施してください。
5. 修正前に原因と変更範囲、維持する挙動を各担当に伝えてください。個別例に合わせた対処は禁止です。再発防止は共通の仕組みで行い、変更前後を比較してください。表示差分を見てから一括許可せず、依頼外の変更を発生源で直してください。"""

SUBAGENT_CONTEXT = (
    "親エージェントから割り当てられた範囲と権限で作業し、再委譲はしないでください。"
    "個別例に合わせた対処は禁止です。根本原因を共通の仕組みで解消し、依頼外の挙動・表示を維持してください。"
    "結果、変更したファイル、検証結果、未解決事項を親に報告してください。"
)

DELEGATION_TOOLS = {"spawn_agent", "followup_task"}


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


def turn_state_path(event):
    """セッションとターンをハッシュ化し、非公開の一時ファイルのパスを返す。"""
    key = [str(Path.cwd()), event.get("session_id"), event.get("turn_id")]
    if not all(key):
        return None
    folder = Path(tempfile.gettempdir()) / f"tokutan-delegation-{os.getuid()}"
    folder.mkdir(mode=0o700, exist_ok=True)
    stat = folder.lstat()
    if not folder.is_dir() or folder.is_symlink() or stat.st_uid != os.getuid() or stat.st_mode & 0o077:
        raise PermissionError("非公開の作業用ディレクトリが必要です")
    return folder / hashlib.sha256(json.dumps(key).encode()).hexdigest()


def track_parent_turn(kind, event):
    """親ターンの変更と委譲を照合し、必要な場合だけ完了前の確認を返す。"""
    state = turn_state_path(event)
    if state is None:
        return {}
    if kind == "UserPromptSubmit":
        if not state.exists():
            before = snapshot()
            with state.open("x", encoding="utf-8") as baseline:
                baseline.write(before)
    elif kind == "PostToolUse" and event.get("tool_name") in DELEGATION_TOOLS:
        # SubagentStart の turn_id は子のものなので、親のツール成功イベントを使う。
        with state.open("r+", encoding="utf-8") as baseline:
            baseline.write("delegated")
            baseline.truncate()
    elif kind == "Interrupt" or event.get("stop_hook_active"):
        state.unlink(missing_ok=True)
    elif kind == "Stop":
        before = state.read_text(encoding="utf-8")
        state.unlink()
        if before != "delegated" and before != snapshot():
            return {
                "decision": "block",
                "reason": "このターンに作業ツリーまたはコミットの変更があり、親からの委譲を確認できませんでした。"
                          "分担できる作業があれば、適切なモデルのサブエージェントに独立した確認を依頼し、結果を照合してください。"
                          "ユーザーの指示やツールの可用性により分担できない場合は、そのまま完了してください。",
            }
    return {}


def respond(event):
    """会話本文にアクセスせず、親と子それぞれに必要なフック応答を返す。"""
    kind = event.get("hook_event_name")
    if kind == "SubagentStart" or event.get("agent_id"):
        if kind in {"UserPromptSubmit", "SubagentStart"}:
            return {"hookSpecificOutput": {"hookEventName": kind, "additionalContext": SUBAGENT_CONTEXT}}
        return {}

    reply = {}
    if kind in {"UserPromptSubmit", "PostToolUse", "Interrupt", "Stop"} and event.get("permission_mode") != "plan":
        try:
            reply = track_parent_turn(kind, event)
        except (OSError, subprocess.CalledProcessError):
            # 記録を取得できない場合は、作業分担を確認できる根拠がない。
            pass
    if kind == "UserPromptSubmit":
        return {"hookSpecificOutput": {"hookEventName": kind, "additionalContext": PARENT_CONTEXT}}
    return reply


if __name__ == "__main__":
    os.chdir(Path(__file__).resolve().parents[1])
    print(json.dumps(respond(json.load(sys.stdin)), ensure_ascii=False))
