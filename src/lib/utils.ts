import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge, validators } from "tailwind-merge";

// 独自の @utility を既定の分類に任せると、上書き前のクラスも残って CSS の出力順に依存する。
const twMerge = extendTailwindMerge({
  extend: {
    theme: { spacing: ["control"] },
    classGroups: {
      "max-h": [{ "max-h": [validators.isAnyNonArbitrary] }],
      "max-w": [{ "max-w": [validators.isAnyNonArbitrary] }],
      "grid-cols": [{ "grid-cols": [validators.isAnyNonArbitrary] }],
    },
  },
});

/**
 * @param inputs コンポーネントの既定クラスと呼び出し側の指定
 * @returns 同じ条件で競合するクラスを後の指定に統一した文字列
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
