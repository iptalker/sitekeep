/** Project administrator's dictionaries for Russian document classification. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { DocumentCategory, DocumentDictionaryItemDto, DocumentDictionaryKind, DocumentDictionariesDto } from "@sitekeep/shared";
import { useLoad, useProject } from "../../app/context/project";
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
  onChanged,
}: {
  kind: SectionKind;
  items: readonly DocumentDictionaryItemDto[];
  canEdit: boolean;
  onChanged(): void;
}) {
  const { t } = useTranslation(["schedule", "common"]);
  const project = useProject();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [category, setCategory] = useState<DocumentCategory>("project");
  const [busy, setBusy] = useState(false);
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
                {canEdit && <th aria-label={t("common:actions.delete")} />}
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.id}>
                  <td className="mono">{row.code}</td>
                  <td>{row.name}</td>
                  {kind === "type" && <td>{t(`documentDictionaries.categoryLabels.${row.category ?? "project"}`)}</td>}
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
      {!load.data && !load.error && <LoadingIndicator />}
      {load.data && (
        <>
          {!canEdit && <p className="muted small">{t("documentDictionaries.readonlyHint")}</p>}
          {SECTIONS.map((s) => (
            <DictionarySection key={s.kind} kind={s.kind} items={data[s.items]} canEdit={canEdit} onChanged={load.reload} />
          ))}
        </>
      )}
    </div>
  );
}
