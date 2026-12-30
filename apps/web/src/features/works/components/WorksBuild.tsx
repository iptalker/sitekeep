/**
 * RFI, submittal and meeting extras inside the "İşler" detail panel: the workflow panel of works; Manage adds package items, meetings, registers and the spec import
 * (manage.ui). Same CSS classes as Works.tsx; kept plain on purpose.
 */
import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import {
  type CompanyDto,
  type MeetingAgendaItem,
  type MeetingAttendee,
  type MemberDto,
  type MinutesItem,
  type WorkCategory,
  type WorkDetailDto,
  type WorkFlowStepDto,
  type WorkTypeDto,
} from "@sitekeep/shared";
import { api, formatDate, intlLocale } from "../../../shared/api/api";
import { buildApi, worksApi, type MinutesItemInput } from "../../../shared/api/api-works";
import { useAsk } from "../../../shared/ui/Ask";
import { useLoad, useProject } from "../../../app/context/project";
import { webCapability } from "../../../sdk/capabilities";

const STEP_STATE: Record<WorkFlowStepDto["state"], [string, string]> = {
  done: ["✓", "ok"],
  current: ["⧗", "warn"],
  pending: ["·", ""],
  returned: ["✗", "danger"],
  skipped: ["–", ""],
};

/** Label of the cancel button by type ("Cancel RFI", "Cancel Submittal"): an RFI is not a letter. */
export function cancelLabelKey(category: WorkCategory) {
  return category === "rfi" ? "build.actions.cancelRfi" : category === "submittal" ? "build.actions.cancelSubmittal" : "build.actions.cancel";
}

export function BuildPanel({
  w,
  type,
  members,
  companies,
  onChanged,
}: {
  w: WorkDetailDto;
  type: WorkTypeDto;
  members: MemberDto[];
  companies: CompanyDto[];
  onChanged(): void;
}) {
  const { t } = useTranslation(["works", "common"]);
  const project = useProject();
  const { confirm } = useAsk();
  const navigate = useNavigate();
  // Submittal package items and the meeting box are Manage's.
  const manage = webCapability("manage.ui");
  const b = w.build;
  const [msg, setMsg] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [resubmit, setResubmit] = useState<boolean | null>(null);
  const { data: templates } = useLoad(
    () => (b?.canSubmit && type.defaultWorkflowTemplateId ? api.workflowTemplates(project.id) : Promise.resolve([])),
    [project.id, type.defaultWorkflowTemplateId, b?.canSubmit],
  );
  if (!b) return null;
  const resubmitOn = resubmit ?? !!b.autoResubmit;
  const n = (id: string) => w.names[id] ?? companies.find((c) => c.id === id)?.name ?? "?";
  const cancelLabel = cancelLabelKey(b.category);
  const route = templates?.find((x) => x.id === type.defaultWorkflowTemplateId);
  const emptyAssignees = !!b.canSubmit && !!route && route.steps.some((s) => s.assignees.length === 0 && !s.assigneeRule);

  const goNextMeeting = async () => {
    setMsg(null);
    try {
      const r = await buildApi.nextMeeting(project.id, w.id);
      onChanged();
      navigate(`/projects/${project.id}/works/${r.id}`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  async function act(fn: () => Promise<unknown>) {
    setMsg(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <div style={{ marginTop: 12 }}>
      <div className="row wrap">
        {(b.category === "submittal" || b.revisions.length > 0) && <span className="badge info">{t("build.badges.rev", { rev: b.rev })}</span>}
        {b.ballInCourt.length > 0 && <span className="badge warn">{t("build.badges.ballInCourt", { names: b.ballInCourt.map(n).join(", ") })}</span>}
        {b.parent && (
          <span className="small">
            <Trans
              t={t}
              i18nKey="build.parent"
              values={{ number: b.parent.number }}
              components={{ link: <Link to={`/projects/${project.id}/works/${b.parent.id}`} /> }}
            />
          </span>
        )}
      </div>
      {emptyAssignees && (
        <div className="card" role="alert" style={{ marginTop: 8 }}>
          <p className="small" style={{ margin: 0 }}>{t("build.preflight.emptyAssignees")}</p>
          <Link to={`/projects/${project.id}/settings?sekme=is-tipleri`}>{t("build.preflight.openRoutes")}</Link>
        </div>
      )}
      {(b.canSubmit || b.canRevise || b.canCancel) && (
        <div className="row wrap" style={{ marginTop: 8 }}>
          {b.canSubmit && (
            <>
              <input style={{ flex: 1, minWidth: 160 }} placeholder={t("build.submitNotePlaceholder")} value={comment} onChange={(e) => setComment(e.target.value)} />
              <button className="primary" onClick={() => void act(() => buildApi.submit(project.id, w.id, comment))}>
                {b.category === "submittal_package" ? t("build.actions.submitItems") : t("build.actions.submit")}
              </button>
            </>
          )}
          {b.canRevise && (
            <>
              <button
                onClick={() =>
                  void act(async () => {
                    const r = await buildApi.revise(project.id, w.id, { resubmit: resubmitOn });
                    if (r.resubmitError) throw new Error(t("build.resubmitFailed", { error: r.resubmitError }));
                  })
                }
                data-testid="work-revise"
              >
                {resubmitOn ? t("build.actions.reviseResubmit", { rev: b.rev + 1 }) : t("build.actions.revise", { rev: b.rev + 1 })}
              </button>
              <label className="check" style={{ margin: 0 }}>
                <input type="checkbox" checked={resubmitOn} onChange={(e) => setResubmit(e.target.checked)} data-testid="work-revise-resubmit" /> {t("build.resubmitAtOnce")}
              </label>
            </>
          )}
          {b.canCancel && (
            <button
              className="danger"
              onClick={() =>
                void confirm({
                  title: t(cancelLabel),
                  message: t("build.cancel.confirm"),
                  confirmLabel: t(cancelLabel),
                  danger: true,
                }).then((ok) => {
                  if (ok) return act(() => buildApi.cancel(project.id, w.id));
                })
              }
            >
              {t(cancelLabel)}
            </button>
          )}
        </div>
      )}
      {msg && <p className="error">{msg}</p>}

      {b.category === "rfi" && (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 style={{ marginTop: 0 }}>{t("build.rfi.question")}</h3>
          <p style={{ whiteSpace: "pre-wrap" }}>{String(w.fields.soru ?? "—")}</p>
          {w.fields.onerilen_cozum ? (
            <>
              <h3>{t("build.rfi.proposedSolution")}</h3>
              <p style={{ whiteSpace: "pre-wrap" }}>{String(w.fields.onerilen_cozum)}</p>
            </>
          ) : null}
          <h3>{t("build.rfi.officialResponse")}</h3>
          {b.officialResponse ? (
            <p style={{ whiteSpace: "pre-wrap", borderLeft: "3px solid var(--ok, #1a7f37)", paddingLeft: 10 }}>{b.officialResponse}</p>
          ) : (
            <p className="muted">{t("build.rfi.notAnswered")}</p>
          )}
        </div>
      )}

      {b.workflow && <FlowBox w={w} onChanged={onChanged} />}

      {b.revisions.length > 1 || (b.category === "submittal" && b.revisions.length > 0) ? (
        <div style={{ marginTop: 12 }}>
          <h3>{t("build.revisions.title")}</h3>
          <table className="phone-cards">
            <thead>
              <tr>
                <th style={{ width: 44 }}>{t("build.columns.rev")}</th>
                <th>{t("build.columns.submission")}</th>
                <th>{t("common:fields.result")}</th>
                <th>{t("common:fields.attachments")}</th>
              </tr>
            </thead>
            <tbody>
              {[...b.revisions].reverse().map((r) => (
                <tr key={r.id}>
                  <td className="mono">{r.rev}</td>
                  <td className="small">
                    {formatDate(r.submittedAt)} · {r.submittedByName}
                    {r.comment && <div className="muted">{r.comment}</div>}
                  </td>
                  <td className="small">
                    {r.status === "running" ? <span className="badge warn">{t("build.revisions.inReview")}</span> : r.status === "cancelled" ? t("build.revisions.cancelled") : r.outcomeLabel}
                    {r.decidedAt && <div className="muted">{formatDate(r.decidedAt)}</div>}
                    {r.steps
                      .flatMap((s) => s.answers)
                      .filter((x) => x.comment)
                      .map((x, i) => (
                        <div key={i} className="muted">
                          {x.userName}: {x.comment}
                        </div>
                      ))}
                  </td>
                  <td className="small">{r.attachments.map((x) => `${x.name} V${x.version}`).join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {b.category === "submittal_package" &&
        (manage ? <manage.PackageItems w={w} onChanged={onChanged} /> : <CorePackageItems w={w} onChanged={onChanged} />)}

      {b.category === "meeting" &&
        b.meeting &&
        (manage ? (
          <manage.MeetingBox w={w} members={members} companies={companies} onChanged={onChanged} onNext={goNextMeeting} />
        ) : (
          <CoreMeetingBox w={w} members={members} companies={companies} onChanged={onChanged} onNext={goNextMeeting} />
        ))}
    </div>
  );
}

/** Submittal items of a package when the Manage package is absent. */
function CorePackageItems({ w, onChanged }: { w: WorkDetailDto; onChanged(): void }) {
  const { t } = useTranslation(["works", "common"]);
  const project = useProject();
  const children = w.build?.children ?? [];
  const childIds = new Set(children.map((x) => x.id));
  const { data: all, reload } = useLoad(
    () => worksApi.list(project.id, { category: "submittal" }),
    [project.id, w.id, children.length],
  );
  const available = (all ?? []).filter((x) => !childIds.has(x.id));
  const [picked, setPicked] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const editable = w.canEdit;

  async function add() {
    if (!picked.length) return;
    setMsg(null);
    try {
      await buildApi.addItems(project.id, w.id, picked);
      setPicked([]);
      reload();
      onChanged();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function remove(id: string) {
    setMsg(null);
    try {
      await buildApi.removeItem(project.id, w.id, id);
      reload();
      onChanged();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>{t("build.package.title")}</h3>
      <p className="muted small">{t("build.package.hint")}</p>
      {children.length === 0 ? (
        <p className="muted small">{t("build.package.empty")}</p>
      ) : (
        <ul>
          {children.map((x) => (
            <li key={x.id}>
              <Link to={`/projects/${project.id}/works/${x.id}`}>
                {x.number} · {x.title}
              </Link>{" "}
              <span className={`badge ${x.statusTone}`}>{x.statusLabel}</span>
              {editable && (
                <button type="button" className="ghost small" onClick={() => void remove(x.id)}>
                  {t("common:actions.remove")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable &&
        (available.length === 0 ? (
          <p className="muted small">{t("build.package.availableEmpty")}</p>
        ) : (
          <div className="row wrap">
            <select
              multiple
              aria-label={t("build.package.choose")}
              size={Math.min(8, Math.max(3, available.length))}
              value={picked}
              onChange={(e) => setPicked([...e.target.selectedOptions].map((o) => o.value))}
            >
              {available.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.number} · {x.title}
                </option>
              ))}
            </select>
            <button type="button" className="primary" disabled={!picked.length} onClick={() => void add()}>
              {t("build.package.add")}
            </button>
          </div>
        ))}
      {msg && <p className="error small">{msg}</p>}
    </div>
  );
}

function FlowBox({ w, onChanged }: { w: WorkDetailDto; onChanged(): void }) {
  const { t } = useTranslation(["works", "common"]);
  const project = useProject();
  const f = w.build!.workflow!;
  const [outcome, setOutcome] = useState(f.options[0]?.code ?? "");
  const [comment, setComment] = useState("");
  const [response, setResponse] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const kind = f.options.find((o) => o.code === outcome)?.kind;
  const needsResponse = f.needsResponse && kind !== "revise" && kind !== "rejected";

  async function send() {
    setMsg(null);
    try {
      await buildApi.respond(project.id, w.id, { outcome, comment: comment || null, response: response || null, stepIndex: f.stepIndex });
      onChanged();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <div style={{ marginTop: 12 }}>
      <h3>
        {t("build.flow.title", { rev: f.rev })} <span className="muted small">({f.templateName})</span>
      </h3>
      {f.steps.map((s) => (
        <div key={s.index} className="small" style={{ padding: "4px 0", borderBottom: "1px solid var(--border, #e5e7eb)" }}>
          <span className={`badge ${STEP_STATE[s.state][1]}`}>{STEP_STATE[s.state][0]}</span> <strong>{s.name}</strong>{" "}
          <span className="muted">{s.assignees.join(", ")}</span>
          {s.dueAt && <span className={s.overdue ? "error" : "muted"}> · {t("build.flow.due", { date: new Date(s.dueAt).toLocaleDateString(intlLocale()) })}</span>}
          {s.answers.map((x, i) => (
            <div key={i} style={{ marginLeft: 22 }}>
              {x.userName}
              {x.delegatedFor && <span className="badge info"> {t("build.flow.delegated", { name: x.delegatedFor })}</span>}
              {x.onBehalfOf.length > 0 && <span className="muted"> ({t("build.flow.onBehalfOf", { names: x.onBehalfOf.join(", ") })})</span>}: <strong>{x.label}</strong>
              {x.comment && <span> — {x.comment}</span>}
              {x.response && <div style={{ whiteSpace: "pre-wrap" }}>“{x.response}”</div>}
            </div>
          ))}
        </div>
      ))}
      {f.canAct && (
        <div className="card" style={{ marginTop: 8 }}>
          <label>
            {t("common:fields.result")}
            {f.delegatedFor && <span className="muted"> · {t("build.flow.delegated", { name: f.delegatedFor })}</span>}
            {f.actingFor.length > 0 && <span className="muted"> · {t("build.flow.onBehalfOf", { names: f.actingFor.join(", ") })}</span>}
          </label>
          <div className="row wrap">
            {f.options.map((o) => (
              <button key={o.code} className={outcome === o.code ? "primary small" : "small"} onClick={() => setOutcome(o.code)}>
                {o.label}
              </button>
            ))}
          </div>
          {f.needsResponse && (
            <>
              <label>{needsResponse ? t("build.flow.fields.officialResponseRequired") : t("build.rfi.officialResponse")}</label>
              <textarea rows={4} value={response} onChange={(e) => setResponse(e.target.value)} />
            </>
          )}
          <label>{t("common:fields.comment")}</label>
          <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
          {msg && <p className="error">{msg}</p>}
          <div className="row">
            <div className="spacer" />
            <button className="primary" disabled={!outcome || (needsResponse && !response.trim())} onClick={() => void send()}>
              {t("build.flow.actions.respond")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function minutesInput(item: MinutesItem): MinutesItemInput {
  return {
    id: item.id,
    konu: item.konu,
    karar: item.karar ?? "",
    sorumluUserId: item.sorumluUserId ?? null,
    sorumluCompanyId: item.sorumluCompanyId ?? null,
    termin: item.termin ?? null,
  };
}

/** Attendees, agenda, minutes and carried actions of a meeting when the Manage package is absent. */
function CoreMeetingBox({
  w,
  members,
  companies,
  onChanged,
  onNext,
}: {
  w: WorkDetailDto;
  members: MemberDto[];
  companies: CompanyDto[];
  onChanged(): void;
  onNext(): void;
}) {
  const { t } = useTranslation(["works", "common"]);
  const project = useProject();
  const meeting = w.build!.meeting!;
  const editable = w.canEdit;
  const [attendees, setAttendees] = useState<MeetingAttendee[]>(meeting.attendees);
  const [agenda, setAgenda] = useState<MeetingAgendaItem[]>(meeting.agenda);
  const [items, setItems] = useState<MinutesItemInput[]>(meeting.minutes.items.map(minutesInput));
  const [notes, setNotes] = useState(meeting.minutes.notes ?? "");
  const [externalName, setExternalName] = useState("");
  const [externalCompany, setExternalCompany] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAttendees(meeting.attendees);
    setAgenda(meeting.agenda);
    setItems(meeting.minutes.items.map(minutesInput));
    setNotes(meeting.minutes.notes ?? "");
  }, [meeting]);

  const attendeeName = (a: MeetingAttendee) =>
    (a.userId ? members.find((m) => m.userId === a.userId)?.name : null) ?? a.name ?? "?";
  const attendeeCompany = (a: MeetingAttendee) =>
    (a.companyId ? companies.find((c) => c.id === a.companyId)?.name ?? members.find((m) => m.userId === a.userId)?.companyName : null) ??
    a.companyText ??
    "";
  const freeMembers = members.filter((m) => !attendees.some((a) => a.userId === m.userId));
  const patchItem = (index: number, patch: Partial<MinutesItemInput>) =>
    setItems((cur) => cur.map((x, i) => (i === index ? { ...x, ...patch } : x)));

  async function saveMeeting() {
    setMsg(null);
    setError(null);
    try {
      await buildApi.saveMeeting(project.id, w.id, { attendees, agenda: agenda.filter((a) => a.text.trim()) });
      setMsg(t("meeting.messages.saved"));
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function saveMinutes() {
    setMsg(null);
    setError(null);
    try {
      const payload = items
        .filter((x) => x.konu.trim())
        .map((x) => ({
          ...x,
          karar: x.karar?.trim() || null,
          sorumluUserId: x.sorumluUserId || null,
          sorumluCompanyId: x.sorumluCompanyId || null,
          termin: x.termin || null,
        }));
      const r = await buildApi.saveMinutes(project.id, w.id, { items: payload, notes: notes.trim() || null });
      setMsg(t("meeting.messages.minutesSaved", { created: r.created, updated: r.updated }));
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const actions = w.build?.children ?? [];
  const carried = w.build?.carried ?? [];

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="row wrap">
        <h3 style={{ margin: 0 }}>{t("meeting.title")}</h3>
        <div className="spacer" />
        <a className="btn" href={buildApi.minutesPdfUrl(project.id, w.id)} target="_blank" rel="noreferrer">
          {t("meeting.actions.minutesPdf")}
        </a>
        {meeting.nextMeetingId ? (
          <Link className="btn" to={`/projects/${project.id}/works/${meeting.nextMeetingId}`}>
            {t("meeting.actions.openNext")}
          </Link>
        ) : (
          w.canEdit && (
            <button className="small" onClick={() => onNext()}>
              {t("meeting.actions.createNext")}
            </button>
          )
        )}
      </div>
      {msg && <p className="muted small" role="status">{msg}</p>}
      {error && <p className="error">{error}</p>}

      <h4>{t("meeting.attendees.title")}</h4>
      {attendees.map((a, i) => (
        <div key={`${a.userId ?? a.name ?? "attendee"}-${i}`} className="row wrap small">
          <label className="check">
            <input
              type="checkbox"
              checked={!!a.present}
              disabled={!editable}
              onChange={(e) => setAttendees((cur) => cur.map((x, j) => (j === i ? { ...x, present: e.target.checked } : x)))}
            />{" "}
            {t("meeting.attendees.options.present")}
          </label>
          <span>{attendeeName(a)}</span>
          {attendeeCompany(a) && <span className="muted">{attendeeCompany(a)}</span>}
          {editable && (
            <button type="button" className="ghost small" onClick={() => setAttendees((cur) => cur.filter((_, j) => j !== i))}>
              {t("common:actions.remove")}
            </button>
          )}
        </div>
      ))}
      {editable && (
        <div className="row wrap">
          <select
            aria-label={t("meeting.attendees.options.addMember")}
            value=""
            onChange={(e) => {
              const m = members.find((x) => x.userId === e.target.value);
              if (!m) return;
              setAttendees((cur) => [...cur, { userId: m.userId, name: m.name, companyId: m.companyId, companyText: null, present: false }]);
            }}
          >
            <option value="">{t("meeting.attendees.options.addMember")}</option>
            {freeMembers.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
                {m.companyName ? ` — ${m.companyName}` : ""}
              </option>
            ))}
          </select>
          <input
            placeholder={t("meeting.attendees.namePlaceholder")}
            value={externalName}
            onChange={(e) => setExternalName(e.target.value)}
          />
          <input
            placeholder={t("common:fields.company")}
            value={externalCompany}
            onChange={(e) => setExternalCompany(e.target.value)}
          />
          <button
            type="button"
            disabled={!externalName.trim()}
            onClick={() => {
              setAttendees((cur) => [
                ...cur,
                { userId: null, name: externalName.trim(), companyId: null, companyText: externalCompany.trim() || null, present: false },
              ]);
              setExternalName("");
              setExternalCompany("");
            }}
          >
            {t("meeting.attendees.actions.addExternal")}
          </button>
        </div>
      )}

      <h4>{t("meeting.agenda.title")}</h4>
      {agenda.map((a, i) => (
        <div key={i} className="row wrap">
          <input
            style={{ flex: 1, minWidth: 180 }}
            value={a.text}
            disabled={!editable}
            onChange={(e) => setAgenda((cur) => cur.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
          />
          {editable && (
            <button type="button" className="ghost small" onClick={() => setAgenda((cur) => cur.filter((_, j) => j !== i))}>
              {t("common:actions.remove")}
            </button>
          )}
        </div>
      ))}
      {editable && (
        <div className="row wrap">
          <button type="button" onClick={() => setAgenda((cur) => [...cur, { text: "", note: null }])}>
            {t("meeting.agenda.actions.add")}
          </button>
          <button type="button" className="primary" onClick={() => void saveMeeting()}>
            {t("common:actions.save")}
          </button>
        </div>
      )}

      <h4>{t("meeting.minutes.title")}</h4>
      <p className="muted small">{t("meeting.minutes.hint")}</p>
      <div style={{ overflowX: "auto" }}>
        <table className="phone-cards">
          <thead>
            <tr>
              <th>{t("meeting.minutes.subjectPlaceholder")}</th>
              <th>{t("meeting.minutes.decisionPlaceholder")}</th>
              <th>{t("common:fields.assignee")}</th>
              <th>{t("common:fields.company")}</th>
              <th>{t("common:fields.dueDate")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((item, i) => (
              <tr key={item.id ?? `new-${i}`}>
                <td>
                  <input value={item.konu} disabled={!editable} onChange={(e) => patchItem(i, { konu: e.target.value })} />
                </td>
                <td>
                  <input
                    placeholder={t("meeting.minutes.decisionPlaceholder")}
                    value={item.karar ?? ""}
                    disabled={!editable}
                    onChange={(e) => patchItem(i, { karar: e.target.value })}
                  />
                </td>
                <td>
                  <select
                    aria-label={t("common:fields.assignee")}
                    value={item.sorumluUserId ?? ""}
                    disabled={!editable}
                    onChange={(e) => patchItem(i, { sorumluUserId: e.target.value || null })}
                  >
                    <option value="">—</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    aria-label={t("common:fields.company")}
                    value={item.sorumluCompanyId ?? ""}
                    disabled={!editable}
                    onChange={(e) => patchItem(i, { sorumluCompanyId: e.target.value || null })}
                  >
                    <option value="">—</option>
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type="date"
                    aria-label={t("common:fields.dueDate")}
                    value={item.termin ?? ""}
                    disabled={!editable}
                    onChange={(e) => patchItem(i, { termin: e.target.value || null })}
                  />
                </td>
                <td>
                  {editable && (
                    <button type="button" className="ghost small" onClick={() => setItems((cur) => cur.filter((_, j) => j !== i))}>
                      {t("common:actions.remove")}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editable && (
        <div className="row wrap">
          <button
            type="button"
            onClick={() =>
              setItems((cur) => [
                ...cur,
                { konu: "", karar: "", sorumluUserId: null, sorumluCompanyId: null, termin: null },
              ])
            }
          >
            {t("meeting.minutes.actions.addItem")}
          </button>
        </div>
      )}
      <label>
        {t("meeting.minutes.fields.notes")}
        <textarea rows={2} value={notes} disabled={!editable} onChange={(e) => setNotes(e.target.value)} />
      </label>
      {editable && (
        <div className="row wrap">
          <div className="spacer" />
          <button type="button" className="primary" onClick={() => void saveMinutes()}>
            {t("meeting.minutes.actions.save")}
          </button>
        </div>
      )}

      <h4>{t("meeting.actionsList.title")}</h4>
      {actions.length === 0 ? (
        <p className="muted small">{t("meeting.actionsList.empty")}</p>
      ) : (
        <ul>
          {actions.map((x) => (
            <li key={x.id}>
              <Link to={`/projects/${project.id}/works/${x.id}`}>
                {x.number} · {x.title}
              </Link>{" "}
              <span className={`badge ${x.statusTone}`}>{x.statusLabel}</span>
              {x.dueDate && <span className="muted small"> · {formatDate(x.dueDate)}</span>}
            </li>
          ))}
        </ul>
      )}
      {carried.length > 0 && (
        <>
          <h4>{t("meeting.carried.title")}</h4>
          <ul>
            {carried.map((x) => (
              <li key={x.id}>
                <Link to={`/projects/${project.id}/works/${x.id}`}>
                  {x.number} · {x.title}
                </Link>{" "}
                <span className={`badge ${x.statusTone}`}>{x.statusLabel}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
