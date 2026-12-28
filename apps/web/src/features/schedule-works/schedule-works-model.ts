/**
 * Pure model for the Frappe `timeline` works schedule: WBS tree → flat group/task rows,
 * dependency links and a separate read-only delivery-plan block.
 */
import type { ScheduleWorkDto } from "@sitekeep/shared";
import type { TimelineTask } from "frappe-gantt/timeline";
import type { DeliveryTimelineTask } from "../delivery-plan/delivery-plan-timeline";

export interface ScheduleGroupRow {
  type: "group";
  key: string;
  open: boolean;
  count: number;
  total: number;
  label_html: string;
  span?: { start: string; end: string; tasks: TimelineTask[] };
}

export interface ScheduleTaskRow {
  type: "task";
  task: TimelineTask;
  group: string | null;
}

export type ScheduleRow = ScheduleGroupRow | ScheduleTaskRow;

export interface ScheduleTimelineModel {
  rows: ScheduleRow[];
  tasks: TimelineTask[];
  groups: string[];
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function indent(depth: number): string {
  return `<span style="display:inline-block;width:${depth * 14}px"></span>`;
}

function nbsp(depth: number): string {
  return "\u00A0".repeat(depth * 3);
}

function byPosition(a: ScheduleWorkDto, b: ScheduleWorkDto): number {
  return a.position - b.position || a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

function spanOf(tasks: TimelineTask[]): { start: string; end: string; tasks: TimelineTask[] } | undefined {
  if (!tasks.length) return undefined;
  const starts = tasks.map((t) => t.start).sort();
  const ends = tasks.map((t) => t.end ?? t.start).sort();
  return { start: starts[0]!, end: ends[ends.length - 1]!, tasks };
}

function deliveryTask(t: DeliveryTimelineTask): TimelineTask {
  return {
    id: t.id,
    name: t.name,
    start: t.start,
    end: t.end,
    point: t.point,
    progress: t.progress,
    tone: t.tone,
    late_days: t.late_days,
    overdue: t.overdue,
    status: t.status,
    custom_class: ["delivery-row", t.custom_class, t.late_days ? "delivery-late" : "", t.tone ? `delivery-tone-${t.tone}` : ""]
      .filter(Boolean)
      .join(" "),
    editable: false,
    resizable: false,
  };
}

/**
 * @param closed group keys closed by the user (`wbs:<workId>`, `delivery`); all groups start open.
 */
export function buildScheduleModel(
  works: readonly ScheduleWorkDto[],
  delivery: readonly DeliveryTimelineTask[],
  {
    closed,
    editable,
    showDelivery,
    deliveryLabel,
  }: { closed: ReadonlySet<string>; editable: boolean; showDelivery: boolean; deliveryLabel: string },
): ScheduleTimelineModel {
  const byId = new Map(works.map((w) => [w.id, w]));
  const children = new Map<string | null, ScheduleWorkDto[]>();
  for (const w of works) {
    const parent = w.parentId && byId.has(w.parentId) && w.parentId !== w.id ? w.parentId : null;
    const list = children.get(parent) ?? [];
    list.push(w);
    children.set(parent, list);
  }
  for (const list of children.values()) list.sort(byPosition);

  const depth = new Map<string, number>();
  const getDepth = (id: string): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    let d = 1;
    const seen = new Set<string>();
    let p = byId.get(id)?.parentId ?? null;
    while (p && byId.has(p) && !seen.has(p)) {
      seen.add(p);
      d++;
      p = byId.get(p)?.parentId ?? null;
    }
    depth.set(id, d);
    return d;
  };

  const leafTasks = new Map<string, TimelineTask>();
  for (const w of works) if (!(children.get(w.id)?.length)) {
    leafTasks.set(
      w.id,
      {
        id: `work:${w.id}`,
        name: `${nbsp(getDepth(w.id))}${w.name}`,
        start: w.startDate,
        end: w.endDate,
        progress: w.progress,
        editable,
        resizable: editable,
        custom_class: "works-task",
      },
    );
  }
  for (const [id, task] of leafTasks) {
    const w = byId.get(id)!;
    task.depends_on = (w.dependsOn ?? []).filter((dep) => leafTasks.has(dep)).map((dep) => `work:${dep}`);
  }
  const descendantLeaves = (w: ScheduleWorkDto): ScheduleWorkDto[] => {
    const kids = children.get(w.id) ?? [];
    if (!kids.length) return [w];
    return kids.flatMap(descendantLeaves);
  };

  const rows: ScheduleRow[] = [];
  const groups: string[] = [];
  const added = new Set<string>();
  const add = (w: ScheduleWorkDto) => {
    if (added.has(w.id)) return;
    added.add(w.id);
    const kids = children.get(w.id) ?? [];
    if (!kids.length) {
      const task = leafTasks.get(w.id);
      if (task) rows.push({ type: "task", task, group: w.parentId && byId.has(w.parentId) ? `wbs:${w.parentId}` : null });
      return;
    }
    const key = `wbs:${w.id}`;
    groups.push(key);
    const leaves = descendantLeaves(w).map((x) => leafTasks.get(x.id)).filter((x): x is TimelineTask => !!x);
    const open = !closed.has(key);
    rows.push({
      type: "group",
      key,
      open,
      count: leaves.length,
      total: leaves.length,
      label_html: `${indent(getDepth(w.id) - 1)}${esc(w.name)}`,
      span: spanOf(leaves),
    });
    if (open) for (const k of kids) add(k);
  };
  for (const root of children.get(null) ?? []) add(root);

  const tasks = [...leafTasks.values()];
  if (showDelivery && delivery.length) {
    const planTasks = delivery.map(deliveryTask);
    tasks.push(...planTasks);
    groups.push("delivery");
    rows.push({
      type: "group",
      key: "delivery",
      open: !closed.has("delivery"),
      count: planTasks.length,
      total: planTasks.length,
      label_html: `${indent(0)}${esc(deliveryLabel)}`,
      span: spanOf(planTasks),
    });
    if (!closed.has("delivery")) {
      for (const task of planTasks) rows.push({ type: "task", task, group: "delivery" });
    }
  }
  return { rows, tasks, groups };
}
