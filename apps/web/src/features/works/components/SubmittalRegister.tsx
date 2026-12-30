/** Core submittal register: submittal items, duties, grouping and the Excel/CSV export. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { buildApi } from "../../../shared/api/api-works";
import { formatDate } from "../../../shared/api/api";
import { useLoad, useProject } from "../../../app/context/project";
import { LoadingIndicator } from "../../../shared/ui/LoadingIndicator";
import { SubmittalImportDialog } from "./SubmittalImportDialog";

type GroupBy = "" | "section" | "kind" | "discipline";

export function SubmittalRegister({ stamp, onOpen }: { stamp?: unknown; onOpen(id: string): void }) {
  const { t } = useTranslation(["works", "common"]);
  const project = useProject();
  const { data: rows, error, reload } = useLoad(() => buildApi.submittalRegister(project.id), [project.id, stamp]);
  const [search, setSearch] = useState("");
  const [groupBy, setGroupBy] = useState<GroupBy>("");
  const [importing, setImporting] = useState(false);
  if (error && !rows) return <p className="error">{error}</p>;
  if (!rows) return <LoadingIndicator />;

  const needle = search.trim().toLocaleLowerCase();
  const shown = needle
    ? rows.filter((x) =>
        [x.number, x.title, x.sectionCode, x.sectionTitle, x.kind, x.kindLabel, x.discipline, x.packageNumber, x.from]
          .filter(Boolean)
          .some((v) => String(v).toLocaleLowerCase().includes(needle)),
      )
    : rows;
  let groups: { key: string; label: string; rows: typeof shown }[] = [{ key: "", label: "", rows: shown }];
  if (groupBy) {
    const keyOf = (x: (typeof shown)[number]) =>
      groupBy === "section" ? x.sectionCode ?? "—" : groupBy === "kind" ? x.kind ?? "—" : x.discipline ?? "—";
    const map = new Map<string, typeof shown>();
    for (const x of shown) map.set(keyOf(x), [...(map.get(keyOf(x)) ?? []), x]);
    groups = [...map.entries()].map(([key, list]) => ({ key, label: key, rows: list }));
  }

  return (
    <div>
      <div className="row wrap" style={{ alignItems: "center", marginBottom: 8 }}>
        <strong>{t("register.submittal.title")}</strong>
        <span className="muted small">{t("register.submittal.count", { count: rows.length })}</span>
        <div className="spacer" />
        <button type="button" onClick={() => setImporting(true)}>
          {t("submittalImport.import")}
        </button>
        <a className="btn" href={buildApi.submittalRegisterXlsxUrl(project.id)} download>
          {t("register.actions.excel")}
        </a>
      </div>
      <div className="row wrap" style={{ marginBottom: 8 }}>
        <input
          aria-label={t("register.columns.subject")}
          placeholder={t("register.columns.subject")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select aria-label={t("list.fields.groupBy")} value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)}>
          <option value="">{t("list.options.groupBy.none")}</option>
          <option value="section">{t("register.options.groupBy.section")}</option>
          <option value="kind">{t("register.options.groupBy.kind")}</option>
          <option value="discipline">{t("register.options.groupBy.discipline")}</option>
        </select>
      </div>
      {error && <p className="error">{error}</p>}
      {rows.length === 0 ? (
        <p className="muted">{t("register.submittal.empty")}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          {groups.map((g) => (
            <div key={g.key}>
              {g.key && <h4>{g.label} <span className="muted">({g.rows.length})</span></h4>}
              <table className="phone-cards">
                <thead>
                  <tr>
                    <th>{t("register.columns.number")}</th>
                    <th>{t("register.columns.subject")}</th>
                    <th>{t("register.columns.status")}</th>
                    <th>{t("register.columns.section")}</th>
                    <th>{t("register.columns.sectionTitle")}</th>
                    <th>{t("register.columns.kind")}</th>
                    <th>{t("register.columns.kindLabel")}</th>
                    <th>{t("register.columns.discipline")}</th>
                    <th>{t("register.columns.package")}</th>
                    <th>{t("register.columns.rev")}</th>
                    <th>{t("register.columns.due")}</th>
                    <th>{t("register.columns.submitted")}</th>
                    <th>{t("register.columns.decided")}</th>
                    <th>{t("register.columns.outcome")}</th>
                    <th>{t("register.columns.ballInCourt")}</th>
                    <th>{t("register.columns.from")}</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((x) => (
                    <tr key={x.id}>
                      <td className="mono">
                        <a
                          href={`/projects/${project.id}/works/${x.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            onOpen(x.id);
                          }}
                        >
                          {x.number}
                        </a>
                      </td>
                      <td>
                        <a
                          href={`/projects/${project.id}/works/${x.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            onOpen(x.id);
                          }}
                        >
                          {x.title}
                        </a>
                      </td>
                      <td><span className={`badge ${x.statusTone}`}>{x.statusLabel}</span></td>
                      <td>{x.sectionCode ?? "—"}</td>
                      <td>{x.sectionTitle ?? "—"}</td>
                      <td>{x.kind ?? "—"}</td>
                      <td>{x.kindLabel ?? "—"}</td>
                      <td>{x.discipline ?? "—"}</td>
                      <td>{x.packageNumber ?? "—"}</td>
                      <td>{x.rev}</td>
                      <td className={x.overdue ? "error" : undefined}>{x.dueDate ? formatDate(x.dueDate) : "—"}</td>
                      <td>{x.submittedAt ? formatDate(x.submittedAt) : "—"}</td>
                      <td>{x.decidedAt ? formatDate(x.decidedAt) : "—"}</td>
                      <td>{x.outcomeLabel ?? "—"}</td>
                      <td>{x.ballInCourt.join(", ") || "—"}</td>
                      <td>{x.from ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
      {importing && (
        <SubmittalImportDialog
          onClose={() => setImporting(false)}
          onDone={() => {
            setImporting(false);
            reload();
          }}
        />
      )}
    </div>
  );
}
