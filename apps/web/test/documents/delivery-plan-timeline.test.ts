import { describe, expect, it } from "vitest";
import type { DeliverableDto, DeliveryMilestoneDto } from "@sitekeep/shared";
import {
  buildDeliveryTimeline,
  calendarDaysBetween,
  suggestDeliveryTimelineZoom,
} from "../../src/features/delivery-plan/delivery-plan-timeline";

function deliverable(patch: Partial<DeliverableDto>): DeliverableDto {
  return {
    id: "d1",
    teamId: "t1",
    teamName: "Architecture",
    code: "P-ARC-001",
    title: "Floor plans",
    discipline: null,
    docType: null,
    targets: [],
    dueShared: null,
    duePublished: null,
    notes: null,
    status: "not_started",
    late: null,
    registered: false,
    document: null,
    canEdit: false,
    ...patch,
  };
}

const labels = { statusText: (s: string) => `status:${s}`, lateText: (l: string) => `late:${l}` };

describe("delivery plan timeline model", () => {
  it("maps dated milestones and two-deadline deliverables to dated rows", () => {
    const milestones: DeliveryMilestoneDto[] = [
      { id: "m1", code: "M1", name: "Coordination", dueDate: "2026-02-10", position: 0 },
      { id: "m2", code: "M2", name: "Handover", dueDate: "2026-03-01", position: 1 },
      { id: "m3", code: null, name: "Undated", dueDate: null, position: 2 },
    ];
    const model = buildDeliveryTimeline(
      [deliverable({ dueShared: "2026-01-15", duePublished: "2026-02-20", status: "shared" })],
      milestones,
      "2026-01-10",
      true,
      labels,
    );
    expect(model.undated).toBe(1);
    expect(model.tasks[0]).toMatchObject({ id: "milestone:m1", name: "M1 · Coordination", point: true, tone: "blue" });
    expect(model.tasks[1]).toMatchObject({ id: "milestone:m2", point: true });
    expect(model.tasks[2]).toMatchObject({
      id: "deliverable:d1",
      name: "Architecture · P-ARC-001 — Floor plans",
      start: "2026-01-15",
      end: "2026-02-20",
      progress: 66,
      tone: "blue",
      status: "status:shared",
    });
    expect(model.tasks[2]!.point).toBeUndefined();
  });

  it("uses a point for one deadline and counts days late from the missed deadline", () => {
    const model = buildDeliveryTimeline(
      [deliverable({ dueShared: "2026-01-01", status: "wip", late: "shared" })],
      [],
      "2026-01-11",
      false,
      labels,
    );
    expect(model.tasks[0]).toMatchObject({
      start: "2026-01-01",
      end: "2026-01-01",
      point: true,
      late_days: 10,
      tone: "red",
      progress: 33,
      status: "status:wip · late:shared",
    });
    expect(model.tasks[0]!.name).not.toContain("Architecture");
    expect(model.tasks[0]!.name).toBe("P-ARC-001 — Floor plans");
  });

  it("counts deliverables without dates instead of drawing them", () => {
    const model = buildDeliveryTimeline([deliverable({ id: "d1" }), deliverable({ id: "d2", duePublished: "2026-05-01" })], [], "2026-01-01", false, labels);
    expect(model.undated).toBe(1);
    expect(model.tasks).toHaveLength(1);
    expect(model.tasks[0]).toMatchObject({ id: "deliverable:d2", point: true, start: "2026-05-01" });
  });

  it("picks a starting zoom from the date span and counts calendar days in UTC", () => {
    const task = (start: string, end = start) => ({ id: start, name: start, start, end });
    expect(suggestDeliveryTimelineZoom([task("2026-01-01", "2026-01-20")])).toBe("Day");
    expect(suggestDeliveryTimelineZoom([task("2026-01-01", "2026-04-20")])).toBe("Week");
    expect(suggestDeliveryTimelineZoom([task("2026-01-01", "2027-06-20")])).toBe("Month");
    expect(calendarDaysBetween("2026-01-01", "2026-01-11")).toBe(10);
  });
});
