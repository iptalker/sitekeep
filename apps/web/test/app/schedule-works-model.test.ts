import { describe, expect, it } from "vitest";
import type { ScheduleWorkDto } from "@sitekeep/shared";
import { buildScheduleModel } from "../../src/features/schedule-works/schedule-works-model";

const work = (id: string, parentId: string | null, position: number, extra: Partial<ScheduleWorkDto> = {}): ScheduleWorkDto => ({
  id,
  projectId: "p",
  name: id,
  startDate: "2027-01-01",
  endDate: "2027-01-05",
  progress: 0,
  assignee: null,
  status: null,
  notes: null,
  parentId,
  dependsOn: [],
  position,
  createdAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T00:00:00.000Z",
  ...extra,
});

describe("schedule-works-model", () => {
  const works = [
    work("phase", null, 0),
    work("sub", "phase", 0),
    work("leaf-a", "sub", 0, { dependsOn: ["leaf-b"] }),
    work("leaf-b", "sub", 1),
    work("other", null, 1),
  ];

  it("builds a WBS of groups and leaf tasks with dependency ids", () => {
    const model = buildScheduleModel(works, [], { closed: new Set(), editable: true, showDelivery: true, deliveryLabel: "План выдачи" });
    const groups = model.rows.filter((r) => r.type === "group");
    expect(groups.map((g) => g.key)).toEqual(["wbs:phase", "wbs:sub"]);
    const leaf = model.tasks.find((t) => t.id === "work:leaf-a")!;
    expect(leaf.name.trim()).toBe("leaf-a");
    expect(leaf.name.startsWith("\u00A0")).toBe(true);
    expect(leaf.depends_on).toEqual(["work:leaf-b"]);
    expect(leaf.editable).toBe(true);
    expect(model.rows.filter((r) => r.type === "task")).toHaveLength(3);
  });

  it("hides descendants of a closed group and keeps the group count", () => {
    const model = buildScheduleModel(works, [], { closed: new Set(["wbs:sub"]), editable: true, showDelivery: false, deliveryLabel: "План выдачи" });
    expect(model.rows.some((r) => r.type === "task" && r.task.id === "work:leaf-a")).toBe(false);
    expect(model.rows.find((r) => r.type === "group" && r.key === "wbs:sub")).toMatchObject({ open: false, count: 2 });
  });

  it("puts delivery-plan rows in their own read-only group", () => {
    const model = buildScheduleModel(
      works,
      [{ id: "delivery:d1", name: "Deliverable", start: "2027-01-02", end: "2027-01-04", progress: 33, tone: "blue" }],
      { closed: new Set(), editable: true, showDelivery: true, deliveryLabel: "План выдачи" },
    );
    const delivery = model.rows.find((r) => r.type === "group" && r.key === "delivery");
    expect(delivery).toMatchObject({ type: "group", open: true, count: 1 });
    expect((delivery as { label_html: string }).label_html).toContain("План выдачи");
    const task = model.tasks.find((t) => t.id === "delivery:d1") as typeof model.tasks[number] | undefined;
    expect(task).toMatchObject({ editable: false, resizable: false });
  });
});
