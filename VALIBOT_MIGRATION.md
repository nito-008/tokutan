# Valibot への移行記録

卒業要件や履修記録の TypeScript 型を Valibot のスキーマから推論する形に移行し、実行時の検証と JSON Schema の生成に同じ定義を使えるようにしました。

## 移行時からの変更点

- 現行の定義は `src/types/` にあり、公開する型とスキーマは `~/types` から読み込みます。
- 旧 `GroupRule` の種類別の定義は、グループの対象・代替・除外条件に変わりました。条件の型は `IncludeRules` と `ExcludeRules` です。
- 現在 `npm run gen` が出力する JSON Schema は卒業要件用の `schema/requirements.json` 1 ファイルです。

現行の構成、検証例、テスト方法は [型定義の README](src/types/README.md) を参照してください。
