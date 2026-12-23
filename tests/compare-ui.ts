import assert from "node:assert/strict";
import { checkScope, differences, snapshot } from "./ui-diff.ts";
import { launchBrowser, visitScreens } from "./ui-scenarios.ts";

const [base, staged] = process.argv.slice(2);
assert.ok(base && staged, "比較する2つのビルドを指定してください");
const allowed = new Set(
  (process.env.TOKUTAN_UI_SCOPE ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean),
);
const browser = await launchBrowser();
try {
  const changes = new Map<string, string>();
  const reference: Awaited<ReturnType<typeof snapshot>>[] = [];
  await visitScreens(browser, base, async ({ page }) => {
    reference.push(await snapshot(page));
  });
  await visitScreens(browser, staged, async ({ page, state, width }) => {
    const before = reference.shift();
    assert.ok(before, "比較する画面の数が異なります");
    for (const [key, change] of differences(before, await snapshot(page))) {
      if (!changes.has(key)) changes.set(key, `${state} ${width}px  ${change}`);
    }
  });
  assert.equal(reference.length, 0, "比較する画面の数が異なります");
  for (const [key, change] of changes) {
    console.log(allowed.has(key) ? "対象内" : "対象外", key, change);
  }
  const { unexpected, unused } = checkScope(changes, allowed);
  if (unexpected.length || unused.length) {
    if (unexpected.length)
      console.error("依頼範囲外の表示変更を検出しました。", unexpected.join(", "));
    if (unused.length) console.error("表示差分のない範囲が指定されています。", unused.join(", "));
    process.exitCode = 1;
  } else {
    console.log("表示の変更範囲を検証しました。");
  }
} finally {
  await browser.close();
}
