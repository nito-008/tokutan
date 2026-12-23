import assert from "node:assert/strict";
import { checkScope, differences, snapshot } from "./ui-diff.ts";
import { launchBrowser, visitScreens, type View } from "./ui-scenarios.ts";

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
  /** @param directory 比較するビルドの公開ディレクトリ
   * @returns 操作順に記録した画面と表示内容 */
  async function collect(directory: string) {
    const screens: { state: View; width: number; content: Awaited<ReturnType<typeof snapshot>> }[] =
      [];
    await visitScreens(browser, directory, async ({ page, state, width }) => {
      screens.push({ state, width, content: await snapshot(page) });
    });
    return screens;
  }
  const [reference, current] = await Promise.all([collect(base), collect(staged)]);
  assert.equal(reference.length, current.length, "比較する画面の数が異なります");
  for (const [index, { state, width, content }] of current.entries()) {
    const before = reference[index];
    assert.equal(before.state, state);
    assert.equal(before.width, width);
    for (const [key, change] of differences(before.content, content)) {
      if (!changes.has(key)) changes.set(key, `${state} ${width}px  ${change}`);
    }
  }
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
