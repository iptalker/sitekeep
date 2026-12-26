/**
 * Pure mapping of the delivery plan (ISO-7) to Frappe Gantt timeline rows. The plan stores deadlines,
 * not work durations: a deliverable with two deadlines becomes a bar from the shared deadline to the
 * published one; a deliverable with one deadline or a milestone is a point.
 */
import {
  milestoneHeader,
  type DeliverableDto,
  type DeliverableDueState,
  type DeliverableStatus,
  type DeliveryMilestoneDto,
} from "@sitekeep/shared";

export type DeliveryPlanView = "table" | "timeline";
export type DeliveryTimelineZoom = "Day" | "Week" | "Month";
export type DeliveryTimelineTone = "blue" | "green" | "amber" | "red";

/** The fields of a Frappe Gantt timeline task that this view uses. */
export interface DeliveryTimelineTask {
  id: string;
  name: string;
  start: string;
  end: string;
  point?: boolean;
  progress?: number;
  tone?: DeliveryTimelineTone;
  late_days?: number;
  overdue?: boolean;
  status?: string;
  custom_class?: string;
}

export interface DeliveryTimelineLabels {
  statusText(status: DeliverableStatus): string;
  lateText(late: DeliverableDueState): string;
}

export interface DeliveryTimelineModel {
  tasks: DeliveryTimelineTask[];
  /** Dated or undated milestones and deliverables that could not be placed on the timeline. */
  undated: number;
}

const PROGRESS: Record<DeliverableStatus, number> = { not_started: 0, wip: 33, shared: 66, published: 100 };
const TONE: Record<DeliverableStatus, DeliveryTimelineTone | undefined> = {
  not_started: undefined,
  wip: "amber",
  shared: "blue",
  published: "green",
};

function dateOnly(value: string | null | undefined): string | null {
  const date = value?.slice(0, 10);
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

function utcDay(date: string): number {
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
}

/** Whole days between two YYYY-MM-DD dates (later minus earlier). */
export function calendarDaysBetween(earlier: string, later: string): number {
  return Math.round((utcDay(later) - utcDay(earlier)) / 86_400_000);
}

export function buildDeliveryTimeline(
  rows: readonly DeliverableDto[],
  milestones: readonly DeliveryMilestoneDto[],
  today: string,
  includeTeam: boolean,
  labels: DeliveryTimelineLabels,
): DeliveryTimelineModel {
  let undated = 0;
  const milestoneTasks: DeliveryTimelineTask[] = [];
  for (const milestone of milestones) {
    const date = dateOnly(milestone.dueDate);
    if (!date) {
      undated++;
      continue;
    }
    milestoneTasks.push({
      id: `milestone:${milestone.id}`,
      name: milestoneHeader(milestone),
      start: date,
      end: date,
      point: true,
      tone: "blue",
      custom_class: "delivery-timeline-milestone",
    });
  }
  milestoneTasks.sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));

  const deliverableTasks: DeliveryTimelineTask[] = [];
  for (const deliverable of rows) {
    const dates = [dateOnly(deliverable.dueShared), dateOnly(deliverable.duePublished)]
      .filter((date): date is string => !!date)
      .sort();
    if (!dates.length) {
      undated++;
      continue;
    }
    const start = dates[0]!;
    const end = dates[dates.length - 1]!;
    const lateDue = dateOnly(
      deliverable.late === "shared" ? deliverable.dueShared : deliverable.late === "published" ? deliverable.duePublished : null,
    );
    const lateDays = deliverable.late && lateDue ? Math.max(0, calendarDaysBetween(lateDue, dateOnly(today) ?? today)) : 0;
    const lateText = deliverable.late ? labels.lateText(deliverable.late) : null;
    const name = `${includeTeam && deliverable.teamName ? `${deliverable.teamName} · ` : ""}${deliverable.code} — ${deliverable.title}`;
    deliverableTasks.push({
      id: `deliverable:${deliverable.id}`,
      name,
      start,
      end,
      ...(start === end ? { point: true } : {}),
      progress: PROGRESS[deliverable.status],
      tone: deliverable.late ? "red" : TONE[deliverable.status],
      ...(lateDays > 0 ? { late_days: lateDays } : deliverable.late ? { overdue: true } : {}),
      status: [labels.statusText(deliverable.status), lateText].filter(Boolean).join(" · "),
    });
  }
  deliverableTasks.sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  return { tasks: [...milestoneTasks, ...deliverableTasks], undated };
}

/** The opening zoom for the dates visible in the plan. */
export function suggestDeliveryTimelineZoom(tasks: readonly DeliveryTimelineTask[]): DeliveryTimelineZoom {
  if (!tasks.length) return "Day";
  const days = tasks.flatMap((task) => [task.start, task.end]).map(utcDay);
  const span = Math.round((Math.max(...days) - Math.min(...days)) / 86_400_000);
  if (span > 365) return "Month";
  if (span > 75) return "Week";
  return "Day";
}
