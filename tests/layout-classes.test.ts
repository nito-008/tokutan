import assert from "node:assert/strict";
import { test } from "node:test";
import { cn } from "../src/lib/utils";

test("共通部品の幅・高さ・列指定を上書きしても、CSSの出力順で元に戻らない", () => {
  for (const [base, override] of [
    ["max-h-dvh", "max-h-dialog"],
    ["max-h-screen", "max-h-options"],
    ["max-w-lg", "max-w-options"],
    ["min-h-10", "min-h-control"],
    ["grid-cols-1", "grid-cols-credit"],
  ]) {
    assert.equal(cn(base, override), override);
    assert.equal(cn(override, base), base);
  }
  assert.equal(cn("max-h-dvh", "sm:max-h-dialog"), "max-h-dvh sm:max-h-dialog");
});

test("同時に必要な高さの下限・上限、文字のサイズ・色は互いに打ち消さない", () => {
  const classes = "min-h-control max-h-dialog text-xs text-grade-foreground";
  assert.equal(cn(classes), classes);
});
