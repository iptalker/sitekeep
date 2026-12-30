/** Core submittal import dialog: preview rows/packages, choose recipients and create works. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { RegisterImportResultDto } from "@sitekeep/shared";
import { api } from "../../../shared/api/api";
import { buildApi } from "../../../shared/api/api-works";
import { useLoad, useProject } from "../../../app/context/project";
import { Dialog } from "../../../shared/ui/Dialog";
import { LoadingIndicator } from "../../../shared/ui/LoadingIndicator";

type Source =
  | { format: "json"; items: unknown[] }
  | { format: "csv" | "xlsx"; content: string; name: string };

export function SubmittalImportDialog({
  items,
  onClose,
  onDone,
}: {
  items?: unknown[];
  onClose(): void;
  onDone(): void;
}) {
  const { t } = useTranslation(["works", "common"]);
  const project = useProject();
  const { data: companies } = useLoad(() => api.projectCompanies(project.id), [project.id]);
  const [source, setSource] = useState<Source | null>(items ? { format: "json", items } : null);
  const [packages, setPackages] = useState<"none" | "section" | "kind">("section");
  const [recipients, setRecipients] = useState<string[]>([]);
  const [preview, setPreview] = useState<RegisterImportResultDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!source) {
      setPreview(null);
      return;
    }
    let alive = true;
    setBusy(true);
    setError(null);
    setPreview(null);
    buildApi
      .importRegister(project.id, { ...source, dryRun: true, packages, toCompanyIds: recipients })
      .then(
        (r) => alive && setPreview(r),
        (e: Error) => alive && setError(e.message),
      )
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, source, packages, recipients]);

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setPreview(null);
    try {
      const lower = file.name.toLocaleLowerCase();
      if (lower.endsWith(".xlsx")) {
        const content = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        });
        setSource({ format: "xlsx", content, name: file.name });
      } else if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
        setSource({ format: "csv", content: await file.text(), name: file.name });
      } else {
        setError(t("submittalImport.fileType"));
      }
    } catch (e) {
      setError((e as Error).message || t("submittalImport.fileError"));
    }
  }

  async function runImport() {
    if (!source) return;
    setBusy(true);
    setError(null);
    try {
      const r = await buildApi.importRegister(project.id, { ...source, dryRun: false, packages, toCompanyIds: recipients });
      if (r.created) onDone();
      else setPreview(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={t("submittalImport.title")} onClose={onClose} wide>
      <p className="muted small" style={{ marginTop: 0 }}>{t("submittalImport.hint")}</p>
      {!items && (
        <div className="row wrap" style={{ marginBottom: 8 }}>
          <input
            type="file"
            accept=".csv,.txt,.xlsx"
            onChange={(e) => void chooseFile(e.target.files?.[0])}
          />
          <span className="muted small">{source && "name" in source ? source.name : t("submittalImport.chooseFile")}</span>
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "0 12px" }}>
        <div>
          <label htmlFor="import-packages">{t("submittalImport.packages")}</label>
          <select id="import-packages" value={packages} onChange={(e) => setPackages(e.target.value as "none" | "section" | "kind")}>
            <option value="none">{t("submittalImport.packagesNone")}</option>
            <option value="section">{t("submittalImport.packagesSection")}</option>
            <option value="kind">{t("submittalImport.packagesKind")}</option>
          </select>
        </div>
        <div>
          <label htmlFor="import-recipients">{t("submittalImport.recipients")}</label>
          <select
            id="import-recipients"
            multiple
            size={Math.min(5, Math.max(2, companies?.length ?? 2))}
            value={recipients}
            onChange={(e) => setRecipients([...e.target.selectedOptions].map((o) => o.value))}
          >
            {(companies ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
      </div>
      {busy && <LoadingIndicator />}
      {error && <p className="error">{error}</p>}
      {preview && (
        <>
          <div className="row wrap" style={{ marginTop: 8 }}>
            <strong>{t("submittalImport.previewTitle")}</strong>
            <span className="badge ok">{t("submittalImport.valid", { count: preview.valid })}</span>
            {preview.invalid > 0 && <span className="badge warn">{t("submittalImport.invalid", { count: preview.invalid })}</span>}
          </div>
          {preview.valid === 0 && <p className="muted small">{t("submittalImport.noValid")}</p>}
          {preview.packages.length > 0 && (
            <ul className="small">
              {preview.packages.map((p) => (
                <li key={p.key}>{p.bolum} · {p.discipline} · {p.count}</li>
              ))}
            </ul>
          )}
          <div style={{ overflowX: "auto", maxHeight: 300 }}>
            <table className="phone-cards">
              <thead>
                <tr>
                  <th>{t("submittalImport.columns.row")}</th>
                  <th>{t("submittalImport.columns.title")}</th>
                  <th>{t("submittalImport.columns.kind")}</th>
                  <th>{t("submittalImport.columns.discipline")}</th>
                  <th>{t("submittalImport.columns.package")}</th>
                  <th>{t("submittalImport.columns.problems")}</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.slice(0, 200).map((row) => (
                  <tr key={row.row}>
                    <td>{row.row}</td>
                    <td>{row.title}</td>
                    <td>{row.kind ?? "—"}</td>
                    <td>{row.discipline ?? "—"}</td>
                    <td>{row.packageKey ?? "—"}</td>
                    <td className={row.problems.length ? "error small" : "small"}>{row.problems.join("; ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="dialog-actions">
        <button type="button" onClick={onClose}>{t("common:actions.cancel")}</button>
        <button
          type="button"
          className="primary"
          disabled={busy || !preview || preview.valid === 0}
          onClick={() => void runImport()}
        >
          {t("submittalImport.import")}
        </button>
      </div>
    </Dialog>
  );
}
