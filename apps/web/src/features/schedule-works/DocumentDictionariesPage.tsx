/** Project administrator's dictionaries for Russian document classification. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  DocumentCategory,
  DocumentDictionaryItemDto,
  DocumentDictionaryKind,
  DocumentDictionariesDto,
  WorkflowTemplateDto,
} from "@sitekeep/shared";
import { useLoad, useProject } from "../../app/context/project";
import { api } from "../../shared/api/api";
import { LoadingIndicator } from "../../shared/ui/LoadingIndicator";
import { Icon } from "../../shared/ui/Icon";
import { documentDictionariesApi } from "./document-dictionaries-api";

type SectionKind = "shifr" | "discipline" | "type" | "stage";
const SECTIONS: { kind: SectionKind; items: keyof DocumentDictionariesDto }[] = [
  { kind: "shifr", items: "shifrs" },
  { kind: "discipline", items: "disciplines" },
  { kind: "type", items: "types" },
  { kind: "stage", items: "stages" },
];

function DictionarySection({
  kind,
  items,
  canEdit,
  templates,
  onChanged,
}: {
  kind: SectionKind;
  items: readonly DocumentDictionaryItemDto[];
  canEdit: boolean;
  templates: readonly WorkflowTemplateDto[];
  onChanged(): void;
}) {
  const { t } = useTranslation(["schedule", "common"]);
  const project = useProject();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [category, setCategory] = useState<DocumentCategory>("project");
  const [busy, setBusy] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      await documentDictionariesApi.add(project.id, {
        kind: kind as DocumentDictionaryKind,
        name: name.trim(),
        ...(code.trim() ? { code: code.trim() } : {}),
        ...(kind === "type" ? { category } : {}),
      });
      setName("");
      setCode("");
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (row: DocumentDictionaryItemDto) => {
    if (!window.confirm(t("documentDictionaries.deleteConfirm", { name: row.name }))) return;
    setError(null);
    try {
      await documentDictionariesApi.remove(project.id, row.id);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const setDefaultRoute = async (row: DocumentDictionaryItemDto, templateId: string) => {
    setSavingId(row.id);
    setError(null);
    try {
      await documentDictionariesApi.setDefaultWorkflow(project.id, row.id, templateId || null);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingId(null);
    }
  };
  const templateName = (id: string | null) => templates.find((x) => x.id === id)?.name ?? null;
  const title = t(`documentDictionaries.sections.${kind}`);
  return (
    <section className="card stack" data-testid={`dictionary-${kind}`}>
      <h2 style={{ margin: 0 }}>{title}</h2>
      {items.length === 0 ? (
        <p className="muted small">{t("documentDictionaries.empty")}</p>
      ) : (
        <div className="schedule-works-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t("documentDictionaries.code")}</th>
                <th>{t("documentDictionaries.name")}</th>
                {kind === "type" && <th>{t("documentDictionaries.category")}</th>}
                {kind === "type" && <th>{t("documentDictionaries.defaultRoute")}</th>}
                {canEdit && <th aria-label={t("common:actions.delete")} />}
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.id}>
                  <td className="mono">{row.code}</td>
                  <td>{row.name}</td>
                  {kind === "type" && <td>{t(`documentDictionaries.categoryLabels.${row.category ?? "project"}`)}</td>}
                  {kind === "type" && (
                    <td>
                      {canEdit ? (
                        <select
                          aria-label={t("documentDictionaries.defaultRoute")}
                          disabled={savingId === row.id}
                          value={row.defaultWorkflowTemplateId ?? ""}
                          onChange={(e) => void setDefaultRoute(row, e.target.value)}
                        >
                          <option value="">{t("documentDictionaries.noDefaultRoute")}</option>
                          {templates.map((tpl) => (
                            <option key={tpl.id} value={tpl.id}>
                              {tpl.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        templateName(row.defaultWorkflowTemplateId) ?? "—"
                      )}
                    </td>
                  )}
                  {canEdit && (
                    <td>
                      <button type="button" className="ghost" aria-label={t("common:actions.delete")} onClick={() => void remove(row)}>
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
      {canEdit && (
        <form
          className="row wrap"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <input aria-label={t("documentDictionaries.name")} placeholder={t("documentDictionaries.name")} maxLength={200} required value={name} onChange={(e) => setName(e.target.value)} />
          <input aria-label={t("documentDictionaries.code")} placeholder={t("documentDictionaries.code")} maxLength={80} value={code} onChange={(e) => setCode(e.target.value)} />
          {kind === "type" && (
            <select aria-label={t("documentDictionaries.category")} value={category} onChange={(e) => setCategory(e.target.value as DocumentCategory)}>
              {(["project", "executive", "support"] as const).map((c) => (
                <option key={c} value={c}>
                  {t(`documentDictionaries.categoryLabels.${c}`)}
                </option>
              ))}
            </select>
          )}
          <button type="submit" disabled={busy || !name.trim()}>
            <Icon name="plus" size={14} /> {t("common:actions.add")}
          </button>
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export function DocumentDictionariesPage() {
  const { t } = useTranslation(["schedule", "common"]);
  const project = useProject();
  const canEdit = !!project.isProjectAdmin;
  const load = useLoad(() => documentDictionariesApi.get(project.id), [project.id]);
  const templatesLoad = useLoad(() => api.workflowTemplates(project.id, "review"), [project.id]);
  const data = load.data?.shifrs
    ? load.data
    : (() => {
        const empty: DocumentDictionariesDto = { shifrs: [], disciplines: [], types: [], stages: [] };
        for (const s of SECTIONS) for (const x of load.data?.[s.items] ?? []) (empty[s.items] as DocumentDictionaryItemDto[]).push(x);
        return empty;
      })();
  return (
    <div className="page stack" data-testid="document-dictionaries">
      <div className="page-header">
        <div>
          <h1>{t("documentDictionaries.title")}</h1>
          <p>{t("documentDictionaries.description")}</p>
        </div>
      </div>
      {load.error && <div className="error">{load.error}</div>}
      {templatesLoad.error && <div className="error">{templatesLoad.error}</div>}
      {!load.data && !load.error && <LoadingIndicator />}
      {load.data && (
        <>
          {!canEdit && <p className="muted small">{t("documentDictionaries.readonlyHint")}</p>}
          {SECTIONS.map((s) => (
            <DictionarySection
              key={s.kind}
              kind={s.kind}
              items={data[s.items]}
              canEdit={canEdit}
              templates={templatesLoad.data ?? []}
              onChanged={load.reload}
            />
          ))}
        </>
      )}
    </div>
  );
}
