import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createTestRequirement } from "./helpers";

// SSR版のメモは初期値しか返さないため、選択操作にはブラウザ版を使う。
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(
      specifier,
      specifier === "solid-js" ? { ...context, conditions: ["browser", "import"] } : context,
    );
  },
});
const { createRoot, createSignal } = await import("solid-js");
const { createRequirementSelection } =
  await import("../src/lib/requirements/use-requirement-selection");
hooks.deregister();

test("専攻なし・単独・複数を区別し、上位の選択変更で下位を解除する", () => {
  createRoot((dispose) => {
    try {
      const base = createTestRequirement(10);
      const single = { ...base, id: "requ_single", department: "別学類", major: "専攻一" };
      const choices = [
        base,
        single,
        { ...single, id: "requ_first", department: "複数学類" },
        { ...single, id: "requ_second", department: "複数学類", major: "専攻二" },
      ];
      const changes: (string | undefined)[] = [];
      const selection = createRequirementSelection(
        () => choices,
        (req) => changes.push(req?.id),
      );
      selection.handleYearChange(selection.yearOptions()[0]);
      const [none, one, many] = selection.departmentOptions();
      selection.handleDepartmentChange(none);
      assert.equal(selection.showMajorSelect(), false);
      assert.equal(selection.selectedRequirement(), base);
      selection.handleDepartmentChange(one);
      assert.equal(selection.selectedMajorOption()?.value, single.major);
      selection.handleDepartmentChange(many);
      assert.equal(selection.selectedMajorOption(), undefined);
      assert.equal(selection.selectedRequirement(), undefined);
      selection.handleMajorChange(selection.majorOptions()[1]);
      assert.equal(selection.selectedRequirement(), choices[3]);
      selection.handleYearChange(null);
      assert.equal(selection.selectedDepartmentOption(), undefined);
      assert.deepEqual(selection.majorOptions(), []);
      assert.deepEqual(changes, [
        undefined,
        base.id,
        single.id,
        undefined,
        choices[3].id,
        undefined,
      ]);
    } finally {
      dispose();
    }
  });
});

test("一覧の更新と保存済み選択の復元では再保存せず、新しい年度を選べる", () => {
  createRoot((dispose) => {
    try {
      const base = createTestRequirement(10);
      const [list, setList] = createSignal([base]);
      const selection = createRequirementSelection(list, () => assert.fail("再保存"));
      selection.restore(base);
      setList([base, { ...base, id: "requ_other", year: base.year + 1 }]);
      assert.deepEqual(
        selection.yearOptions().map((option) => option.value),
        [base.year + 1, base.year],
      );
      assert.equal(selection.selectedYearOption()?.value, base.year);
      assert.equal(selection.selectedRequirement(), base);
      selection.restore();
      assert.equal(selection.selectedYearOption(), undefined);
    } finally {
      dispose();
    }
  });
});

test("同じ年度・学類・専攻では復元時は保存済みのID、再選択時は最新のインポートを優先する", () => {
  createRoot((dispose) => {
    try {
      const bundled = { ...createTestRequirement(10), major: "専攻一" };
      const first = { ...bundled, id: "requ_first" };
      const latest = { ...bundled, id: "requ_latest" };
      const [list, setList] = createSignal([bundled, first]);
      const changes: (string | undefined)[] = [];
      const selection = createRequirementSelection(list, (req) => changes.push(req?.id));
      selection.restore(bundled);
      setList([bundled, first, latest]);
      assert.equal(selection.selectedRequirement(), bundled);
      selection.handleMajorChange(selection.majorOptions()[0]);
      assert.equal(selection.selectedRequirement(), latest);
      selection.restore(first);
      assert.equal(selection.selectedRequirement(), first);
      selection.handleDepartmentChange(selection.departmentOptions()[0]);
      assert.equal(selection.selectedRequirement(), latest);
      assert.deepEqual(changes, [latest.id, latest.id]);
      selection.restore(null);
      assert.equal(selection.selectedRequirement(), undefined);
    } finally {
      dispose();
    }
  });
});

test("専攻の選択を解除しても同じ学類の専攻なし要件を確定しない", () => {
  createRoot((dispose) => {
    try {
      const base = createTestRequirement(10);
      const major = { ...base, id: "requ_major", major: "専攻一" };
      const changes: (string | undefined)[] = [];
      const selection = createRequirementSelection(
        () => [base, major],
        (req) => changes.push(req?.id),
      );
      selection.restore(major);
      assert.equal(selection.selectedRequirement(), major);
      selection.handleMajorChange(null);
      assert.equal(selection.selectedMajorOption(), undefined);
      assert.equal(selection.selectedRequirement(), undefined);
      assert.deepEqual(changes, [undefined]);
    } finally {
      dispose();
    }
  });
});
