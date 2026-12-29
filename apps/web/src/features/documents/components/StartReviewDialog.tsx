import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { CDE_CODES_ENABLED, type FileDto, type WorkflowTemplateDto } from "@sitekeep/shared";
import { i18n, label } from "../../../i18n";
import { api, type ReviewPreview } from "../../../shared/api/api";
import { documentsApi } from "../api";
import { documentDictionariesApi } from "../../schedule-works/document-dictionaries-api";
import { recommendReviewTemplate } from "../review-default-template";
import { useLoad } from "../../../app/context/project";
import { Dialog } from "../../../shared/ui/Dialog";
import { FieldLabel, hintId } from "../../../shared/ui/FieldLabel";
import { FolderTree } from "./FolderTree";
import type { ReviewStep } from "./cde/CdeTransitions";

function withDays(name: string, days: number | null | undefined): string {
  return days ? i18n.t("documents:startReview.stageDays", { name, count: days }) : name;
}

function stageText(tpl: WorkflowTemplateDto): string {
  const stages = tpl.chain?.stages;
  if (!stages?.length) return tpl.steps.map((s, i) => `${i + 1}. ${withDays(s.name, s.days)}`).join(" → ");
  const origin = tpl.chain.originParty ? [label("reviewParty", tpl.chain.originParty)] : [];
  return [...origin, ...stages.map((s) => withDays(s.name || label("reviewParty", s.party), s.days))].join(" → ");
}

/**
 * Starts a document review on the current versions of the selected files. With `transition`
 * ("Send to Shared", "Publish"), the workflow and the copy target come from the project's ISO 19650
 * transition table, and the dialog shows the suitability the copies get and the proposed revisions.
 */
export function StartReviewDialog({
  projectId,
  rootFolderId,
  files,
  transition,
  onClose,
  onStarted,
}: {
  projectId: string;
  rootFolderId: string;
  files: FileDto[];
  transition?: ReviewStep | null;
  onClose(): void;
  onStarted(): void;
}) {
  const { t } = useTranslation(["documents", "common", "cde"]);
  const navigate = useNavigate();
  const { data: templates, error: tplError } = useLoad(() => api.workflowTemplates(projectId, "review"), [projectId]);
  const { data: classificationDicts } = useLoad(() => documentDictionariesApi.get(projectId), [projectId]);
  const [templateId, setTemplateId] = useState(transition?.workflowTemplateId ?? "");
  const [userChoseTemplate, setUserChoseTemplate] = useState(false);
  const [suitability, setSuitability] = useState("");
  const [name, setName] = useState(files.length === 1 ? files[0]!.name : "");
  const [note, setNote] = useState("");
  const [copy, setCopy] = useState(false);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [preview, setPreview] = useState<ReviewPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: target } = useLoad(
    () => (targetId ? documentsApi.folder(projectId, targetId) : Promise.resolve(null)),
    [projectId, targetId],
  );
  const template = templates?.find((tpl) => tpl.id === (templateId || templates[0]?.id));
  const recommendation = recommendReviewTemplate(files, classificationDicts?.types ?? []);
  // A manual choice always wins; a transition's fixed workflow also has priority over the type default.
  useEffect(() => {
    if (transition?.workflowTemplateId || userChoseTemplate) return;
    if (recommendation.templateId && templates?.some((tpl) => tpl.id === recommendation.templateId)) {
      setTemplateId(recommendation.templateId);
    } else if (recommendation.conflict) {
      setTemplateId("");
    }
  }, [transition?.workflowTemplateId, userChoseTemplate, recommendation.templateId, recommendation.conflict, templates]);
  // The template's copy rule is the default; the starter can change it.
  useEffect(() => {
    const rule = template?.chain?.copyTarget;
    // A state transition copies into the target state's folder (unless the template's rule names one).
    const target = transition?.targetFolderId && !rule?.folderId ? transition.targetFolderId : (rule?.folderId ?? null);
    setCopy(!!target);
    setTargetId(target);
  }, [template?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const input = template
    ? {
        name: name.trim() || null,
        note: note || null,
        templateId: template.id,
        versionIds: files.map((f) => f.latest.id),
        targetFolderId: copy ? targetId : null,
        targetSuitability: CDE_CODES_ENABLED ? suitability || null : null,
      }
    : null;
  const inputKey = JSON.stringify(input);

  // Preview: number, attribute-resolved assignees, per-file copy path and problems.
  useEffect(() => {
    if (!input) return;
    let live = true;
    const timer = setTimeout(() => {
      api
        .previewReview(projectId, input)
        .then((p) => live && setPreview(p))
        .catch(() => live && setPreview(null));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [inputKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    if (!input) return;
    setError(null);
    setBusy(true);
    try {
      const r = await api.startReview(projectId, input);
      onStarted();
      onClose();
      navigate(`/projects/${projectId}/reviews/${r.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const resolvedSteps = preview?.steps.filter((s) => s.resolvedBy) ?? [];
  const cde = copy ? preview?.cde : null;
  const title = transition
    ? t(transition.toState === "published" ? "cde:transitions.publish" : "cde:transitions.sendToShared")
    : t("startReview.title");

  return (
    <Dialog title={title} onClose={onClose} wide>
      <div className="muted small">
        {t("startReview.pinned", { count: files.length, files: files.map((f) => `${f.name} (V${f.currentVersion})`).join(", ") })}
      </div>
      <FieldLabel htmlFor="review-template" text={t("startReview.fields.template")} hint={t("startReview.hints.template")} />
      {tplError && <p className="error">{tplError}</p>}
      {templates?.length === 0 ? (
        <p className="notice">{t("startReview.noTemplates")}</p>
      ) : (
        <select
          id="review-template"
          aria-describedby={hintId("review-template")}
          value={template?.id ?? ""}
          onChange={(e) => {
            setTemplateId(e.target.value);
            setUserChoseTemplate(true);
          }}
        >
          {templates?.map((tpl) => (
            <option key={tpl.id} value={tpl.id}>
              {tpl.name}
            </option>
          ))}
        </select>
      )}
      {template && (
        <div className="small muted" style={{ marginTop: 4 }}>
          {stageText(template)}
        </div>
      )}
      {!transition?.workflowTemplateId && recommendation.templateId && template?.id === recommendation.templateId && (
        <div className="small muted" style={{ marginTop: 4 }} data-testid="review-default-route">
          {t("startReview.defaultByType", { types: recommendation.typeNames.join(", ") })}
        </div>
      )}
      {!transition?.workflowTemplateId && recommendation.conflict && !userChoseTemplate && (
        <div className="notice small" style={{ marginTop: 4 }} data-testid="review-default-route-conflict">
          {t("startReview.defaultConflict", { types: recommendation.typeNames.join(", ") })}
        </div>
      )}
      <FieldLabel
        htmlFor="review-name"
        text={t("startReview.fields.name")}
        hint={t("startReview.hints.name")}
      />
      <input id="review-name" aria-describedby={hintId("review-name")} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t("startReview.namePlaceholder")} />
      {resolvedSteps.length > 0 && (
        <div className="small muted" style={{ marginTop: 4 }}>
          {resolvedSteps.map((s) => `${s.name}: ${s.resolvedBy!.attribute} = ${s.resolvedBy!.values.join(", ")}`).join(" · ")}
        </div>
      )}
      <FieldLabel htmlFor="review-note" text={t("startReview.fields.note")} hint={t("startReview.hints.note")} />
      <textarea id="review-note" aria-describedby={hintId("review-note")} value={note} onChange={(e) => setNote(e.target.value)} style={{ minHeight: 60 }} />
      <label className="row" style={{ color: "var(--text)", fontSize: 13 }} title={t("startReview.hints.copy")}>
        <input type="checkbox" style={{ width: "auto" }} checked={copy} onChange={(e) => setCopy(e.target.checked)} />
        {t("startReview.options.copy")}
      </label>
      {copy && (
        <>
          <div className="row" style={{ alignItems: "stretch", gap: 12 }}>
            <div className="card" style={{ flex: 1, maxHeight: 260, overflow: "auto", padding: "8px 0" }}>
              <FolderTree
                projectId={projectId}
                rootId={rootFolderId}
                activeId={targetId ?? rootFolderId}
                version={0}
                onSelect={setTargetId}
              />
            </div>
            <div style={{ width: 280 }} className="small">
              <div className="muted">{t("startReview.fields.target")}</div>
              <strong>{target ? target.path.map((p) => p.name).join(" / ") : t("startReview.notSelected")}</strong>
              {target && !target.canUpload && <p className="error">{t("startReview.errors.noUpload")}</p>}
            </div>
          </div>
        </>
      )}
      {cde && (
        <div className="card stack small" data-testid="review-transition" style={{ marginTop: 8, padding: 8 }}>
          <div>
            <strong>{t("cde:transitions.dialog.heading")}</strong>{" "}
            {[...new Set(cde.files.map((f) => f.fromState))]
              .map((s) => `${s ? t(`cde:states.${s}`) : "—"} → ${t(`cde:states.${cde.toState}`)}`)
              .join(", ")}
          </div>
          {CDE_CODES_ENABLED && cde.enforce ? (
            <>
              <div className="row wrap">
                <label htmlFor="review-suitability" style={{ margin: 0 }}>
                  {t("cde:transitions.dialog.suitability")}
                </label>
                <select
                  id="review-suitability"
                  value={suitability || cde.suitabilityCode || ""}
                  onChange={(e) => setSuitability(e.target.value)}
                  style={{ width: "auto" }}
                >
                  {cde.allowedSuitability.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <span className="muted">{t("cde:transitions.dialog.revisions")}</span>{" "}
                {cde.files.map((f) => {
                  const name = files.find((x) => x.latest.id === f.versionId)?.name ?? "";
                  return (
                    <span key={f.versionId} className="mono" style={{ marginRight: 8 }} data-testid="proposed-revision">
                      {name}: {f.currentRevision ?? "—"} → {f.proposedRevision ?? "—"}
                    </span>
                  );
                })}
              </div>
            </>
          ) : CDE_CODES_ENABLED ? (
            <div className="muted">{t("cde:transitions.dialog.notEnforced")}</div>
          ) : null}
        </div>
      )}
      {preview && !preview.ok && (
        <div className="notice" style={{ marginTop: 8 }}>
          {preview.problems.map((p, i) => (
            <div key={i}>{p}</div>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <div className="dialog-actions">
        <button onClick={onClose}>{t("common:actions.cancel")}</button>
        <button
          className="primary"
          disabled={
            busy ||
            !template ||
            !name.trim() ||
            (copy && (!targetId || !target?.canUpload)) ||
            (!!preview && !preview.ok)
          }
          onClick={() => void start()}
        >
          {t("startReview.actions.start")}
        </button>
      </div>
    </Dialog>
  );
}
