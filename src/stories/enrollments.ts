import {
  isInProgress,
  isPassed,
  type Course,
  type CourseCatalog,
  type Grade,
  type UserCourseRecord,
} from "../types";

export const majorLabels = {
  "esys-ies": "工学システム学類 知的・機能工学システム主専攻",
  "esys-eme": "工学システム学類 エネルギー・メカニクス主専攻",
  "coins-software": "情報科学類 ソフトウェアサイエンス主専攻",
  "coins-isys": "情報科学類 情報システム主専攻",
  "coins-iim": "情報科学類 知能情報メディア主専攻",
};

export type Major = keyof typeof majorLabels;

export type Scenario =
  | "inProgress"
  | "empty"
  | "onTrack"
  | "shortTotal"
  | "missingRequired"
  | "pendingRequired"
  | "recognized"
  | "provisional"
  | "complete"
  | "completeWithPending"
  | "surplus";

// 判定対象のJSONから履修例を自動生成すると、必修の記載漏れまで正解としてしまう。
// この履修例の科目番号は2026年度版で固定し、年度更新で別の授業に置き換えない。
const related = "BB11011 BB11021 BB11161 BB11211 BB11251";
const coins = {
  professionalRequired: "GB19948 GB19958 GB19091 GB19101",
  professionalElectives:
    "GB20201 GB20301 GB20401 GB20601 GB30101 GB30201 GB30311 GB30411 GB30504 GB30601",
  professionalAdvanced: "GB31201 GB31401 GB31701 GB41104 GB41711 GB13312 GB13322",
  foundationRequired:
    "GA15211 GB10234 GA15311 GB10444 GA15111 GB19061 GA18212 GA18312 GB11964 GB11931 GB11956 GB10804 GB12017",
  foundationElectives: "GB11601 GB11621 GB12301 GB12601 GB12801 GB12812 GB13614",
  foundationOther: "GB12201 GB13024 GB13704 GA10101 GA10201 GA12111 GA12201 GA12301 GA12401",
  firstYearAndSports: "1118102 1227571 2107163 2107173 2207243 2207253",
  common: "31HG012 31KG012 31JG012 31LG012 6124101 6424102 6524102 1207011",
};
const esys = {
  professionalRequired: "FG19103 FG19113 FG19208 FG19218 FG18101 FG18102",
  professionalElectives: "FG11011 FG12011 FG12021 FG13403 FG17011 FG17031 FG17061",
  math: "FA01131 FA01231 FA01631 FA01731 FA01831 FA01331 FA01431 FA01531",
  physics: "FCB1201 FCB1241 FCB1291 FCB1321 FCB1361 FCB1381",
  foundation:
    "FG10651 FG10704 FG10724 FG10744 FG10764 FG10814 FG10834 FG10864 FG10911 FG10851 FG10784 FG10874 FG10904",
  firstYearAndSports: "1116102 1227471 2103143 2103153 2211263 2211273 2334303 2334313",
  common: "31HA012 31KA012 31JA012 31LA012 6116101 6416102 6516102 1207011 1210221",
};
export const examples: Record<Major, string[]> = {
  "coins-software": [...Object.values(coins), related, "GB26403 GB26503"],
  "coins-isys": [...Object.values(coins), related, "GB36403 GB36503"],
  "coins-iim": [...Object.values(coins), related, "GB46403 GB46503"],
  "esys-ies": [
    ...Object.values(esys),
    related,
    "FG20204 FG20214 FG29213 FG20222 FG20232 FG21261 FG21311",
    "FG24221 FG24241 FG24284 FG24301 FG24331 FG24341 FG24361 FG24371 FG24381 FG24391 FG24421 FG24434 FG24481 FG24491",
  ],
  "esys-eme": [
    ...Object.values(esys),
    related,
    "FG49873 FG49883 FG40354 FG40222 FG40232 FG41251 FG41581",
    "FG44361 FG44391 FG44411 FG44421 FG44691 FG44701 FG44731 FG45434 FG45441 FG45451 FG45581 FG45604 FG45721 FG45751 FG45774 FG45781",
  ],
};

const courseIndexes = new WeakMap<Course[], Map<string, Course>>();

/** @param courses 同じ年度の科目
 * @returns 科目番号から科目を引く共有索引 */
function indexCourses(courses: Course[]) {
  let index = courseIndexes.get(courses);
  if (!index) {
    index = new Map(courses.map((course) => [course.id, course]));
    courseIndexes.set(courses, index);
  }
  return index;
}

/**
 * @param catalog 開講年度別の公式KdB
 * @param major 2024年度入学の主専攻
 * @param scenario 確認する履修状況
 * @returns 2026年度KdBの科目を使った架空の履修記録
 */
export function scenarioRecords(
  catalog: CourseCatalog,
  major: Major,
  scenario: Scenario,
): UserCourseRecord[] {
  if (scenario === "empty") return [];

  const isCoins = major.startsWith("coins");
  const byId = indexCourses(catalog[2026] ?? []);
  const ids = examples[major].join(" ").split(" ");
  const missingRequired = isCoins ? "GB19061" : "FG18101";
  const extraCourse = "1401011";
  const provisional = isCoins ? "GA18212" : major === "esys-ies" ? "FG20222" : "FG40222";
  const surplus = isCoins
    ? ["BB11211", "BB11251"]
    : ["BB11211", "BB11251", "1210221", "FG17031", "FG17061"];

  /**
   * @param courseId 2026年度KdBの科目番号
   * @param grade 成績
   * @returns 指定した成績の履修記録
   */
  const record = (courseId: string, grade: Grade = "A"): UserCourseRecord => {
    const course = byId.get(courseId);
    if (!course) throw new Error(`KdBで履修例の科目を確認してください: ${courseId}`);
    return {
      id: courseId,
      courseId: grade === "認" ? "" : courseId,
      courseName: course.name,
      credits: course.credits,
      year: 2026,
      semester: "full",
      grade,
      category: "A",
      isPassed: isPassed(grade),
      isInProgress: isInProgress(grade),
    };
  };

  switch (scenario) {
    case "complete":
    case "completeWithPending":
    case "surplus": {
      const records = ids.map((id) => record(id));
      if (scenario !== "complete") {
        records.push(record(extraCourse, scenario === "surplus" ? "A" : "履修中"));
      }
      return records;
    }
    case "shortTotal":
      return ids.filter((id) => !surplus.includes(id)).map((id) => record(id));
    case "missingRequired":
    case "pendingRequired": {
      const records = ids.map((id) => record(id === missingRequired ? extraCourse : id));
      if (scenario === "pendingRequired") records.push(record(missingRequired, "履修中"));
      return records;
    }
    case "provisional":
      return ids.map((id) => record(id, id === provisional ? "認" : "A"));
    case "onTrack": {
      const pending = isCoins ? ["GB19948", "GB19958"] : ["FG19208", "FG19218"];
      return ids.map((id) => record(id, pending.includes(id) ? "履修中" : "A"));
    }
    case "inProgress": {
      const blocks = isCoins
        ? [
            coins.professionalElectives,
            coins.foundationRequired,
            coins.foundationElectives,
            coins.firstYearAndSports,
            coins.common,
          ]
        : [
            esys.professionalElectives,
            esys.math,
            esys.physics,
            esys.foundation,
            esys.firstYearAndSports,
            esys.common,
          ];
      const majorCourse = {
        "esys-ies": "FG20204",
        "esys-eme": "FG40354",
        "coins-software": "GB26403",
        "coins-isys": "GB36403",
        "coins-iim": "GB46403",
      }[major];
      const pending = isCoins
        ? ["GB20301", "GB11956", "GB11621", majorCourse]
        : ["FG11011", "FG17061", "FG10851", majorCourse];
      const failed = isCoins ? "GB10444" : "FA01831";
      return [...blocks, "BB11011", majorCourse]
        .join(" ")
        .split(" ")
        .map((id, index) => {
          if (pending.includes(id)) return record(id, "履修中");
          if (id === failed) return record(id, "D");
          return record(id, index % 3 === 0 ? "B" : "A");
        });
    }
    case "recognized": {
      const blocks = isCoins
        ? [coins.foundationRequired, coins.firstYearAndSports, coins.common]
        : [esys.math, esys.physics, esys.foundation, esys.firstYearAndSports, esys.common];
      const recognized = isCoins
        ? ["GA18212", "GA18312", "31HG012", "31KG012", "31JG012", "31LG012", "GB10234", "GB10444"]
        : ["FA01131", "FA01231", "31HA012", "31KA012", "31JA012", "31LA012", provisional];
      const regularIds = blocks
        .join(" ")
        .split(" ")
        .filter((id) => !recognized.includes(id));
      const rows = [
        ...regularIds.map((id) => record(id)),
        ...recognized.map((id) => record(id, "認")),
      ];
      return [
        ...rows,
        {
          ...record(provisional, "認"),
          id: "recognized-physics",
          courseName: "物理学特別講義",
          credits: 2,
        },
        {
          ...record(provisional, "認"),
          id: "recognized-workshop",
          courseName: "異文化交流実習",
          credits: 1,
        },
      ];
    }
  }
}
