import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const appStyles = readFileSync("src/app.css", "utf8");
const graduationDirectory = "src/components/graduation";

test("修得済み・履修中・不足の文字色に共通の配色を使う", () => {
  const colors = [
    { state: "earned", text: "#16a34a", textOpacity: 60 },
    { state: "pending", text: "#0284c7", textOpacity: 90 },
    { state: "missing", text: "#dc2626", textOpacity: 68 },
  ];
  const normalized = appStyles.replace(/\s+/g, " ");
  for (const { state, text, textOpacity } of colors) {
    const token = `--credit-${state}-text`;
    assert.ok(
      normalized.includes(`${token}: color-mix(in srgb, ${text} ${textOpacity}%, currentColor);`),
    );
    assert.ok(normalized.includes(`.credit-${state} { color: var(${token}); }`));
  }
});

test("ライトテーマで単位数と不足表示の文字のコントラスト比が4.5以上になる", () => {
  const light = appStyles.match(/:root\s*\{([^}]+)\}/)?.[1];
  const css = (name: string) => {
    const value = light?.match(new RegExp(`--${name}:\\s*([^;]+)`))?.[1];
    assert.ok(value, `--${name} がライトテーマに必要`);
    return value;
  };
  const hex = (value: string) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const hsl = (name: string) => {
    const [hue, saturation, lightness] = css(name).split(/\s+/).map(parseFloat);
    const l = lightness / 100;
    return [0, 8, 4].map((offset) => {
      const k = (offset + hue / 30) % 12;
      return l - (saturation / 100) * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    });
  };
  const mix = (top: number[], bottom: number[], fraction: number) =>
    top.map((channel, i) => channel * fraction + bottom[i] * (1 - fraction));
  const percent = (value: string) => Number(value.match(/(\d+(?:\.\d+)?)%/)?.[1]) / 100;
  const luminance = (rgb: number[]) =>
    rgb.reduce((sum, channel, i) => {
      const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      return sum + linear * [0.2126, 0.7152, 0.0722][i];
    }, 0);
  const check = (text: number[], background: number[], context: string) => {
    const values = [luminance(text) + 0.05, luminance(background) + 0.05];
    const contrast = Math.max(...values) / Math.min(...values);
    assert.ok(contrast >= 4.5, `${context} のコントラスト比 ${contrast.toFixed(2)}`);
  };

  const card = hsl("card");
  const cardText = hsl("card-foreground");
  const warning = mix(hsl("destructive"), card, 0.1);
  for (const state of ["earned", "pending", "missing"]) {
    const color = css(`credit-${state}-text`);
    const text = mix(hex(color.match(/#[\da-f]{6}/i)?.[0] ?? ""), cardText, percent(color));
    check(text, card, state);
    if (state === "missing") check(text, warning, "不足表示");
  }
});

test("進捗のコンポーネントでは色を直接指定しない", () => {
  const directColor = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(\s*[\d.+-]/i;
  const paletteUtility =
    /\b(?:accent|bg|border|caret|decoration|fill|from|outline|ring|stroke|text|to|via)-(?:black|white|[a-z]+-\d{2,3})\b/;
  for (const file of ["CreditLine.tsx", "CourseRecommendations.tsx", "GraduationDetails.tsx"]) {
    const source = readFileSync(`${graduationDirectory}/${file}`, "utf8");
    assert.doesNotMatch(source, directColor, file);
    assert.doesNotMatch(source, paletteUtility, file);
  }
});
