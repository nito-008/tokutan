import Circle from "lucide-solid/icons/circle";
import CircleCheck from "lucide-solid/icons/circle-check";
import { type Component, createMemo, For, Show } from "solid-js";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "~/components/ui/accordion";
import { Badge } from "~/components/ui/badge";
import { Separator } from "~/components/ui/separator";
import { getSubcategoryLabel } from "~/lib/requirements/subcategory";
import type {
  CategoryStatus,
  GraduationRequirements,
  GroupStatus,
  MatchedCourse,
  RequirementGroup,
  RequirementSubcategory,
  SubcategoryStatus,
} from "~/types";

interface RequirementTreeProps {
  categoryStatuses: CategoryStatus[];
  unmatchedCourses?: MatchedCourse[];
  requirements?: GraduationRequirements;
  showGrades?: boolean;
}

const formatCreditDisplay = (earned: number, min: number, max?: number): string => {
  const range = max !== undefined ? `${min}~${max}` : `${min}`;
  return `${earned}/${range}単位`;
};

export const RequirementTree: Component<RequirementTreeProps> = (props) => {
  return (
    <Accordion multiple={true} collapsible class="w-full">
      <For each={props.categoryStatuses}>
        {(category) => (
          <AccordionItem value={category.categoryId}>
            <AccordionTrigger class="hover:no-underline">
              <div class="flex items-center gap-3 w-full">
                <StatusIcon isSatisfied={category.isSatisfied} />
                <span class="font-medium">{category.categoryName}</span>
                <span class="text-sm text-muted-foreground ml-auto mr-4">
                  {formatCreditDisplay(category.earnedCredits, category.requiredCredits)}
                </span>
              </div>
            </AccordionTrigger>
            <AccordionContent>
              <div class="pl-6 space-y-4">
                <For each={category.subcategoryStatuses}>
                  {(subcategory) => {
                    const definition = props.requirements?.categories
                      .find((c) => c.id === category.categoryId)
                      ?.subcategories.find((s) => s.id === subcategory.subcategoryId);

                    return (
                      <SubcategoryPanel
                        subcategory={subcategory}
                        definition={definition}
                        showGrades={props.showGrades}
                      />
                    );
                  }}
                </For>
              </div>
            </AccordionContent>
          </AccordionItem>
        )}
      </For>
      <Show when={props.unmatchedCourses}>
        <AccordionItem value="unmatched-courses">
          <AccordionTrigger class="hover:no-underline">
            <div class="flex items-center gap-3 w-full">
              <Circle class="size-4 text-gray-300" />
              <span class="font-medium">算入されなかった科目</span>
              <span class="text-sm text-muted-foreground ml-auto mr-4">
                {(props.unmatchedCourses ?? []).length}件
              </span>
            </div>
          </AccordionTrigger>
          <AccordionContent>
            <div class="pl-6 space-y-1">
              <For each={props.unmatchedCourses}>
                {(course) => <CourseItem course={course} showGrades={props.showGrades} />}
              </For>
              <Show when={(props.unmatchedCourses ?? []).length === 0}>
                <p class="text-sm text-muted-foreground">算入されなかった科目はありません</p>
              </Show>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Show>
    </Accordion>
  );
};

interface SubcategoryPanelProps {
  subcategory: SubcategoryStatus;
  definition?: RequirementSubcategory;
  showGrades?: boolean;
}

const SubcategoryPanel: Component<SubcategoryPanelProps> = (props) => {
  const groupDefinitions: RequirementGroup[] = props.definition?.groups ?? [];
  const hasCourseNamesRule = (group?: RequirementGroup): boolean => {
    return Array.isArray(group?.includeRules?.courseNames);
  };

  return (
    <div class="border border-border rounded-xl p-3 space-y-4">
      <div class="flex items-center gap-3">
        <StatusIcon isSatisfied={props.subcategory.isSatisfied} />
        <span class="font-medium text-sm">
          {getSubcategoryLabel(props.subcategory.subcategoryType)}
        </span>
        <span class="text-xs text-muted-foreground ml-auto mr-4">
          {formatCreditDisplay(
            props.subcategory.earnedCredits,
            props.subcategory.requiredCredits,
            props.subcategory.maxCredits,
          )}
        </span>
      </div>

      <Show when={props.definition?.notes}>
        <p class="text-sm text-muted-foreground">{props.definition?.notes}</p>
      </Show>
      <div class="space-y-4">
        {props.subcategory.subcategoryType === "required" ? (
          <div class="space-y-4">
            <Show
              when={props.subcategory.groupStatuses.length > 0}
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
                {(groupStatus) => {
                  const groupDefinition = groupDefinitions.find(
                    (group) => group.id === groupStatus.groupId,
                  );
                  const showHeader = !hasCourseNamesRule(groupDefinition);
                  return (
                    <ConditionBlock
                      groupStatus={groupStatus}
                      groupDefinition={groupDefinition}
                      showHeader={showHeader}
                      showGrades={props.showGrades}
                    />
                  );
                }}
              </For>
            </Show>
          </div>
        ) : (
          <div class="space-y-4">
            <For each={props.subcategory.groupStatuses}>
              {(groupStatus) => (
                <ConditionBlock
                  groupStatus={groupStatus}
                  groupDefinition={groupDefinitions.find(
                    (group) => group.id === groupStatus.groupId,
                  )}
                  showGrades={props.showGrades}
                />
              )}
            </For>
          </div>
        )}
      </div>
    </div>
  );
};

interface ConditionBlockProps {
  groupStatus: GroupStatus;
  groupDefinition?: RequirementGroup;
  showHeader?: boolean;
  showGrades?: boolean;
}

const ConditionBlock: Component<ConditionBlockProps> = (props) => {
  const description = formatGroupConditionLabel(props.groupDefinition);

  return (
    <div class="space-y-2">
      <Show when={props.showHeader !== false}>
        <div class="flex items-center gap-3 text-sm">
          <StatusIcon isSatisfied={props.groupStatus.isSatisfied} />
          <span class="whitespace-pre-line">{description}</span>
          <span class="text-xs text-muted-foreground ml-auto mr-4">
            {formatCreditDisplay(
              props.groupStatus.earnedCredits,
              props.groupStatus.requiredCredits,
              props.groupStatus.maxCredits,
            )}
          </span>
        </div>
        <Separator />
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

const formatGroupConditionLabel = (group?: RequirementGroup): string => {
  if (!group) {
    return "条件情報なし";
  }

  const rules = group.includeRules;
  const exclude = group.excludeRules;

  // Include conditions
  const prefixNames = (rules?.prefixes ?? []).filter(Boolean);
  const specificCourseNames = (rules?.courseNames ?? []).filter(Boolean);
  const categoryNames = (rules?.categories ?? []).flatMap((cat) => {
    if (cat.minorCategory) return [cat.minorCategory];
    if (cat.middleCategory) return [cat.middleCategory];
    if (cat.majorCategory) return [cat.majorCategory];
    return [];
  });

  // Exclude conditions
  const excludePrefixes = (exclude?.prefixes ?? []).filter(Boolean);
  const excludeCourseNames = (exclude?.courseNames ?? []).filter(Boolean);
  const excludeCategoryNames = (exclude?.categories ?? []).flatMap((cat) => {
    if (cat.minorCategory) return [cat.minorCategory];
    if (cat.middleCategory) return [cat.middleCategory];
    if (cat.majorCategory) return [cat.majorCategory];
    return [];
  });

  const parts: string[] = [];

  // Include conditions
  if (prefixNames.length) {
    parts.push(`「${prefixNames.join(", ")}」で始まる科目`);
  }

  if (categoryNames.length) {
    const categoryText = categoryNames.join("、");
    parts.push(parts.length ? `\n${categoryText}` : categoryText);
  }

  if (specificCourseNames.length) {
    parts.push(specificCourseNames.join("、"));
  }

  if (rules?.allowedPrefixes?.length)
    parts.push(`科目番号は${rules.allowedPrefixes.join("・")}で始まるものに限る`);
  if (rules?.maxCoursesPerCategory) parts.push(`各区分${rules.maxCoursesPerCategory}科目まで`);
  for (const alternative of group.alternativeRules ?? []) {
    parts.push(`または ${formatGroupConditionLabel({ id: group.id, includeRules: alternative })}`);
  }
  // Exclude conditions
  const excludeParts: string[] = [];
  if (excludePrefixes.length) {
    excludeParts.push(`「${excludePrefixes.join(", ")}」で始まる科目`);
  }
  if (excludeCategoryNames.length) {
    excludeParts.push(excludeCategoryNames.join("、"));
  }
  if (excludeCourseNames.length) {
    excludeParts.push(excludeCourseNames.join("、"));
  }

  if (excludeParts.length > 0) {
    parts.push(`除外: ${excludeParts.join("、")}`);
  }

  return parts.length > 0 ? parts.join(" ・ ") : `グループ ${group.id}`;
};

const CourseItem: Component<{ course: MatchedCourse; showGrades?: boolean }> = (props) => {
  return (
    <div class="flex items-center gap-2 text-sm py-1">
      <StatusIcon
        isSatisfied={props.course.isPassed}
        isInProgress={props.course.isInProgress}
        isUnregistered={props.course.isUnregistered}
      />
      <span class={props.course.isUnregistered ? "text-muted-foreground" : ""}>
        {props.course.courseName}
      </span>
      <span class="text-xs text-muted-foreground">
        {props.course.courseId || (props.course.grade === "認" ? "認定・番号なし" : "")}
      </span>
      <span class="text-muted-foreground">({props.course.credits}単位)</span>
      <GradeBadge
        grade={props.course.grade}
        showGrades={props.showGrades ?? true}
        isPassed={props.course.isPassed}
        isInProgress={props.course.isInProgress}
        isUnregistered={props.course.isUnregistered}
      />
    </div>
  );
};

const StatusIcon: Component<{
  isSatisfied: boolean;
  isInProgress?: boolean;
  isUnregistered?: boolean;
}> = (props) => {
  if (props.isUnregistered) {
    return <Circle class="size-4 text-gray-300" />;
  }
  if (props.isInProgress) {
    return <Circle class="size-4 text-blue-500 fill-blue-500" />;
  }
  return props.isSatisfied ? (
    <CircleCheck class="size-4 text-green-500" />
  ) : (
    <Circle class="size-4 text-yellow-500 fill-yellow-500" />
  );
};

const GradeBadge: Component<{
  grade: string;
  showGrades: boolean;
  isPassed: boolean;
  isInProgress?: boolean;
  isUnregistered?: boolean;
}> = (props) => {
  const variants: Record<string, string> = {
    "A+": "bg-green-500",
    A: "bg-lime-500",
    B: "bg-yellow-500",
    C: "bg-orange-500",
    D: "bg-red-500",
    F: "bg-red-600",
    P: "bg-purple-500",
    認: "bg-purple-500",
    履修中: "bg-blue-500",
    未履修: "bg-gray-400",
  };

  const badgeInfo = createMemo(() => {
    const isFailedGrade = props.grade === "D" || props.grade === "F";
    let label = props.grade;
    let useKeifont = false;
    let colorClass = variants[props.grade] || "bg-gray-500";

    if (!props.showGrades) {
      if (isFailedGrade) {
        label = "らくたん！";
        useKeifont = true;
        colorClass = "bg-red-500";
      } else if (props.isUnregistered) {
        label = "みりしゅう！";
        useKeifont = true;
        colorClass = "bg-gray-400";
      } else if (props.isInProgress) {
        label = "りしゅうちゅう！";
        useKeifont = true;
        colorClass = "bg-blue-500";
      } else if (props.isPassed) {
        label = "とくたん！";
        useKeifont = true;
        colorClass = "bg-green-500";
      }
    }

    return { label, useKeifont, colorClass };
  });

  return (
    <Badge
      class={`${badgeInfo().colorClass} text-white text-xs${
        badgeInfo().useKeifont ? " font-keifont" : ""
      }`}
    >
      {badgeInfo().label}
    </Badge>
  );
};
