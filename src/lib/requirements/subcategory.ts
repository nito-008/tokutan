import type { SubcategoryType } from "~/types";

const subcategoryTypeLabels: Record<SubcategoryType, string> = {
  required: "必修科目",
  elective: "選択科目",
  free: "自由科目",
};

export const getSubcategoryLabel = (type: SubcategoryType): string => {
  return subcategoryTypeLabels[type];
};
