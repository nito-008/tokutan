# Valibot の型とスキーマ

`~/types` から実行時の検証に使うスキーマと、`v.InferOutput` で推論した型を読み込めます。

- `common.ts` は ID、日時、年度、非負数などを定義します。
- `course/` は開講年度ごとの KdB 科目一覧を定義します。
- `enrollment/` は TWINS の成績、履修記録、履修計画、プロファイルを定義します。総合評価の「D」は不合格、「-」は未確定です。
- `requirements/` は卒業要件と充足状況を定義します。カテゴリの下に必修・選択・自由のサブカテゴリがあり、各グループで対象条件（`includeRules`）、代替条件（`alternativeRules`）、除外条件（`excludeRules`）を指定できます。条件には科目名、科目番号の接頭辞、KdB の科目区分を使います。

## 卒業要件の検証

```typescript
import { safeParse } from "valibot";
import { GraduationRequirementsSchema, type GraduationRequirements } from "~/types";

declare const data: unknown;
const result = safeParse(GraduationRequirementsSchema, data);
if (result.success) {
  const requirements: GraduationRequirements = result.output;
  console.log(requirements.department);
} else {
  console.error(result.issues);
}
```

`npm run gen` は `schema/requirements.json` だけを生成します。`npm run test:schemas` で生成結果との一致と、`public/data/requirements/` 内の全 JSON がスキーマに適合することを確認できます。

ファイル取り込み時は旧形式との互換性のため、未指定の `version` は `1.0.0`、`totalCredits` は 0 として扱います。個別の必修・選択要件は引き続き判定します。ID と作成・更新日時は保存時に採番・設定します。
