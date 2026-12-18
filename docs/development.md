# 開発時の検査

`.node-version` の Node.js、npm、Python 3、Git を用いる。`npm ci --ignore-scripts` の後に、ローカルでは `npm run hooks` を実行する。通常の npm install では prepare が Husky を有効にする。`git config --get core.hooksPath` が `.husky/_` であることを確認する。

## 変更の検証

- `npm run verify` は整形、Lint、型チェック、回帰テスト、フックの自己テストを行う。CIでも同じ検査を実施する。
- pre-commit はインデックスだけを一時ディレクトリに取り出し、手元の node_modules を使って検証する。依存変更時はロックファイルに合わせてインストールし直す。
- 表示に関わるファイルは事前確認の対象とする。検査はパスで判定するため、間接的な表示変更には人による差分確認も必要になる。
- Codex はプロジェクトの `.codex/hooks.json` を `/hooks` で信頼した場合、作業分担を促し、未分担のまま変更した場合に終了前に一度確認する。起動記録はターンごとに分離する。会話や成績の内容は保存しない。

## 承認

ユーザーが今回の対象を明示的に許可した場合だけ、該当コマンドに限って次の値を渡す。環境設定に保存しない。Gitフック自体に会話中の同意を認証する機能はない。

| 操作                       | 環境変数                  | 対象                                                 |
| -------------------------- | ------------------------- | ---------------------------------------------------- |
| 表示ファイルを含むコミット | `TOKUTAN_APPROVED_UI`     | 確認したステージ内容の `git write-tree`              |
| 手動push                   | `TOKUTAN_APPROVED_PUSH`   | 確認した `git rev-parse HEAD`                        |
| 手動の `npm run deploy`    | `TOKUTAN_APPROVED_DEPLOY` | 確認した `git rev-parse HEAD` と変更のない作業ツリー |

main への push は Workers Builds により本番へ反映される。手動での公開には明示的な承認を要する。定期更新に限り GitHub Actions は別のクリーンなジョブで検証済みの KdB データ2件だけをコミットする。
