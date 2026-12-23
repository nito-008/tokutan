import ChevronDown from "lucide-solid/icons/chevron-down";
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
import { getGroupCondition } from "~/lib/requirements/condition";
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
import { CourseRow } from "./CourseRow";
import { CreditLine } from "./CreditLine";

interface RequirementTreeProps {
  categoryStatuses: CategoryStatus[];
  unmatchedCourses?: MatchedCourse[];
  requirements?: GraduationRequirements;
  showGrades?: boolean;
}

export const RequirementTree: Component<RequirementTreeProps> = (props) => {
  return (
    <Accordion multiple={true} collapsible class="w-full">
      <For each={props.categoryStatuses}>
        {(category) => (
          <AccordionItem value={category.categoryId}>
            <AccordionTrigger class="hover:no-underline">
              <div class="flex w-full min-w-0 items-start gap-2">
                <span class="line-icon">
                  <StatusIcon isSatisfied={category.isSatisfied} />
                </span>
                <CreditLine label={category.categoryName} credits={category} />
              </div>
            </AccordionTrigger>
            <AccordionContent>
              <div class="sm:pl-6 space-y-4">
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

interface SubcategoryPanelProps {
  subcategory: SubcategoryStatus;
  definition?: RequirementSubcategory;
  showGrades?: boolean;
}

const SubcategoryPanel: Component<SubcategoryPanelProps> = (props) => {
  const isRequired = () => props.subcategory.subcategoryType === "required";

  return (
    <div class="border border-border rounded-xl p-3 space-y-4">
      <div class="flex min-w-0 items-start gap-2 text-sm font-medium">
        <span class="line-icon">
          <StatusIcon isSatisfied={props.subcategory.isSatisfied} />
        </span>
        <CreditLine
          label={getSubcategoryLabel(props.subcategory.subcategoryType)}
          credits={props.subcategory}
        />
      </div>

      <div class="space-y-4">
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
            {(groupStatus) => (
              <ConditionBlock
                groupStatus={groupStatus}
                definition={props.definition}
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
  definition?: RequirementSubcategory;
  showGrades?: boolean;
}

const ConditionBlock: Component<ConditionBlockProps> = (props) => {
  const condition = createMemo(() => {
    const definition = props.definition;
    const index = definition?.groups.findIndex((group) => group.id === props.groupStatus.groupId);
    return definition && index !== undefined && index >= 0
      ? getGroupCondition(definition, index)
      : { label: "条件情報なし", rows: [] };
  });

  return (
    <div class="space-y-2">
      <Show when={condition().label}>
        {(label) => <CreditLine label={label()} credits={props.groupStatus} />}
      </Show>
      <Show when={condition().rows.length > 0}>
        <details class="group text-xs text-muted-foreground">
          <summary class="flex w-fit cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden">
            <ChevronDown class="size-3 shrink-0 group-open:rotate-180" aria-hidden="true" />
            <span class="group-open:hidden">算入条件を見る</span>
            <span class="hidden group-open:inline">算入条件を閉じる</span>
          </summary>
          <dl class="mt-2 space-y-2 rounded-md bg-muted/30 p-3 text-foreground">
            <For each={condition().rows}>
              {(row) => (
                <div class="min-w-0 space-y-1 sm:grid sm:grid-cols-condition sm:gap-2 sm:space-y-0">
                  <dt class="font-medium wrap-anywhere">{row.label}</dt>
                  <dd class="min-w-0 whitespace-pre-line wrap-anywhere">{row.value}</dd>
                </div>
              )}
            </For>
          </dl>
        </details>
      </Show>
      <Show when={condition().label}>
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

const CourseItem: Component<{ course: MatchedCourse; showGrades?: boolean }> = (props) => {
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
        />
      }
      grade={
        <GradeBadge
          grade={props.course.grade}
          showGrades={props.showGrades ?? true}
          isPassed={props.course.isPassed}
          isInProgress={props.course.isInProgress}
          isUnregistered={props.course.isUnregistered}
        />
      }
    />
  );
};

const StatusIcon: Component<{
  isSatisfied: boolean;
  isInProgress?: boolean;
  isUnregistered?: boolean;
}> = (props) => {
  if (props.isUnregistered) {
    return <Circle class="size-4 text-status-empty" />;
  }
  if (props.isInProgress) {
    return <Circle class="size-4 text-status-enrolled fill-current" />;
  }
  return props.isSatisfied ? (
    <CircleCheck class="size-4 text-status-passed" />
  ) : (
    <Circle class="size-4 text-status-incomplete fill-current" />
  );
};

const GradeBadge: Component<{
  grade: string;
  showGrades: boolean;
  isPassed: boolean;
  isInProgress?: boolean;
  isUnregistered?: boolean;
}> = (props) => {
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
