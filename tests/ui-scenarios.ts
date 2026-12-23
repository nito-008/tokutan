import assert from "node:assert/strict";
import { realpath, stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { chromium, type Browser, type Locator, type Page } from "playwright-core";

const origin = "http://localhost";
export const controls = '[data-layout="controls"]';
export const selects = `${controls} [aria-haspopup="listbox"]`;
export const upload = `${controls} > button`;
const accordions = "main button[aria-expanded]:not([aria-haspopup])";
export const widths = [320, 390, 639, 640, 1023, 1024, 1440];

/**
 * @param page 検証対象のページ
 * @returns 成績表示を切り替えるスイッチ
 */
export function getGradeSwitch(page: Page): Locator {
  return page.getByRole("switch", { name: "とくたん！/らくたん！", exact: true });
}

const csv = [
  "学籍番号,氏名,科目番号,科目名,単位数,春学期,秋学期,総合評価,科目区分,年度,備考",
  `TEST,架空,ZZ00001,${"LongCourseName1234567890".repeat(8)},1.5,-,-,D,C,2024,`,
  "TEST,架空,ZZ00002,架空の履修科目,2,-,-,履修中,C,2024,",
  "TEST,架空,ZZ00003,架空の修得科目,1,-,-,A,C,2024,",
].join("\n");

/**
 * フォント読み込みと有限のアニメーションの終了を待つ。
 * @param page 検証対象のページ
 */
async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
        .map((animation) => animation.finished),
    );
  });
}

export type View = "initial" | "options" | "settings" | "import" | "courses" | "collapsed";

interface Screen {
  page: Page;
  state: View;
  width: number;
  popup?: Locator;
}

export const launchBrowser = () =>
  chromium.launch(
    process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : { channel: "chrome" },
  );

/**
 * 同じ操作とデータをビルドごとに独立したブラウザコンテキストで再生する。
 * @param browser 検証用の Chromium
 * @param directory 静的ビルドの公開ディレクトリ
 * @param visit 各画面の描画が安定した後に実行する検査
 */
export async function visitScreens(
  browser: Browser,
  directory: string,
  visit: (screen: Screen) => Promise<void>,
) {
  const root = await realpath(directory);
  const context = await browser.newContext({
    viewport: { width: widths[0], height: 900 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });

  try {
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || request.method() !== "GET") {
        await route.abort();
        return;
      }
      try {
        const pathname = decodeURIComponent(url.pathname);
        const candidate = resolve(root, pathname === "/" ? "index.html" : `.${pathname}`);
        assert(candidate.startsWith(root + sep));
        const file = await realpath(candidate);
        assert(file.startsWith(root + sep) && (await stat(file)).isFile());
        await route.fulfill({ path: file });
      } catch {
        await route.fulfill({ status: 404, body: "Not found" });
      }
    });

    await context.routeWebSocket("**/*", (socket) => socket.close());

    const page = await context.newPage();
    await page.goto(origin);
    await page.locator(selects).nth(2).waitFor();

    const inspect = async (state: View, width: number, popup?: Locator) => {
      await settle(page);
      await visit({ page, state, width, popup });
    };

    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await inspect("initial", width);
    }

    await page.setViewportSize({ width: widths[0], height: 900 });
    const listbox = page.locator('[role="listbox"]');
    for (const select of await page.locator(selects).all()) {
      await select.press("ArrowDown");
      await listbox.waitFor();
      await inspect("options", widths[0], listbox);
      await page.keyboard.press("Escape");
      await listbox.waitFor({ state: "detached" });
      await settle(page);
    }

    const dialog = page.locator('[role="dialog"]');
    await page.getByRole("banner").getByRole("button").press("Enter");
    await dialog.waitFor();
    await settle(page);
    for (const [index, select] of (await page.locator(selects).all()).entries()) {
      const selected = await select.getAttribute("title");
      assert.ok(selected);
      const trigger = dialog.locator('[aria-haspopup="listbox"]').nth(index);
      await trigger.waitFor();
      await trigger.scrollIntoViewIfNeeded();
      await trigger.press("ArrowDown");
      await listbox.waitFor();
      await inspect("options", widths[0], listbox);

      const options = (await listbox.locator('[role="option"]').allTextContents()).map((text) =>
        text.trim(),
      );
      const optionIndex = options.indexOf(selected);
      assert.ok(optionIndex >= 0, `設定画面の選択肢に「${selected}」がない`);
      await page.keyboard.press("Home");
      for (let i = 0; i < optionIndex; i++) {
        await page.keyboard.press("ArrowDown");
      }
      assert.equal(
        await listbox.evaluate((node) =>
          node.contains(document.activeElement)
            ? document.activeElement?.textContent?.trim()
            : null,
        ),
        selected,
        "設定画面の選択肢にキーボードで移動できない",
      );
      await page.keyboard.press("Enter");
      // 非表示の間も閉じるアニメーション中のポータルがフォーカスを保持する。
      await listbox.waitFor({ state: "detached" });
      await settle(page);
      assert.equal(
        (await trigger.locator(":scope > span").textContent())?.trim(),
        selected,
        "設定画面の選択値が更新されない",
      );
    }
    await inspect("settings", widths[0], dialog);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await settle(page);

    await page.locator(upload).click();
    await dialog.waitFor();
    await inspect("import", widths[0], dialog);
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "layout.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    await dialog.waitFor({ state: "detached" });

    const triggers = page.locator(accordions);
    await triggers.nth(1).waitFor();
    await page.locator('[data-layout="recommendations"] > summary').click();
    await page.locator('[data-layout="candidate"]').first().waitFor();
    const first = triggers.first();
    const last = triggers.last();
    for (const trigger of [first, last]) {
      if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
      assert.equal(await trigger.getAttribute("aria-expanded"), "true", "科目明細を展開できない");
    }

    const gradeSwitch = getGradeSwitch(page);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await inspect("courses", width);
      const wasChecked = await gradeSwitch.isChecked();
      await gradeSwitch.press("Space");
      assert.notEqual(
        await gradeSwitch.isChecked(),
        wasChecked,
        `${width}px: 成績表示の切替ができない`,
      );
      await inspect("courses", width);
    }

    for (const trigger of [last, first]) {
      await trigger.click();
      assert.equal(await trigger.getAttribute("aria-expanded"), "false", "科目明細を閉じられない");
    }
    await inspect("collapsed", widths[widths.length - 1]);
  } finally {
    await context.close();
  }
}
