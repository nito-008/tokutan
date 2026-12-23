import type { Page } from "playwright-core";

type Snapshot = Record<string, string[]>;

/**
 * @param page 架空データを読み込んだブラウザのページ
 * @returns 描画領域と変更の種類ごとに並べた表示内容
 */
export async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const result: Record<string, string[]> = {};
    const regions =
      "[data-layout],header,main,footer,summary,[role=dialog],[role=listbox],[role=alert],h1,h2,h3,h4,h5,h6";
    const rootTops = new Map<Element, number>();
    rootTops.set(document.body, document.body.getBoundingClientRect().top);
    const boundaries = new Map<Element, DOMRect[]>();
    for (const child of document.querySelectorAll(regions)) {
      if (!child.checkVisibility()) continue;
      const parent = child.parentElement?.closest(regions) ?? document.body;
      const boxes = boundaries.get(parent) ?? [];
      const rect = child.getBoundingClientRect();
      rootTops.set(child, rect.top);
      boxes.push(rect);
      boundaries.set(parent, boxes);
    }
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    );
    const range = document.createRange();
    /** @param el 要素またはテキストの親
     * @returns 可視要素の書式と所属領域 */
    function inspect(el: Element) {
      // 閉じた details の内側でも getClientRects は矩形を返す場合がある。
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
      const style = getComputedStyle(el);
      if (style.clip !== "auto" || style.clipPath !== "none") return;
      const root = el.closest(regions) ?? document.body;
      const region =
        root.getAttribute("data-layout") || root.getAttribute("role") || root.localName;
      return { style, root, region };
    }
    let previous: Element | undefined;
    let cached: ReturnType<typeof inspect>;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.nodeType === Node.TEXT_NODE;
      if (text && !node.textContent?.trim()) continue;
      const el = node instanceof Element ? node : node.parentElement;
      if (!el) continue;
      if (previous !== el) {
        previous = el;
        cached = inspect(el);
      }
      if (!cached) continue;
      const { style, root, region } = cached;
      const record = (kind: string, ...values: unknown[]) => {
        const entries = (result[region + "." + kind] ??= []);
        const value = JSON.stringify(values);
        // 同じ書式のテキストを複数の span に分けても書体・色は変わらない。
        if ((kind === "type" || kind === "color") && entries.at(-1) === value) return;
        entries.push(value);
      };
      // 上の領域の行数に引きずられないよう、同じ列の直前の領域からの距離を測る。
      const position = (box: DOMRect) => {
        let top = rootTops.get(root) ?? root.getBoundingClientRect().top;
        for (const other of boundaries.get(root) ?? []) {
          if (
            other.bottom > top &&
            other.bottom <= box.top &&
            other.left < box.right &&
            other.right > box.left
          ) {
            top = other.bottom;
          }
        }
        record("layout", ...[box.left, box.top - top, box.width, box.height].map(Math.round));
      };
      if (text) {
        range.selectNodeContents(node);
        const lines = Array.from(range.getClientRects()).filter((r) => r.width && r.height);
        if (!lines.length) continue;
        record("text", node.textContent);
        record(
          "type",
          style.fontSize,
          style.fontWeight,
          style.lineHeight,
          style.letterSpacing,
          style.fontFamily,
        );
        record("color", style.color);
        lines.forEach(position);
        continue;
      }
      if (el instanceof SVGGeometryElement) {
        record(
          "icon",
          el.localName,
          el.getAttribute("d"),
          style.fill,
          style.stroke,
          style.strokeWidth,
        );
      }
      const background = style.backgroundColor !== "rgba(0, 0, 0, 0)";
      if (background) record("color", style.backgroundColor);
      if (style.boxShadow !== "none") record("shadow", style.boxShadow);
      if (el.matches("button,input,svg,canvas,img") || (background && !el.querySelector(regions)))
        position(el.getBoundingClientRect());
    }
    return result;
  });
}

/**
 * @param before 基準の表示
 * @param after 変更後の表示
 * @returns 差がある全領域・種類と各組の最初の差分
 */
export function differences(before: Snapshot, after: Snapshot) {
  const changes = new Map<string, string>();
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[key] ?? [];
    const b = after[key] ?? [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] !== b[i]) {
        const left = a[i] ?? "なし";
        const right = b[i] ?? "なし";
        let offset = 0;
        while (offset < left.length && left[offset] === right[offset]) offset++;
        const start = Math.max(0, offset - 30);
        changes.set(key, `${left.slice(start, start + 100)} → ${right.slice(start, start + 100)}`);
        break;
      }
    }
  }
  return changes;
}

/**
 * @param changes 画面全体を通して実際に観測した差分
 * @param allowed 依頼で変更を許された領域と種類
 * @returns 意図しない差分と、差分のない過剰な指定
 */
export function checkScope(changes: ReadonlyMap<string, string>, allowed: ReadonlySet<string>) {
  return {
    unexpected: [...changes.keys()].filter((key) => !allowed.has(key)),
    unused: [...allowed].filter((key) => !changes.has(key)),
  };
}
