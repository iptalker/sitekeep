/** Edit the Russian document classification (at least the free-form shifr) of an existing file. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  SHIFR_REQUIRED_STAGES,
  shifrLookupKey,
  splitShifrDiscipline,
  type DeliverableDto,
  type DocumentCategory,
  type DocumentClassificationDto,
} from "@sitekeep/shared";
import { deliveryPlanApi } from "../../delivery-plan/api";
import { documentsApi } from "../api";
import { documentDictionariesApi } from "../../schedule-works/document-dictionaries-api";
import { useLoad } from "../../../app/context/project";
import { Dialog } from "../../../shared/ui/Dialog";

interface Draft {
  category: DocumentCategory | "";
  docTypeId: string;
  disciplineId: string;
  stageId: string;
  shifr: string;
  sheetNo: string;
  planDeliverableId: string;
}

export function FileClassificationDialog({
  projectId,
  file,
  onClose,
  onDone,
}: {
  projectId: string;
  file: { id: string; name: string; classification?: DocumentClassificationDto | null };
  onClose(): void;
  onDone(): void;
}) {
  const { t } = useTranslation(["documents", "common"]);
  const { data: dicts, error: dictsError } = useLoad(() => documentDictionariesApi.get(projectId), [projectId]);
  const { data: plan } = useLoad(() => deliveryPlanApi.plan(projectId).catch(() => ({ deliverables: [] as DeliverableDto[] })), [projectId]);
  const [cls, setCls] = useState<Draft>({
    category: file.classification?.category ?? "",
    docTypeId: file.classification?.docTypeId ?? "",
    disciplineId: file.classification?.disciplineId ?? "",
    stageId: file.classification?.stageId ?? "",
    shifr: "",
    sheetNo: file.classification?.sheetNo ?? "",
    planDeliverableId: file.classification?.planDeliverableId ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!dicts) return;
    setCls((cur) => {
      if (cur.shifr) return cur;
      const hit = file.classification?.shifrId ? dicts.shifrs.find((x) => x.id === file.classification!.shifrId) : undefined;
      return hit ? { ...cur, shifr: hit.code || hit.name } : cur;
    });
  }, [dicts, file.classification]);

  const autoStage = cls.category === "executive" ? dicts?.stages.find((x) => x.code === "ИД") : undefined;
  // Editing an already classified document changes its shifr (and discipline); category, type and
  // stage stay fixed, so changing the type/stage still means creating another document.
  const lockedType = !!file.classification?.category && !!file.classification?.docTypeId;
  const stageId = cls.stageId || autoStage?.id || "";
  const stage = dicts?.stages.find((x) => x.id === stageId);
  const docType = dicts?.types.find((x) => x.id === cls.docTypeId);
  const disciplineRequired = cls.category === "project";
  const shifrRequired = !!stage && (SHIFR_REQUIRED_STAGES as readonly string[]).includes(stage.code);
  const valid =
    !!cls.category &&
    !!docType &&
    docType.category === cls.category &&
    (!disciplineRequired || !!cls.disciplineId) &&
    (!shifrRequired || !!cls.shifr.trim());
  const planShifrMatches = (p: DeliverableDto) => {
    if (!p.shifrId) return true;
    const known = dicts?.shifrs.find((x) => x.id === p.shifrId);
    return !!known && shifrLookupKey(known.code) === shifrLookupKey(cls.shifr);
  };
  const planCandidates = (plan?.deliverables ?? []).filter(
    (p) =>
      cls.category &&
      p.category === cls.category &&
      p.docTypeId === cls.docTypeId &&
      (p.disciplineId ?? null) === (cls.disciplineId || null) &&
      (!p.stageId || p.stageId === (stageId || null)) &&
      planShifrMatches(p),
  );

  function setShifr(value: string) {
    if (!dicts) {
      setCls((cur) => ({ ...cur, shifr: value, planDeliverableId: "" }));
      return;
    }
    const split = splitShifrDiscipline(value, dicts.disciplines.map((x) => x.code));
    const tail = split.disciplineCode
      ? dicts.disciplines.find((x) => shifrLookupKey(x.code) === shifrLookupKey(split.disciplineCode!))
      : undefined;
    setCls((cur) => ({
      ...cur,
      shifr: tail ? split.shifr : value,
      ...(tail ? { disciplineId: tail.id } : {}),
      planDeliverableId: "",
    }));
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await documentsApi.updateFile(projectId, file.id, {
        classification: {
          category: cls.category || null,
          docTypeId: cls.docTypeId || null,
          disciplineId: cls.disciplineId || null,
          stageId: stageId || null,
          shifr: cls.shifr.trim() || null,
          sheetNo: cls.sheetNo.trim() || null,
          planDeliverableId: cls.planDeliverableId || null,
        },
      });
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog title={t("documentClassification.heading")} onClose={onClose} wide>
      <p className="mono small" style={{ marginTop: 0 }}>{file.name}</p>
      {dictsError ? (
        <p className="error small">{t("documentClassification.loadError")}</p>
      ) : !dicts ? (
        <p className="muted small">{t("documentClassification.loading")}</p>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "0 12px" }}>
            <div>
              <label htmlFor="file-class-category">
                {t("documentClassification.category")}
                <span style={{ color: "var(--danger)" }}> *</span>
              </label>
              <select
                id="file-class-category"
                value={cls.category}
                disabled={lockedType}
                onChange={(e) => {
                  const category = e.target.value as DocumentCategory | "";
                  setCls((c) => ({
                    ...c,
                    category,
                    docTypeId: "",
                    stageId: category === "executive" ? (dicts.stages.find((s) => s.code === "ИД")?.id ?? "") : "",
                    shifr: "",
                    planDeliverableId: "",
                  }));
                }}
              >
                <option value="">{t("documentClassification.chooseCategory")}</option>
                {(["project", "executive", "support"] as const).map((c) => (
                  <option key={c} value={c}>{t(`documentClassification.categories.${c}`)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="file-class-type">
                {t("documentClassification.type")}
                <span style={{ color: "var(--danger)" }}> *</span>
              </label>
              <select
                id="file-class-type"
                value={cls.docTypeId}
                disabled={!cls.category || lockedType}
                onChange={(e) => setCls((c) => ({ ...c, docTypeId: e.target.value, planDeliverableId: "" }))}
              >
                <option value="">{t("documentClassification.chooseType")}</option>
                {dicts.types.filter((x) => x.category === cls.category).map((x) => (
                  <option key={x.id} value={x.id}>{x.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="file-class-discipline">
                {t("documentClassification.discipline")}
                {disciplineRequired && <span style={{ color: "var(--danger)" }}> *</span>}
              </label>
              <select
                id="file-class-discipline"
                value={cls.disciplineId}
                onChange={(e) => setCls((c) => ({ ...c, disciplineId: e.target.value, planDeliverableId: "" }))}
              >
                <option value="">{t("documentClassification.chooseDiscipline")}</option>
                {dicts.disciplines.map((x) => (
                  <option key={x.id} value={x.id}>{x.code} — {x.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="file-class-stage">{t("documentClassification.stage")}</label>
              <select
                id="file-class-stage"
                value={cls.stageId}
                disabled={lockedType}
                onChange={(e) => setCls((c) => ({ ...c, stageId: e.target.value, planDeliverableId: "" }))}
              >
                <option value="">{t("documentClassification.chooseStage")}</option>
                {dicts.stages.map((x) => (
                  <option key={x.id} value={x.id}>{x.code} — {x.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="file-class-shifr">
                {t("documentClassification.shifr")}
                {shifrRequired && <span style={{ color: "var(--danger)" }}> *</span>}
              </label>
              <input
                id="file-class-shifr"
                list="file-class-shifr-list"
                value={cls.shifr}
                maxLength={120}
                placeholder={t("documentClassification.shifrPlaceholder")}
                autoComplete="off"
                onChange={(e) => setShifr(e.target.value)}
              />
              <datalist id="file-class-shifr-list">
                {dicts.shifrs.map((x) => (
                  <option key={x.id} value={x.code}>
                    {x.name && x.name !== x.code ? `${x.code} — ${x.name}` : x.code}
                  </option>
                ))}
              </datalist>
              <span className="muted small">
                {dicts.shifrs.length === 0 ? t("documentClassification.shifrsEmpty") : t("documentClassification.shifrFreeHint")}
              </span>
            </div>
            <div>
              <label htmlFor="file-class-sheet">{t("documentClassification.sheetNo")}</label>
              <input
                id="file-class-sheet"
                value={cls.sheetNo}
                maxLength={50}
                onChange={(e) => setCls((c) => ({ ...c, sheetNo: e.target.value }))}
              />
            </div>
          </div>
          {shifrRequired && <p className="small muted">{t("documentClassification.shifrRequired")}</p>}
          {cls.category === "executive" && <p className="small muted">{t("documentClassification.executiveStageHint")}</p>}
          <div style={{ marginTop: 10 }}>
            <label htmlFor="file-class-plan">{t("documentClassification.planPosition")}</label>
            {!plan ? (
              <p className="muted small">{t("documentClassification.planLoading")}</p>
            ) : valid ? (
              planCandidates.length ? (
                <select
                  id="file-class-plan"
                  value={cls.planDeliverableId}
                  onChange={(e) => setCls((c) => ({ ...c, planDeliverableId: e.target.value }))}
                >
                  <option value="">{t("documentClassification.noPlanPosition")}</option>
                  {planCandidates.map((p) => (
                    <option key={p.id} value={p.id}>{p.code} — {p.title}</option>
                  ))}
                </select>
              ) : (
                <p className="muted small">{t("documentClassification.noCandidates")}</p>
              )
            ) : (
              <p className="muted small">{t("documentClassification.planAfterFields")}</p>
            )}
          </div>
          {error && <p className="error">{error}</p>}
          <div className="dialog-actions">
            <button type="button" onClick={onClose}>{t("common:actions.cancel")}</button>
            <button type="button" className="primary" disabled={busy || !valid} onClick={() => void save()}>
              {t("common:actions.save")}
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
