import assert from "node:assert/strict";
import { test } from "node:test";
import { checkScope, differences } from "./ui-diff";

test("配置の変更を許可しても、同じ領域の別の変更と別領域の配置変更を検出する", () => {
  const before = { "a.layout": ["x"], "a.text": ["a"], "b.layout": ["y"] };
  const after = { "a.layout": ["z"], "a.text": ["b"], "b.layout": ["w"] };
  const changes = differences(before, after);
  assert.deepEqual(checkScope(changes, new Set(["a.layout"])), {
    unexpected: ["a.text", "b.layout"],
    unused: [],
  });
});

test("追加・削除も比較し、指定が広すぎる場合は通さない", () => {
  const changes = differences({ "a.icon": ["x"] }, { "b.icon": ["x"] });
  assert.deepEqual(checkScope(changes, new Set(["a.icon", "b.icon", "b.type", "*"])), {
    unexpected: [],
    unused: ["b.type", "*"],
  });
  assert.deepEqual(checkScope(changes, new Set(["a.icon", "b.icon"])), {
    unexpected: [],
    unused: [],
  });
});

test("表示が同じなら変更範囲の指定は不要", () => {
  const screen = { "a.text": ["x", "y"] };
  assert.deepEqual(checkScope(differences(screen, screen), new Set()), {
    unexpected: [],
    unused: [],
  });
});
