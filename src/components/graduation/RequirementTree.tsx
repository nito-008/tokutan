import BadgeCheck from "lucide-solid/icons/badge-check";
import Circle from "lucide-solid/icons/circle";
import CircleCheck from "lucide-solid/icons/circle-check";
import { type Component, createMemo, createUniqueId, For, Match, Show, Switch } from "solid-js";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "~/components/ui/accordion";
import { Badge } from "~/components/ui/badge";
import { Separator } from "~/components/ui/separator";
import { getGroupCondition } from "~/lib/requirements/condition";
import { reviewCourses } from "~/lib/requirements/credits";
import { getSubcategoryLabel } from "~/lib/requirements/subcategory";
import type {
  CategoryStatus,
  GraduationRequirements,
  GroupStatus,
  MatchedCourse,
  RequirementSubcategory,
  SubcategoryStatus,
} from "~/types";
import { cn } from "~/lib/utils";
import { ConditionPopover, ReviewPopover } from "./ConditionPopover";
import { CourseRow } from "./CourseRow";
import { CreditLine } from "./CreditLine";

interface RequirementTreeProps {
  categoryStatuses: CategoryStatus[];
  unmatchedCourses?: MatchedCourse[];
  requirements?: GraduationRequirements;
  showGrades?: boolean;
}

/** @param props 卒業要件と判定結果
 * @returns 区分別に開閉できる判定一覧 */
export const RequirementTree: Component<RequirementTreeProps> = (props) => {
  const definitions = createMemo(() => {
    const index = new Map<string, Map<string, RequirementSubcategory>>();
    for (const category of props.requirements?.categories ?? []) {
      index.set(category.id, new Map(category.subcategories.map((sub) => [sub.id, sub])));
    }
    return index;
  });
  return (
    <Accordion multiple={true} collapsible class="w-full">
      <For each={props.categoryStatuses}>
        {(category) => (
          <AccordionItem value={category.categoryId}>
            <CategoryHeader category={category} />
            <AccordionContent>
              <div class="sm:pl-6 space-y-4">
                <For each={category.subcategoryStatuses}>
                  {(subcategory) => (
                    <SubcategoryPanel
                      subcategory={subcategory}
                      definition={definitions()
                        .get(category.categoryId)
                        ?.get(subcategory.subcategoryId)}
                      showGrades={props.showGrades}
                    />
                  )}
                </For>
              </div>
            </AccordionContent>
          </AccordionItem>
        )}
      </For>
      <Show when={props.unmatchedCourses}>
        <AccordionItem value="unmatched-courses">
          <AccordionTrigger class="hover:no-underline">
            <div class="grid w-full min-w-0 grid-cols-status items-baseline gap-2 text-left">
              <span class="line-icon">
                <Circle class="size-4 text-status-empty" />
              </span>
              <span class="min-w-0 font-medium wrap-anywhere">該当しない科目</span>
              <span class="whitespace-nowrap text-right text-sm tabular-nums text-muted-foreground">
                {(props.unmatchedCourses ?? []).length}件
              </span>
            </div>
          </AccordionTrigger>
          <AccordionContent>
            <div class="space-y-1 sm:pl-6">
              <For each={props.unmatchedCourses}>
                {(course) => <CourseItem course={course} showGrades={props.showGrades} />}
              </For>
              <Show when={(props.unmatchedCourses ?? []).length === 0}>
                <p class="text-sm text-muted-foreground">該当しない科目はありません</p>
              </Show>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Show>
    </Accordion>
  );
};

/**
 * @param props 区分の判定結果
 * @returns 開閉ボタンと、折り畳み中も操作できる要確認ボタン
 */
const CategoryHeader: Component<{ category: CategoryStatus }> = (props) => {
  const courses = createMemo(() => reviewCourses(props.category));
  const triggerId = createUniqueId();
  const line = (id?: string) => (
    <div class="flex w-full min-w-0 items-start gap-2">
      <span class="line-icon">
        <StatusIcon isSatisfied={props.category.isSatisfied} />
      </span>
      <CreditLine
        label={props.category.categoryName}
        credits={props.category}
        reviewCourses={courses()}
        triggerId={id}
      />
    </div>
  );

  return (
    <Show
      when={courses().length > 0}
      fallback={<AccordionTrigger class="hover:no-underline">{line()}</AccordionTrigger>}
    >
      <div class="grid grid-cols-1 [&>h3]:col-start-1 [&>h3]:row-start-1">
        <AccordionTrigger
          id={triggerId}
          aria-labelledby={`${triggerId}-label ${triggerId}-details`}
          class="justify-end hover:no-underline"
        />
        <div class="pointer-events-none relative col-start-1 row-start-1 py-4 pr-8 font-medium [&_button]:pointer-events-auto">
          {line(triggerId)}
        </div>
      </div>
    </Show>
  );
};

interface SubcategoryPanelProps {
  subcategory: SubcategoryStatus;
  definition?: RequirementSubcategory;
  showGrades?: boolean;
}

/** @param props 小区分の定義と判定結果
 * @returns 条件別の判定内容 */
const SubcategoryPanel: Component<SubcategoryPanelProps> = (props) => {
  const isRequired = () => props.subcategory.subcategoryType === "required";
  const label = () => getSubcategoryLabel(props.subcategory.subcategoryType);
  const conditions = createMemo(() => {
    const definition = props.definition;
    const indices = new Map(definition?.groups.map((group, index) => [group.id, index]));
    return props.subcategory.groupStatuses.map((status) => {
      const index = indices.get(status.groupId);
      return definition && index !== undefined
        ? getGroupCondition(definition, index)
        : { label: "条件情報なし", rows: [] };
    });
  });
  const unnamedSections = createMemo(() =>
    conditions()
      .filter((condition) => !condition.label && condition.rows.length > 0)
      .map((condition) => condition.rows),
  );
  const unnamedLabel = () =>
    conditions().some((condition) => condition.label)
      ? `${label()}（見出しのない科目群）`
      : label();

  return (
    <div class="border border-border rounded-xl p-3 space-y-4">
      <div class="flex min-w-0 items-start gap-2 text-sm font-medium">
        <CreditLine
          label={label()}
          credits={props.subcategory}
          labelIcon={<StatusIcon isSatisfied={props.subcategory.isSatisfied} />}
          labelSuffix={
            unnamedSections().length > 0 ? (
              <ConditionPopover sections={unnamedSections()} label={unnamedLabel()} class="ml-2" />
            ) : undefined
          }
        />
      </div>

      <div class="space-y-4 [&>[data-unnamed]:has(+[data-unnamed])]:mb-1">
        <Show
          when={!isRequired() || props.subcategory.groupStatuses.length > 0}
          fallback={
            <div class="space-y-2">
              <Separator />
              <div class="space-y-1">
                <For each={props.subcategory.matchedCourses}>
                  {(course) => <CourseItem course={course} showGrades={props.showGrades} />}
                </For>
                <Show when={props.subcategory.matchedCourses.length === 0}>
                  <p class="text-sm text-muted-foreground">該当する科目がありません</p>
                </Show>
              </div>
            </div>
          }
        >
          <For each={props.subcategory.groupStatuses}>
            {(groupStatus, index) => (
              <ConditionBlock
                groupStatus={groupStatus}
                condition={conditions()[index()]}
                showGrades={props.showGrades}
              />
            )}
          </For>
        </Show>
      </div>
    </div>
  );
};

interface ConditionBlockProps {
  groupStatus: GroupStatus;
  condition: ReturnType<typeof getGroupCondition>;
  showGrades?: boolean;
}

/** @param props 科目群と条件
 * @returns 条件と該当科目の一覧 */
const ConditionBlock: Component<ConditionBlockProps> = (props) => {
  return (
    <div data-unnamed={props.condition.label ? undefined : ""} class="space-y-2">
      <Show when={props.condition.label}>
        {(label) => (
          <>
            <CreditLine
              label={label()}
              credits={props.groupStatus}
              labelSuffix={
                props.condition.rows.length > 0 ? (
                  <ConditionPopover sections={[props.condition.rows]} label={label()} />
                ) : undefined
              }
            />
            <Separator />
          </>
        )}
      </Show>
      <div class="space-y-1">
        <For each={props.groupStatus.matchedCourses}>
          {(course) => <CourseItem course={course} showGrades={props.showGrades} />}
        </For>
        <Show when={props.groupStatus.matchedCourses.length === 0}>
          <p class="text-sm text-muted-foreground">該当する科目がありません</p>
        </Show>
      </div>
    </div>
  );
};

const CourseItem: Component<{ course: MatchedCourse; showGrades?: boolean }> = (props) => {
  const grade = () => (
    <GradeBadge
      grade={props.course.grade}
      showGrades={props.showGrades ?? true}
      isPassed={props.course.isPassed}
      isInProgress={props.course.isInProgress}
      isUnregistered={props.course.isUnregistered}
    />
  );

  return (
    <CourseRow
      id={props.course.courseId}
      name={props.course.courseName}
      credits={props.course.credits}
      muted={props.course.isUnregistered}
      icon={
        <StatusIcon
          isSatisfied={props.course.isPassed}
          isInProgress={props.course.isInProgress}
          isUnregistered={props.course.isUnregistered}
          isRecognized={props.course.grade === "認"}
        />
      }
      grade={
        <Show when={props.course.needsReview} fallback={grade()}>
          <div class="inline-flex shrink-0 items-center">
            {grade()}
            <ReviewPopover label={props.course.courseName} />
          </div>
        </Show>
      }
    />
  );
};

/** @param props 認定・履修・充足の状態
 * @returns 優先順位に応じたアイコン */
const StatusIcon: Component<{
  isSatisfied: boolean;
  isInProgress?: boolean;
  isUnregistered?: boolean;
  isRecognized?: boolean;
}> = (props) => {
  return (
    <Switch fallback={<Circle class="size-4 text-status-incomplete fill-current" />}>
      <Match when={props.isRecognized}>
        <BadgeCheck class="size-4 text-grade-pass" />
      </Match>
      <Match when={props.isUnregistered}>
        <Circle class="size-4 text-status-empty" />
      </Match>
      <Match when={props.isInProgress}>
        <Circle class="size-4 text-status-enrolled fill-current" />
      </Match>
      <Match when={props.isSatisfied}>
        <CircleCheck class="size-4 text-status-passed" />
      </Match>
    </Switch>
  );
};

const gradeClasses: Record<string, string> = {
  "A+": "bg-status-passed",
  A: "bg-grade-a",
  B: "bg-grade-b",
  C: "bg-grade-c",
  D: "bg-grade-d",
  F: "bg-grade-f",
  P: "bg-grade-pass",
  認: "bg-grade-pass",
  履修中: "bg-status-enrolled",
  未履修: "bg-grade-unregistered",
};

/** @param props 成績と表示設定
 * @returns 評価に応じたバッジ */
const GradeBadge: Component<{
  grade: string;
  showGrades: boolean;
  isPassed: boolean;
  isInProgress?: boolean;
  isUnregistered?: boolean;
}> = (props) => {
  const badgeInfo = createMemo(() => {
    const isFailedGrade = props.grade === "D" || props.grade === "F";
    let label = props.grade;
    let useKeifont = false;
    let colorClass = gradeClasses[props.grade] || "bg-grade-unknown";

    if (!props.showGrades) {
      if (isFailedGrade) {
        label = "らくたん！";
        useKeifont = true;
        colorClass = "bg-grade-d";
      } else if (props.isUnregistered) {
        label = "みりしゅう！";
        useKeifont = true;
        colorClass = "bg-grade-unregistered";
      } else if (props.isInProgress) {
        label = "りしゅうちゅう！";
        useKeifont = true;
        colorClass = "bg-status-enrolled";
      } else if (props.grade === "認") {
        label = "にんてい！";
        useKeifont = true;
      } else if (props.isPassed) {
        label = "とくたん！";
        useKeifont = true;
        colorClass = "bg-status-passed";
      }
    }

    return { label, useKeifont, colorClass };
  });

  return (
    <Badge
      data-field="grade"
      class={cn(
        "whitespace-nowrap text-grade-foreground",
        badgeInfo().colorClass,
        badgeInfo().useKeifont && "font-keifont",
      )}
    >
      {badgeInfo().label}
    </Badge>
  );
};
