import type { GraduationRequirements } from "~/types";

const requirementModules = import.meta.glob<GraduationRequirements>(
  "/public/data/requirements/*.json",
  { eager: true, import: "default" },
);

export const bundledRequirements = Object.entries(requirementModules)
  .sort(([left], [right]) => left.localeCompare(right))
  .map(([, requirement]) => requirement);
