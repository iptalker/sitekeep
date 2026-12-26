/**
 * Read-only delivery-deadline overview on top of Frappe Gantt's timeline (MIT).
 * Editing stays in the table's deliverable/milestone dialogs; dragging is deliberately not enabled.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Timeline, type TimelineTask } from "frappe-gantt/timeline";
import "frappe-gantt/timeline.css";
import type { DeliverableDto, DeliveryMilestoneDto } from "@sitekeep/shared";
import {
  buildDeliveryTimeline,
  suggestDeliveryTimelineZoom,
  type DeliveryTimelineZoom,
} from "./delivery-plan-timeline";

const ZOOMS: DeliveryTimelineZoom[] = ["Day", "Week", "Month"];
const ZOOM_KEY: Record<DeliveryTimelineZoom, "zoomDay" | "zoomWeek" | "zoomMonth"> = {
  Day: "zoomDay",
  Week: "zoomWeek",
  Month: "zoomMonth",
};

export function DeliveryPlanTimeline({
  rows,
  milestones,
  today,
  includeTeam,
}: {
  rows: readonly DeliverableDto[];
  milestones: readonly DeliveryMilestoneDto[];
  today: string;
  includeTeam: boolean;
}) {
  const { t, i18n } = useTranslation("cde");
  const language = i18n.language.slice(0, 2) === "tr" ? "tr" : i18n.language.slice(0, 2) === "ru" ? "ru" : "en";
  const model = useMemo(
    () =>
      buildDeliveryTimeline(rows, milestones, today, includeTeam, {
        statusText: (status) => t(`deliveryPlan.statuses.${status}`),
        lateText: (late) => t(`deliveryPlan.late.${late}`),
      }),
    [rows, milestones, today, includeTeam, t],
  );
  const [zoom, setZoom] = useState<DeliveryTimelineZoom>(() => suggestDeliveryTimelineZoom(model.tasks));
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<Timeline | null>(null);

  useEffect(() => {
    if (!host.current || !model.tasks.length) return;
    const timeline = new Timeline({
      parent: host.current,
      tasks: model.tasks as TimelineTask[],
      zoom,
      language,
      week_start: language === "en" ? 0 : 1,
      column_label: t("deliveryPlan.timeline.columnLabel"),
      today: () => today,
      texts: { days_late: t("deliveryPlan.timeline.daysLate") },
    });
    chart.current = timeline;
    timeline.render({ show: { date: today, where: "center" } });
    return () => {
      timeline.destroy();
      chart.current = null;
    };
  }, [model.tasks, zoom, today, language, t]);

  if (!model.tasks.length) {
    return (
      <div className="card muted" data-testid="delivery-timeline-empty">
        {t("deliveryPlan.timeline.empty")}
      </div>
    );
  }

  return (
    <section className="delivery-timeline-view" data-testid="delivery-timeline-view">
      <div className="delivery-timeline-legend">
        <span className="muted small">{t("deliveryPlan.timeline.legend")}</span>
        {model.undated > 0 && (
          <span className="muted small" data-testid="delivery-timeline-undated">
            {t("deliveryPlan.timeline.undated", { count: model.undated })}
          </span>
        )}
      </div>
      <div className="delivery-timeline-toolbar">
        <div className="delivery-timeline-zooms" role="group" aria-label={t("deliveryPlan.timeline.zoomLabel")}>
          {ZOOMS.map((value) => (
            <button
              key={value}
              type="button"
              className={`small${zoom === value ? " primary" : ""}`}
              aria-pressed={zoom === value}
              onClick={() => setZoom(value)}
              data-testid={`delivery-timeline-zoom-${value.toLowerCase()}`}
            >
              {t(`deliveryPlan.timeline.${ZOOM_KEY[value]}`)}
            </button>
          ))}
        </div>
        <button type="button" className="small" onClick={() => chart.current?.show_date(today)} data-testid="delivery-timeline-today">
          {t("deliveryPlan.timeline.today")}
        </button>
      </div>
      <div ref={host} className="delivery-timeline" data-testid="delivery-timeline" />
    </section>
  );
}
