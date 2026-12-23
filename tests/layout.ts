import assert from "node:assert/strict";
import { realpath, stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { chromium, type Locator, type Page } from "playwright-core";

const origin = "http://localhost";
const controls = '[data-layout="controls"]';
const selects = `${controls} [aria-haspopup="listbox"]`;
const upload = `${controls} > button`;
const accordions = "main button[aria-expanded]:not([aria-haspopup])";
const widths = [320, 390, 639, 640, 1023, 1024, 1440];

const csv = [
  "学籍番号,氏名,科目番号,科目名,単位数,春学期,秋学期,総合評価,科目区分,年度,備考",
  `TEST,架空,ZZ00001,${"LongCourseName1234567890".repeat(8)},1.5,-,-,D,C,2024,`,
  "TEST,架空,ZZ00002,架空の履修科目,2,-,-,履修中,C,2024,",
  "TEST,架空,ZZ00003,架空の修得科目,1,-,-,A,C,2024,",
].join("\n");

/**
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

/**
 * @param page 検証対象のページ
 * @param width ビューポートのCSSピクセル幅
 * @param expanded 科目明細が展開されているか
 */
async function checkLayout(page: Page, width: number, expanded = false) {
  await settle(page);
  const failures = await page.evaluate(
    ({ width, expanded, controls, selects, upload }) => {
      const problems: string[] = [];
      const tolerance = 2;
      const viewport = document.documentElement.clientWidth;
      const bounds = (element: Element) => element.getBoundingClientRect();
      const visible = (element: Element) => {
        const box = bounds(element);
        return (
          box.width > 0 && box.height > 0 && getComputedStyle(element).visibility === "visible"
        );
      };
      const check = (condition: boolean, message: string) => {
        if (!condition) problems.push(message);
      };
      const contained = (inner: DOMRect, outer: DOMRect) =>
        inner.left >= outer.left - tolerance &&
        inner.right <= outer.right + tolerance &&
        inner.top >= outer.top - tolerance &&
        inner.bottom <= outer.bottom + tolerance;
      const separated = (a: DOMRect, b: DOMRect) =>
        a.right <= b.left + tolerance ||
        b.right <= a.left + tolerance ||
        a.bottom <= b.top + tolerance ||
        b.bottom <= a.top + tolerance;

      // sr-only の補助ラベルは描画される文字と同じ範囲に存在しないため除外する。
      const textRects = (element: Element) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const rectangles: DOMRect[] = [];
        while (walker.nextNode()) {
          const node = walker.currentNode;
          const parent = node.parentElement;
          if (!node.textContent?.trim() || !parent || !visible(parent)) continue;
          const style = getComputedStyle(parent);
          if (style.clip !== "auto" || style.clipPath !== "none") continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          rectangles.push(
            ...Array.from(range.getClientRects()).filter((box) => box.width > 0 && box.height > 0),
          );
        }
        return rectangles;
      };

      const checkBox = (element: Element, label: string, parent?: DOMRect) => {
        const box = bounds(element);
        check(visible(element), `${label}: 表示領域がない`);
        check(
          box.left >= -tolerance && box.right <= viewport + tolerance,
          `${label}: 画面から横にはみ出す (${box.left}〜${box.right})`,
        );
        if (parent) check(contained(box, parent), `${label}: 親要素からはみ出す`);
        return box;
      };

      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const checkText = (element: Element, label: string, oneLine = false) => {
        const box = bounds(element);
        const lines = textRects(element);
        const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
        const unit = rem / 4;
        check(
          Math.abs(lineHeight - Math.round(lineHeight / unit) * unit) < 0.05,
          `${label}: 行間が4px単位でない`,
        );
        check(lines.length > 0, `${label}: 描画される文字がない`);
        check(
          lines.every((line) => contained(line, box)),
          `${label}: 文字が切れる`,
        );
        if (oneLine && lines.length > 0) {
          const first = lines[0];
          check(
            lines.every((line) => line.top < first.bottom && line.bottom > first.top),
            `${label}: 文字が改行される`,
          );
        }
      };

      const checkFields = (row: Element, fields: string[], optional: string[], label: string) => {
        const box = checkBox(row, label);
        const measured: { label: string; box: DOMRect }[] = [];
        for (const field of fields) {
          const element = row.querySelector(`[data-field="${field}"]`);
          if (!element && optional.includes(field)) continue;
          check(!!element, `${label}: ${field} がない`);
          if (!element) continue;
          const fieldLabel = `${label}.${field}`;
          const fieldBox = checkBox(element, fieldLabel, box);
          checkText(element, fieldLabel, field !== "name" && field !== "label");
          for (const other of measured) {
            check(separated(fieldBox, other.box), `${fieldLabel}: ${other.label} と重なる`);
          }
          measured.push({ label: field, box: fieldBox });
        }
      };

      check(
        document.documentElement.scrollWidth <= viewport + tolerance,
        `ページ全体: 横スクロールが発生する (${document.documentElement.scrollWidth}px)`,
      );
      const page = document.querySelector("main");
      for (const selector of ["header > div", "main", "footer > div"]) {
        const region = document.querySelector(selector);
        if (!region || !page) {
          problems.push(`${selector} がない`);
          continue;
        }
        const box = checkBox(region, selector);
        const style = getComputedStyle(region);
        check(
          Math.abs(box.left - bounds(page).left) <= tolerance &&
            Math.abs(box.right - bounds(page).right) <= tolerance &&
            Math.abs(box.left + box.right - viewport) <= tolerance &&
            parseFloat(style.paddingLeft) === rem &&
            parseFloat(style.paddingRight) === rem,
          `${selector}: 本文の両端または左右の余白が揃っていない`,
        );
        if (box.width < viewport - tolerance) {
          check(Number.isInteger(box.width / (rem * 8)), `${selector}: 最大幅が8文字単位でない`);
        }
      }
      const bar = document.querySelector(controls);
      const buttons = [...document.querySelectorAll(selects), ...document.querySelectorAll(upload)];
      check(!!bar && buttons.length === 4, "選択バー: 3個の選択欄とCSVボタンが必要");
      if (bar && buttons.length === 4) {
        const barBox = checkBox(bar, "選択バー");
        const boxes = buttons.map((button, index) => {
          const label = `選択バー[${index + 1}]`;
          const box = checkBox(button, label, barBox);
          const value = button.querySelector(":scope > span");
          const icon = button.querySelector(":scope > svg");
          check(!!value && !!icon, `${label}: 選択値またはアイコンがない`);
          if (value && icon) {
            const valueBox = checkBox(value, `${label}.値`, box);
            const iconBox = checkBox(icon, `${label}.アイコン`, box);
            checkText(value, `${label}.値`, index === 0 || index === 3);
            check(separated(valueBox, iconBox), `${label}: 選択値とアイコンが重なる`);
            check(iconBox.width >= 12 && iconBox.height >= 12, `${label}: アイコンが潰れる`);
          }
          return box;
        });
        for (let i = 1; i < boxes.length; i++) {
          const previous = boxes[i - 1];
          const current = boxes[i];
          check(
            current.height === boxes[0].height && current.height >= 44,
            `選択バー[${i + 1}]: 操作領域の高さが不揃い、または44px未満`,
          );
          const sameRow = i === 3 ? width >= 1024 : width >= 640;
          if (sameRow) {
            check(
              Math.abs(previous.top - current.top) <= tolerance &&
                current.left >= previous.right - tolerance,
              `選択バー[${i + 1}]: 前の選択欄と横に並ばない`,
            );
          } else {
            check(
              current.top >= previous.bottom - tolerance &&
                Math.abs(current.left - barBox.left) <= tolerance,
              `選択バー[${i + 1}]: 次の行の左端に並ばない`,
            );
          }
        }
      }

      const rows = (layout: string) =>
        Array.from(document.querySelectorAll(`[data-layout="${layout}"]`)).filter(visible);
      const lines = rows("credit-line");
      const courses = rows("course");
      const candidates = rows("candidate");
      for (const [index, line] of lines.entries()) {
        checkFields(line, ["label", "credits", "warning"], ["warning"], `単位集計[${index + 1}]`);
      }
      if (expanded) {
        check(lines.length > 0 && candidates.length > 0, "単位集計または履修候補の検査対象がない");
        check(
          courses.some(
            (course) =>
              (course.querySelector('[data-field="name"]')?.textContent?.length ?? 0) >= 100,
          ),
          "科目明細: 長い科目名の検証用データが表示されていない",
        );
      }
      for (const [index, course] of courses.entries()) {
        checkFields(course, ["name", "id", "credits", "grade"], ["id"], `科目[${index + 1}]`);
      }
      for (const [index, course] of candidates.entries()) {
        checkFields(course, ["name", "id", "credits"], [], `履修候補[${index + 1}]`);
      }
      return problems;
    },
    { width, expanded, controls, selects, upload },
  );
  assert.deepEqual(failures, [], `${width}px: レイアウトの異常\n${failures.join("\n")}`);
}

/**
 * @param popup 検証対象のダイアログまたは選択肢のリスト
 * @param width ビューポートのCSSピクセル幅
 */
async function checkPopup(popup: Locator, width: number) {
  await settle(popup.page());
  const failures = await popup.evaluate((popup) => {
    const viewport = document.documentElement.clientWidth;
    const box = popup.getBoundingClientRect();
    const errors: string[] = [];
    if (box.left < -2 || box.right > viewport + 2 || box.width <= 0) {
      errors.push("ポップアップが画面から横にはみ出す");
    }
    if (popup.scrollWidth > popup.clientWidth + 2) {
      errors.push("ポップアップ内の横スクロール");
    }
    for (const value of popup.querySelectorAll('[aria-haspopup="listbox"] > span')) {
      if (
        value.scrollWidth > value.clientWidth + 2 ||
        value.scrollHeight > value.clientHeight + 2
      ) {
        errors.push("選択値が切れる");
      }
    }
    return errors;
  });
  assert.deepEqual(failures, [], `${width}px: ${failures.join("\n")}`);
}

const root = await realpath(".output/public");
const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chrome" },
);

try {
  const context = await browser.newContext({
    viewport: { width: widths[0], height: 900 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });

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

  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await checkLayout(page, width);
  }

  await page.setViewportSize({ width: widths[0], height: 900 });
  const listbox = page.locator('[role="listbox"]');
  for (const select of await page.locator(selects).all()) {
    await select.press("ArrowDown");
    await listbox.waitFor();
    await checkPopup(listbox, widths[0]);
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
    await checkPopup(listbox, widths[0]);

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
        node.contains(document.activeElement) ? document.activeElement?.textContent?.trim() : null,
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
  await checkPopup(dialog, widths[0]);
  assert.ok(
    await dialog.evaluate((node) => {
      const limit = innerHeight * 0.85 + 1;
      return (
        parseFloat(getComputedStyle(node).maxHeight) <= limit &&
        node.getBoundingClientRect().height <= limit
      );
    }),
    "設定画面の高さ上限が画面の85%を超える",
  );
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await settle(page);

  await page.locator(upload).click();
  await dialog.waitFor();
  await checkPopup(dialog, widths[0]);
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

  for (const status of ["incomplete", "enrolled", "passed", "empty"]) {
    const circles = page.locator(`svg.text-status-${status} circle`);
    const colors = await circles.evaluateAll((nodes) =>
      nodes.map((node) => {
        const { fill, stroke } = getComputedStyle(node);
        return { fill, stroke };
      }),
    );
    assert.ok(colors.length > 0, `${status} の丸がない`);
    for (const { fill, stroke } of colors) {
      assert.notEqual(stroke, "none", `${status} の輪郭がない`);
      const solid = status === "incomplete" || status === "enrolled";
      assert.equal(fill, solid ? stroke : "none", `${status} の丸の塗りが異なる`);
    }
  }

  const gradeSwitch = page.getByRole("switch");
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await checkLayout(page, width, true);
    const wasChecked = await gradeSwitch.isChecked();
    await gradeSwitch.press("Space");
    assert.notEqual(
      await gradeSwitch.isChecked(),
      wasChecked,
      `${width}px: 成績表示の切替ができない`,
    );
    await checkLayout(page, width, true);
  }

  for (const trigger of [last, first]) {
    await trigger.click();
    assert.equal(await trigger.getAttribute("aria-expanded"), "false", "科目明細を閉じられない");
  }
  await checkLayout(page, widths[widths.length - 1]);

  console.log(`レイアウト検査成功 (${widths.join(", ")}px)`);
} finally {
  await browser.close();
}
