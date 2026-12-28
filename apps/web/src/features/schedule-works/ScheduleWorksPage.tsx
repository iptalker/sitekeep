/**
 * «График работ» на frappe-gantt/timeline (docs/features/WORKS_SCHEDULE.md).
 * WBS-дерево до 5 уровней, стрелки зависимостей, компактные строки, zoom-кнопки/колесо.
 * Delivery Plan — отдельный read-only блок на том же таймлайне.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Timeline, type TimelineTask } from "frappe-gantt/timeline";
import "frappe-gantt/timeline.css";
import type { ScheduleWorkDto, ScheduleWorkImportReport } from "@sitekeep/shared";
import { useLoad, useProject } from "../../app/context/project";
import { LoadingIndicator } from "../../shared/ui/LoadingIndicator";
import { Dialog } from "../../shared/ui/Dialog";
import { Icon } from "../../shared/ui/Icon";
import { formatDay } from "../../shared/lib/format";
import { currentLanguage } from "../../i18n";
import { deliveryPlanApi } from "../delivery-plan/api";
import { buildDeliveryTimeline, type DeliveryTimelineTask } from "../delivery-plan/delivery-plan-timeline";
import { scheduleWorksApi } from "./api";
import { buildScheduleModel } from "./schedule-works-model";
import "./schedule-works.css";

type Msg = { ok: boolean; text: string } | null;
type WorksZoom = "Day" | "Week" | "Month";
const ZOOMS: WorksZoom[] = ["Day", "Week", "Month"];
const ZOOM_LABEL: Record<WorksZoom, "deliveryPlan.timeline.zoomDay" | "deliveryPlan.timeline.zoomWeek" | "deliveryPlan.timeline.zoomMonth"> = {
  Day: "deliveryPlan.timeline.zoomDay",
  Week: "deliveryPlan.timeline.zoomWeek",
  Month: "deliveryPlan.timeline.zoomMonth",
};

function isoDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

/** Ids that cannot be the parent of `id`: itself and all its descendants. */
function forbiddenParents(works: readonly ScheduleWorkDto[], id: string | null): Set<string> {
  const out = new Set<string>();
  if (!id) return out;
  out.add(id);
  let changed = true;
  while (changed) {
    changed = false;
    for (const w of works) {
      if (w.parentId && out.has(w.parentId) && !out.has(w.id)) {
        out.add(w.id);
        changed = true;
      }
    }
  }
  return out;
}

function WorkDialog({
  row,
  works,
  onClose,
  onSaved,
}: {
  row: ScheduleWorkDto | null;
  works: readonly ScheduleWorkDto[];
  onClose(): void;
  onSaved(): void;
}) {
  const { t } = useTranslation(["schedule", "common"]);
  const project = useProject();
  const [form, setForm] = useState({
    name: row?.name ?? "",
    startDate: row?.startDate ?? "",
    endDate: row?.endDate ?? "",
    progress: String(row?.progress ?? 0),
    assignee: row?.assignee ?? "",
    notes: row?.notes ?? "",
    parentId: row?.parentId ?? "",
    dependsOn: row?.dependsOn ?? [],
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = (k: "name" | "startDate" | "endDate" | "progress" | "assignee" | "notes") => ({
    value: form[k],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value })),
  });
  const forbidden = useMemo(() => forbiddenParents(works, row?.id ?? null), [works, row?.id]);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = {
        name: form.name.trim(),
        startDate: form.startDate,
        endDate: form.endDate,
        progress: Number(form.progress),
        assignee: form.assignee.trim() || null,
        notes: form.notes.trim() || null,
        parentId: form.parentId || null,
        dependsOn: form.dependsOn,
      };
      if (row) await scheduleWorksApi.update(project.id, row.id, body);
      else await scheduleWorksApi.add(project.id, body);
      onSaved();
    } catch (e) {
      setError((e as Error).message || t("worksSchedule.saveFailed"));
    } finally {
      setBusy(false);
    }
  };
  const progressNum = Number(form.progress);
  const invalid =
    !form.name.trim() ||
    !form.startDate ||
    !form.endDate ||
    form.endDate < form.startDate ||
    !Number.isInteger(progressNum) ||
    progressNum < 0 ||
    progressNum > 100;
  return (
    <Dialog title={t(row ? "worksSchedule.editTitle" : "worksSchedule.add")} onClose={onClose} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label htmlFor="sw-name">{t("worksSchedule.name")}</label>
        <input id="sw-name" required maxLength={300} autoFocus {...field("name")} />
        <div className="schedule-form-grid">
          <div>
            <label htmlFor="sw-start">{t("worksSchedule.start")}</label>
            <input id="sw-start" type="date" required {...field("startDate")} />
          </div>
          <div>
            <label htmlFor="sw-end">{t("worksSchedule.end")}</label>
            <input id="sw-end" type="date" required {...field("endDate")} />
          </div>
          <div>
            <label htmlFor="sw-progress">{t("worksSchedule.progress")}</label>
            <input id="sw-progress" type="number" min={0} max={100} step={1} required {...field("progress")} />
          </div>
          <div>
            <label htmlFor="sw-assignee">{t("worksSchedule.assignee")}</label>
            <input id="sw-assignee" maxLength={200} {...field("assignee")} />
          </div>
          <div>
            <label htmlFor="sw-parent">{t("worksSchedule.parent")}</label>
            <select id="sw-parent" value={form.parentId} onChange={(e) => setForm((f) => ({ ...f, parentId: e.target.value }))}>
              <option value="">{t("worksSchedule.noParent")}</option>
              {works
                .filter((w) => !forbidden.has(w.id))
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label htmlFor="sw-deps">{t("worksSchedule.dependsOn")}</label>
            <select
              id="sw-deps"
              multiple
              size={4}
              value={form.dependsOn}
              onChange={(e) => setForm((f) => ({ ...f, dependsOn: [...e.target.selectedOptions].map((o) => o.value) }))}
            >
              {works
                .filter((w) => w.id !== row?.id)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
            </select>
          </div>
        </div>
        <label htmlFor="sw-notes">{t("worksSchedule.notes")}</label>
        <textarea id="sw-notes" rows={2} maxLength={4000} {...field("notes")} />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row dialog-actions">
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            {t("common:actions.cancel")}
          </button>
          <button type="submit" className="primary" disabled={busy || invalid}>
            {t("common:actions.save")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function ImportDialog({ onClose, onDone }: { onClose(): void; onDone(r: ScheduleWorkImportReport): void }) {
  const { t } = useTranslation(["schedule", "common"]);
  const project = useProject();
  const [file, setFile] = useState<{ name: string; content: string } | null>(null);
  const [report, setReport] = useState<ScheduleWorkImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (dryRun: boolean) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const r = await scheduleWorksApi.importFile(project.id, { fileName: file.name, content: file.content, dryRun });
      if (r.applied) onDone(r);
      else setReport(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={t("worksSchedule.importTitle")} onClose={onClose} wide>
      <p className="muted small">{t("worksSchedule.importHint")}</p>
      <label htmlFor="sw-import-file">{t("worksSchedule.chooseFile")}</label>
      <input
        id="sw-import-file"
        type="file"
        accept=".csv,.txt,.tsv,text/csv"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          setReport(null);
          setError(null);
          setFile(f ? { name: f.name, content: await readBase64(f) } : null);
        }}
      />
      {report && (
        <div className="stack schedule-import-report">
          <p>{t("worksSchedule.summary", { created: report.created, updated: report.updated, unchanged: report.unchanged })}</p>
          {report.errors.length > 0 && (
            <div className="error" role="alert">
              <p>{t("worksSchedule.importErrors")}</p>
              <ul>
                {report.errors.map((e) => (
                  <li key={`${e.row}:${e.message}`}>{e.message}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row dialog-actions">
        <span className="spacer" />
        <button type="button" onClick={onClose}>
          {t("common:actions.cancel")}
        </button>
        <button type="button" disabled={!file || busy} onClick={() => void run(true)}>
          {t("worksSchedule.check")}
        </button>
        <button type="button" className="primary" disabled={!file || busy || !report || report.errors.length > 0} onClick={() => void run(false)}>
          {t("worksSchedule.apply")}
        </button>
      </div>
    </Dialog>
  );
}

export function ScheduleWorksPage() {
  const { t, i18n } = useTranslation(["schedule", "common"]);
  const { t: tc } = useTranslation("cde");
  const project = useProject();
  const canEdit = !!project.isProjectAdmin;
  const load = useLoad(
    async () => {
      const [works, delivery] = await Promise.all([scheduleWorksApi.list(project.id), deliveryPlanApi.plan(project.id)]);
      return { works, delivery };
    },
    [project.id],
  );
  const data = load.data;
  const [showDelivery, setShowDelivery] = useState(true);
  const [msg, setMsg] = useState<Msg>(null);
  const [editing, setEditing] = useState<ScheduleWorkDto | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [zoom, setZoom] = useState<WorksZoom>("Month");
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Timeline | null>(null);
  const closedRef = useRef<Set<string>>(new Set());
  const worksRef = useRef<ScheduleWorkDto[]>([]);
  const deliveryRef = useRef<DeliveryTimelineTask[]>([]);
  const reloadRef = useRef(load.reload);
  reloadRef.current = load.reload;
  const language = currentLanguage();
  const selectedLanguage = language === "ru" || language === "tr" ? language : "en";

  const works = data?.works ?? [];
  const deliveryTasks = useMemo(() => {
    const delivery = data?.delivery;
    if (!delivery || !showDelivery) return [] as DeliveryTimelineTask[];
    return buildDeliveryTimeline(delivery.deliverables, delivery.milestones, delivery.today, true, {
      statusText: (s) => tc(`deliveryPlan.statuses.${s}`),
      lateText: (l) => tc(`deliveryPlan.late.${l}`),
    }).tasks;
  }, [data?.delivery, showDelivery, tc]);
  worksRef.current = works;
  deliveryRef.current = deliveryTasks;

  const tasks = useMemo<TimelineTask[]>(
    () =>
      buildScheduleModel(works, deliveryTasks, {
        closed: new Set(),
        editable: canEdit,
        showDelivery,
        deliveryLabel: t("worksSchedule.legendDelivery"),
      }).tasks,
    [works, deliveryTasks, canEdit, showDelivery, t],
  );
  const today = isoDay(new Date());

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !tasks.length) {
      chartRef.current?.destroy();
      chartRef.current = null;
      return;
    }
    const getRows = () =>
      buildScheduleModel(worksRef.current, deliveryRef.current, {
        closed: closedRef.current,
        editable: canEdit,
        showDelivery,
        deliveryLabel: t("worksSchedule.legendDelivery"),
      }).rows;
    const timeline = new Timeline({
      parent: host,
      tasks,
      zoom,
      language: selectedLanguage,
      week_start: selectedLanguage === "en" ? 0 : 1,
      column_label: t("worksSchedule.name"),
      today: () => today,
      show_links: true,
      get_rows: getRows,
      on_toggle_group: (key: string) => {
        const closed = closedRef.current;
        if (closed.has(key)) closed.delete(key);
        else closed.add(key);
        timeline.render({ keep_scroll: true });
      },
      on_change: (task: TimelineTask, dates: { start?: string; end?: string }) => {
        if (!canEdit || !task.id.startsWith("work:")) return;
        const id = task.id.slice("work:".length);
        const current = worksRef.current.find((w) => w.id === id);
        if (!current) return;
        const startDate = dates.start ?? current.startDate;
        const endDate = dates.end ?? current.endDate;
        void scheduleWorksApi
          .update(project.id, id, { startDate, endDate })
          .then(() => reloadRef.current(), (e: Error) => setMsg({ ok: false, text: e.message }));
      },
    });
    chartRef.current = timeline;
    timeline.render({ show: { date: tasks.map((x) => x.start).sort()[0] ?? today, where: "start" } });
    return () => {
      timeline.destroy();
      if (chartRef.current === timeline) chartRef.current = null;
    };
  }, [tasks, zoom, canEdit, showDelivery, project.id, selectedLanguage, t, today]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const i = ZOOMS.indexOf(zoom);
      const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + (e.deltaY > 0 ? 1 : -1)))];
      if (next !== zoom) setZoom(next);
    };
    host.addEventListener("wheel", onWheel, { passive: false });
    return () => host.removeEventListener("wheel", onWheel);
  }, [zoom]);

  const remove = async (row: ScheduleWorkDto) => {
    if (!window.confirm(t("worksSchedule.deleteConfirm", { name: row.name }))) return;
    try {
      await scheduleWorksApi.remove(project.id, row.id);
      setMsg({ ok: true, text: t("worksSchedule.deleted") });
      load.reload();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };

  const zoomIndex = ZOOMS.indexOf(zoom);
  const stepZoom = (delta: number) => {
    const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, zoomIndex + delta))];
    if (next) setZoom(next);
  };

  return (
    <div className="page stack schedule-works-page" data-testid="schedule-works">
      <div className="page-header">
        <div>
          <h1>{t("worksSchedule.title")}</h1>
          <p>{t("worksSchedule.description")}</p>
        </div>
        <div className="row wrap">
          <a className="btn" href={scheduleWorksApi.exportUrl(project.id)} download data-testid="schedule-export">
            <Icon name="download" size={14} /> {t("worksSchedule.exportCsv")}
          </a>
          {canEdit && (
            <button type="button" onClick={() => setImporting(true)} data-testid="schedule-import">
              <Icon name="upload" size={14} /> {t("worksSchedule.importCsv")}
            </button>
          )}
          {canEdit && (
            <button type="button" className="primary" onClick={() => setEditing("new")} data-testid="schedule-add">
              <Icon name="plus" size={14} /> {t("worksSchedule.add")}
            </button>
          )}
        </div>
      </div>
      {msg && (
        <div className={msg.ok ? "success" : "error"} role="status">
          {msg.text}
        </div>
      )}
      {load.error && <div className="error">{load.error}</div>}
      {!data && !load.error && <LoadingIndicator />}
      {data && (
        <>
          <div className="row wrap schedule-toolbar">
            <label className="check">
              <input type="checkbox" checked={showDelivery} onChange={(e) => setShowDelivery(e.target.checked)} /> {t("worksSchedule.showDelivery")}
            </label>
            <span className="schedule-legend"><i className="schedule-swatch work" /> {t("worksSchedule.legendWork")}</span>
            <span className="schedule-legend"><i className="schedule-swatch delivery" /> {t("worksSchedule.legendDelivery")}</span>
            {!canEdit && <span className="muted small">{t("worksSchedule.readonlyHint")}</span>}
          </div>
          <div className={`schedule-gantt-card${tasks.length ? "" : " schedule-gantt-empty"}`}>
            {tasks.length > 0 && (
              <div className="schedule-timeline-toolbar">
                <button type="button" className="small" onClick={() => stepZoom(-1)} disabled={zoomIndex <= 0} aria-label={t("worksSchedule.zoomOut")}>
                  −
                </button>
                <span className="muted small" title={t("worksSchedule.zoomHint")}>{tc(ZOOM_LABEL[zoom])}</span>
                <button type="button" className="small" onClick={() => stepZoom(1)} disabled={zoomIndex >= ZOOMS.length - 1} aria-label={t("worksSchedule.zoomIn")}>
                  +
                </button>
                <span className="muted small">{t("worksSchedule.zoomHint")}</span>
              </div>
            )}
            <div ref={hostRef} className="schedule-gantt" />
            {!tasks.length && <div className="card muted">{works.length ? t("worksSchedule.legendDelivery") : t("worksSchedule.noWorks")}</div>}
          </div>
          <section>
            <h2>{t("worksSchedule.legendWork")}</h2>
            {!works.length ? (
              <div className="card muted">{t("worksSchedule.noWorks")}</div>
            ) : (
              <div className="schedule-works-scroll">
                <table className="data-table" data-testid="schedule-works-table">
                  <thead>
                    <tr>
                      <th>{t("worksSchedule.name")}</th>
                      <th>{t("worksSchedule.start")}</th>
                      <th>{t("worksSchedule.end")}</th>
                      <th>{t("worksSchedule.progress")}</th>
                      <th>{t("worksSchedule.assignee")}</th>
                      <th>{t("worksSchedule.notes")}</th>
                      {canEdit && <th aria-label={t("common:actions.delete")} />}
                    </tr>
                  </thead>
                  <tbody>
                    {works.map((w) => (
                      <tr key={w.id} data-testid="schedule-work-row">
                        <td>{w.name}</td>
                        <td>{formatDay(w.startDate)}</td>
                        <td>{formatDay(w.endDate)}</td>
                        <td>{w.progress}%</td>
                        <td>{w.assignee ?? ""}</td>
                        <td>{w.notes ?? ""}</td>
                        {canEdit && (
                          <td className="row">
                            <button type="button" className="ghost" aria-label={t("worksSchedule.editTitle")} onClick={() => setEditing(w)}>
                              <Icon name="pen" size={14} />
                            </button>
                            <button type="button" className="ghost" aria-label={t("common:actions.delete")} onClick={() => void remove(w)}>
                              <Icon name="trash" size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
      {data && editing && (
        <WorkDialog
          row={editing === "new" ? null : editing}
          works={works}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setMsg({ ok: true, text: t("worksSchedule.saved") });
            load.reload();
          }}
        />
      )}
      {data && importing && (
        <ImportDialog
          onClose={() => setImporting(false)}
          onDone={(r) => {
            setImporting(false);
            setMsg({ ok: true, text: t("worksSchedule.imported", { created: r.created, updated: r.updated, unchanged: r.unchanged }) });
            load.reload();
          }}
        />
      )}
    </div>
  );
}
