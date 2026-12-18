import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { calculateRequirementStatus } from "../src/lib/calculator/requirements";
import { buildHandbook } from "../src/lib/requirements/handbook";
import { getPhysicalEducationLabel } from "../src/lib/requirements/label";
import { recommendCourses } from "../src/lib/requirements/recommendations";
import type { GraduationRequirements, RequirementGroup } from "../src/types";
import { catalog, master } from "./catalog";

for (const major of ["coins-software", "coins-isys", "coins-iim", "esys-ies", "esys-eme"]) {
  test(`${major} の体育表示は年次と学期で区別し、履修要覧では体育として合算する`, () => {
    const requirements: GraduationRequirements = JSON.parse(
      readFileSync(`public/data/requirements/2024-${major}.json`, "utf8"),
    );
    const expected = ["1年次春学期体育", "1年次秋学期体育", "2年次春学期体育", "2年次秋学期体育"];
    if (major.startsWith("esys-")) expected.push("3年次体育（春・秋または集中）");
    const requiredGroups = requirements.categories
      .flatMap((category) => category.subcategories)
      .filter((subcategory) => subcategory.type === "required")
      .flatMap((subcategory) => subcategory.groups);
    const physicalGroups = requiredGroups.filter((group) =>
      group.includeRules?.categories?.some((category) => category.majorCategory === "体育"),
    );
    assert.deepEqual(physicalGroups.map(getPhysicalEducationLabel), expected);

    const status = calculateRequirementStatus(requirements, [], catalog, master);
    const { columns } = buildHandbook(requirements, status);
    const physicalBlocks = columns.flatMap((column) =>
      column.blocks.filter((block) => block.label === "体育" && column.type === "required"),
    );
    assert.deepEqual(
      physicalBlocks.map((block) => block.requiredCredits),
      [major.startsWith("esys-") ? 3 : 2],
    );

    const physicalRequirements = {
      ...requirements,
      categories: [
        {
          ...requirements.categories[0],
          subcategories: [{ id: "sbct_sports", type: "required" as const, groups: physicalGroups }],
        },
      ],
    };
    assert.deepEqual(
      recommendCourses(physicalRequirements, [], catalog, master).map((item) => item.label),
      expected,
    );
  });
}

test("形式が異なる体育区分では元の選択条件と除外条件を表示する", () => {
  const group: RequirementGroup = {
    id: "grup_physical",
    includeRules: {
      categories: [{ majorCategory: "体育", middleCategory: "指定区分（通年）" }],
    },
    alternativeRules: [{ categories: [{ majorCategory: "体育", middleCategory: "集中方式" }] }],
    excludeRules: { courseNames: ["対象外科目"] },
  };
  assert.equal(
    getPhysicalEducationLabel(group),
    "指定区分（通年） または 集中方式 ・ 除外 対象外科目",
  );
});

test("短い体育の条件にも除外科目を表示し、体育以外の条件はそのまま使う", () => {
  const group: RequirementGroup = {
    id: "grup_physical",
    includeRules: {
      categories: [{ majorCategory: "体育", middleCategory: "対象学類（秋学期1年次）" }],
    },
    excludeRules: { courseNames: ["対象外科目"] },
  };
  assert.equal(getPhysicalEducationLabel(group), "1年次秋学期体育 ・ 除外 対象外科目");
  assert.equal(
    getPhysicalEducationLabel({
      ...group,
      includeRules: { categories: [{ majorCategory: "総合科目" }] },
    }),
    undefined,
  );
});
