/**
 * Простой «График работ» (docs/features/WORKS_SCHEDULE.md): работы на Frappe Gantt + read-only
 * строки Delivery Plan, вычисляемые при каждом открытии страницы. Работы меняют только
 * администраторы проекта; строки выдачи никогда не сохраняются в этой таблице.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import Gantt, { type FrappeGanttTask } from "frappe-gantt";
import "./frappe-gantt.css";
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
import "./schedule-works.css";

type Msg = { ok: boolean; text: string } | null;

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

function taskClass(t: DeliveryTimelineTask): string {
  return ["delivery-row", t.custom_class, t.late_days ? "delivery-late" : "", t.tone ? `delivery-tone-${t.tone}` : ""].filter(Boolean).join(" ");
}

function WorkDialog({
  row,
  onClose,
  onSaved,
}: {
  row: ScheduleWorkDto | null;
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
    status: row?.status ?? "",
    notes: row?.notes ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value })) });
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
        status: form.status.trim() || null,
        notes: form.notes.trim() || null,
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
  const invalid = !form.name.trim() || !form.startDate || !form.endDate || form.endDate < form.startDate || !Number.isInteger(progressNum) || progressNum < 0 || progressNum > 100;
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
            <label htmlFor="sw-status">{t("worksSchedule.status")}</label>
            <input id="sw-status" maxLength={60} {...field("status")} />
          </div>
          <div className="schedule-form-wide">
            <label htmlFor="sw-assignee">{t("worksSchedule.assignee")}</label>
            <input id="sw-assignee" maxLength={200} {...field("assignee")} />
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
  const { t } = useTranslation(["schedule", "common"]);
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
  const containerRef = useRef<HTMLDivElement>(null);
  const ganttRef = useRef<Gantt | null>(null);
  const callbacks = useRef({
    date: (_task: FrappeGanttTask, _start: Date, _end: Date) => {},
    progress: (_task: FrappeGanttTask, _progress: number) => {},
  });

  const works = data?.works ?? [];
  const deliveryTasks = useMemo(() => {
    const delivery = data?.delivery;
    if (!delivery || !showDelivery) return [] as DeliveryTimelineTask[];
    return buildDeliveryTimeline(delivery.deliverables, delivery.milestones, delivery.today, true, {
      statusText: (s) => tc(`deliveryPlan.statuses.${s}`),
      lateText: (l) => tc(`deliveryPlan.late.${l}`),
    }).tasks;
  }, [data?.delivery, showDelivery, tc]);

  const tasks = useMemo<FrappeGanttTask[]>(() => {
    const delivery = deliveryTasks.map((x) => ({
      id: x.id,
      name: x.name,
      start: x.start,
      end: x.end,
      progress: x.progress ?? 0,
      custom_class: taskClass(x),
    }));
    const own = works.map((w) => ({
      id: `work:${w.id}`,
      name: w.name,
      start: w.startDate,
      end: w.endDate,
      progress: w.progress,
      custom_class: "work-row",
    }));
    return [...own, ...delivery].sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  }, [works, deliveryTasks]);

  const reload = load.reload;
  callbacks.current = {
    date: (task, start, end) => {
      if (!canEdit || !task.id.startsWith("work:")) return;
      const id = task.id.slice("work:".length);
      void scheduleWorksApi
        .update(project.id, id, { startDate: isoDay(start), endDate: isoDay(end) })
        .then(() => reload(), (e: Error) => setMsg({ ok: false, text: e.message }));
    },
    progress: (task, progress) => {
      if (!canEdit || !task.id.startsWith("work:")) return;
      const id = task.id.slice("work:".length);
      void scheduleWorksApi
        .update(project.id, id, { progress: Math.round(progress) })
        .then(() => reload(), (e: Error) => setMsg({ ok: false, text: e.message }));
    },
  };

  const spanDays = useMemo(() => {
    if (!tasks.length) return 0;
    const days = tasks.flatMap((x) => [x.start, x.end]).map((d) => Date.parse(`${d}T00:00:00Z`));
    return Math.round((Math.max(...days) - Math.min(...days)) / 86_400_000);
  }, [tasks]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!tasks.length) {
      if (ganttRef.current) {
        el.replaceChildren();
        ganttRef.current = null;
      }
      return;
    }
    if (!ganttRef.current) {
      ganttRef.current = new Gantt(el, tasks, {
        view_mode: spanDays > 365 ? "Month" : spanDays > 75 ? "Week" : "Day",
        view_mode_select: true,
        today_button: true,
        scroll_to: "start",
        bar_height: 26,
        column_width: 36,
        language: currentLanguage(),
        readonly_dates: !canEdit,
        readonly_progress: !canEdit,
        on_date_change: (task, start, end) => callbacks.current.date(task, start, end),
        on_progress_change: (task, progress) => callbacks.current.progress(task, progress),
      });
    } else {
      ganttRef.current.refresh(tasks);
    }
  }, [tasks, canEdit, spanDays]);

  useEffect(() => {
    return () => {
      if (containerRef.current) containerRef.current.replaceChildren();
      ganttRef.current = null;
    };
  }, []);

  const remove = async (row: ScheduleWorkDto) => {
    if (!window.confirm(t("worksSchedule.deleteConfirm", { name: row.name }))) return;
    try {
      await scheduleWorksApi.remove(project.id, row.id);
      setMsg({ ok: true, text: t("worksSchedule.deleted") });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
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
            <div ref={containerRef} className="schedule-gantt" />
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
                      <th>{t("worksSchedule.status")}</th>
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
                        <td>{w.status ?? ""}</td>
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
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setMsg({ ok: true, text: t("worksSchedule.saved") });
            reload();
          }}
        />
      )}
      {data && importing && (
        <ImportDialog
          onClose={() => setImporting(false)}
          onDone={(r) => {
            setImporting(false);
            setMsg({ ok: true, text: t("worksSchedule.imported", { created: r.created, updated: r.updated, unchanged: r.unchanged }) });
            reload();
          }}
        />
      )}
    </div>
  );
}
