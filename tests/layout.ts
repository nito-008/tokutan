import assert from "node:assert/strict";
import type { Locator, Page, Request } from "playwright-core";
import {
  controls,
  getGradeSwitch,
  launchBrowser,
  selects,
  upload,
  visitScreens,
  widths,
} from "./ui-scenarios.ts";

/**
 * @param page 検証対象のページ
 * @param width ビューポートのCSSピクセル幅
 * @param expanded 科目明細が展開されているか
 */
async function checkLayout(page: Page, width: number, expanded = false) {
  const failures = await page.evaluate(
    ({ width, expanded, controls, selects, upload }) => {
      const problems: string[] = [];
      const tolerance = 2;
      const viewport = document.documentElement.clientWidth;
      const bounds = (element: Element) => element.getBoundingClientRect();
      /** @param box 要素の矩形
       * @param style 計算済みスタイル
       * @returns 表示領域があり可視かどうか */
      const visible = (box: DOMRect, style: CSSStyleDeclaration) =>
        box.width > 0 && box.height > 0 && style.visibility === "visible";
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
      const range = document.createRange();
      /** @param element 検査対象
       * @returns 表示中のテキストの矩形一覧 */
      const textRects = (element: Element) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const rectangles: DOMRect[] = [];
        while (walker.nextNode()) {
          const node = walker.currentNode;
          const parent = node.parentElement;
          if (!node.textContent?.trim() || !parent) continue;
          const style = getComputedStyle(parent);
          if (!visible(bounds(parent), style) || style.clip !== "auto" || style.clipPath !== "none")
            continue;
          range.selectNodeContents(node);
          rectangles.push(
            ...Array.from(range.getClientRects()).filter((box) => box.width > 0 && box.height > 0),
          );
        }
        return rectangles;
      };

      /** @param element 検査対象
       * @param label エラー表示名
       * @param parent 親の矩形
       * @returns 検査した矩形 */
      const checkBox = (element: Element, label: string, parent?: DOMRect) => {
        const box = bounds(element);
        check(visible(box, getComputedStyle(element)), `${label}: 表示領域がない`);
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
        Array.from(document.querySelectorAll(`[data-layout="${layout}"]`)).filter((element) =>
          visible(bounds(element), getComputedStyle(element)),
        );
      const lines = rows("credit-line");
      const courses = rows("course");
      const candidates = rows("candidate");
      for (const [index, line] of lines.entries()) {
        checkFields(line, ["label", "credits", "warning"], ["warning"], `単位集計[${index + 1}]`);
        const label = line.querySelector('[data-field="label"]');
        const heading = line.parentElement?.parentElement;
        // アコーディオンと科目行の丸には別の配置基準があるため、区分見出しの左の丸だけを検査する。
        const icon = heading?.closest("button")
          ? null
          : (heading?.querySelector(":scope > .line-icon > svg") ??
            label?.querySelector(":scope > .line-icon > svg"));
        if (label && icon) {
          const iconBox = bounds(icon);
          const firstLineCenter =
            bounds(label).top + parseFloat(getComputedStyle(label).lineHeight) / 2;
          check(
            Math.abs(iconBox.top + iconBox.height / 2 - firstLineCenter) <= 1,
            `単位集計[${index + 1}]: 状態アイコンと見出しの行が揃っていない`,
          );
        }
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

/**
 * @param page 履修データを取り込んで判定結果を表示したページ
 */
async function checkAssessmentRequests(page: Page) {
  const files = ["/data/course-types.json", "/data/kdb.json"];
  const requests: string[] = [];
  const listener = (request: Request) => {
    const path = new URL(request.url()).pathname;
    if (files.includes(path)) requests.push(path);
  };
  page.on("request", listener);
  try {
    await page.locator(selects).nth(2).click();
    await Promise.all([
      ...files.map((path) => page.waitForResponse(`**${path}`)),
      page.getByRole("option", { selected: false, disabled: false }).first().click(),
    ]);
    await getGradeSwitch(page).waitFor({ state: "attached" });
    assert.deepEqual(requests.sort(), files, "専攻の変更1回につき科目と区分を各1回取得する");
  } finally {
    page.off("request", listener);
  }
}

const browser = await launchBrowser();
try {
  await visitScreens(browser, ".output/public", async ({ page, state, width, popup }) => {
    if (!popup) {
      await checkLayout(page, width, state === "courses");
      if (state === "collapsed") await checkAssessmentRequests(page);
      return;
    }
    await checkPopup(popup, width);
    if (state === "settings") {
      assert.ok(
        await popup.evaluate((node) => {
          const limit = innerHeight * 0.85 + 1;
          return (
            parseFloat(getComputedStyle(node).maxHeight) <= limit &&
            node.getBoundingClientRect().height <= limit
          );
        }),
        "設定画面の高さ上限が画面の85%を超える",
      );
    }
  });
  console.log(`レイアウト検査成功 (${widths.join(", ")}px)`);
} finally {
  await browser.close();
}
