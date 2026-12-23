import type { RuleTester } from "oxlint/plugins-dev";

type Rule = Parameters<RuleTester["run"]>[1];

const layoutProperty =
  /^(?:font(?:-family|-size|-weight)?|line-height|(?:row-|column-)?gap|(?:margin|padding)(?:-.*)?)$/;
const colorProperty = /^(?:color|background|.*-color|fill|stroke)$/;
const colorValue = /^(?:#[\da-f]{3,8}\b|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\()/i;

/**
 * @param value JSX属性またはスタイルの値
 * @returns 実行時の計算を含まない色の直接指定かどうか
 */
function isStaticColor(value: {
  type: string;
  value?: unknown;
  expressions?: readonly unknown[];
  quasis?: readonly { value: { cooked?: string | null } }[];
}): boolean {
  if (value.type === "Literal") return colorValue.test(String(value.value));
  return (
    value.type === "TemplateLiteral" &&
    value.expressions?.length === 0 &&
    colorValue.test(value.quasis?.[0].value.cooked ?? "")
  );
}

const noInlineDesign: Rule = {
  meta: {
    type: "problem",
    messages: {
      layout: "書体・行間・余白は共通テーマのクラスで指定してください。",
      raw: "文字列の style は検査できません。クラスまたはプロパティごとの指定を使ってください。",
      classList:
        "classList のキーは Tailwind の検査対象外です。class={cn(...)} に条件を渡してください。",
      color: "色はテーマから参照してください。",
    },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier" || !node.value) return;
        const name = node.name.name;
        if (name === "classList") {
          context.report({ node: node.name, messageId: "classList" });
          return;
        }
        const value =
          node.value.type === "JSXExpressionContainer" ? node.value.expression : node.value;
        if (name !== "style") {
          if (colorProperty.test(name) && isStaticColor(value)) {
            context.report({ node, messageId: "color" });
          }
          return;
        }

        if (value.type === "Literal" || value.type === "TemplateLiteral") {
          context.report({ node, messageId: "raw" });
          return;
        }
        if (value.type !== "ObjectExpression") return;
        for (const prop of value.properties) {
          if (prop.type !== "Property") continue;
          const key = prop.key;
          const raw =
            key.type === "Literal"
              ? String(key.value)
              : key.type === "Identifier" && !prop.computed
                ? key.name
                : "";
          if (raw.startsWith("--")) continue;
          const property = raw.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase());
          if (layoutProperty.test(property)) {
            context.report({ node: key, messageId: "layout" });
          } else if (colorProperty.test(property) && isStaticColor(prop.value)) {
            context.report({ node: prop.value, messageId: "color" });
          }
        }
      },
    };
  },
};

export default {
  meta: { name: "tokutan" },
  rules: { "no-inline-design": noInlineDesign },
};
