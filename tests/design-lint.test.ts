import { test } from "node:test";
import { RuleTester } from "oxlint/plugins-dev";
import design from "../scripts/design-lint";

test("JSXの書体・余白・色の直接指定を検出し、グラフの動的な色や寸法は許可する", () => {
  const tester = new RuleTester();
  tester.run("no-inline-design", design.rules["no-inline-design"], {
    valid: [
      '<span class="text-sm gap-2" />',
      '<span class={cn("text-sm", active && "text-primary")} />',
      '<span style={{ "background-color": getCategoryColor(name) }} />',
      '<div style={{ width: progress(), "--gap": value }} />',
      "<span style={{ color: `var(--primary)` }} />",
      "<span style={{ color: `rgb(${channels})` }} />",
      "<svg stroke={`#${hex}`} />",
      '<svg fill="currentColor" />',
    ].map((code) => ({ code, filename: "example.tsx" })),
    invalid: [
      ['<div classList={{ "gap-3": active }} />', "classList"],
      ['<div style="padding: 6px" />', "raw"],
      ['<span style={{ "font-size": "13px" }} />', "layout"],
      ["<div style={{ lineHeight: 1.2 }} />", "layout"],
      ['<div style={{ ["padding-top"]: 6 }} />', "layout"],
      ['<Card style={{ columnGap: "12px" }} />', "layout"],
      ['<div style={{ backgroundColor: "#eee" }} />', "color"],
      ["<div style={{ color: `#ffffff` }} />", "color"],
      ["<div style={`color: #fff`} />", "raw"],
      ["<svg fill={`rgb(255 0 0)`} />", "color"],
      ['<svg stroke="rgb(255 0 0)" />', "color"],
    ].map(([code, messageId]) => ({ code, filename: "example.tsx", errors: [{ messageId }] })),
  });
});
