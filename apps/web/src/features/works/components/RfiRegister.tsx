/** Core RFI log: the project's requests for information, duties and the Excel export. */
import { useTranslation } from "react-i18next";
import { buildApi } from "../../../shared/api/api-works";
import { formatDate } from "../../../shared/api/api";
import { useLoad, useProject } from "../../../app/context/project";
import { LoadingIndicator } from "../../../shared/ui/LoadingIndicator";

export function RfiRegister({ stamp, onOpen }: { stamp?: unknown; onOpen(id: string): void }) {
  const { t } = useTranslation(["works", "common"]);
  const project = useProject();
  const { data: rows, error } = useLoad(() => buildApi.rfiLog(project.id), [project.id, stamp]);
  if (error && !rows) return <p className="error">{error}</p>;
  if (!rows) return <LoadingIndicator />;
  const open = rows.filter((x) => !x.closed).length;
  const overdue = rows.filter((x) => x.overdue).length;
  return (
    <div>
      <div className="row wrap" style={{ alignItems: "center", marginBottom: 8 }}>
        <strong>{t("register.rfi.title")}</strong>
        <span className="muted small">{t("register.rfi.summary", { count: rows.length, open, overdue })}</span>
        <div className="spacer" />
        <a className="btn" href={buildApi.rfiLogXlsxUrl(project.id)} download>
          {t("register.actions.excel")}
        </a>
      </div>
      {error && <p className="error">{error}</p>}
      {rows.length === 0 ? (
        <p className="muted">{t("register.rfi.empty")}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="phone-cards">
            <thead>
              <tr>
                <th>{t("register.columns.number")}</th>
                <th>{t("register.columns.subject")}</th>
                <th>{t("register.columns.status")}</th>
                <th>{t("register.columns.category")}</th>
                <th>{t("register.columns.discipline")}</th>
                <th>{t("register.columns.priority")}</th>
                <th>{t("register.columns.from")}</th>
                <th>{t("register.columns.to")}</th>
                <th>{t("register.columns.ballInCourt")}</th>
                <th>{t("register.columns.due")}</th>
                <th>{t("register.columns.daysOpen")}</th>
                <th>{t("register.columns.submitted")}</th>
                <th>{t("register.columns.answered")}</th>
                <th>{t("register.columns.response")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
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
                  <td>
                    <span className={`badge ${x.statusTone}`}>{x.statusLabel}</span>
                  </td>
                  <td>{x.category ?? "—"}</td>
                  <td>{x.discipline ?? "—"}</td>
                  <td>{x.priority ?? "—"}</td>
                  <td>{x.from ?? "—"}</td>
                  <td>{x.to.join(", ") || "—"}</td>
                  <td>{x.ballInCourt.join(", ") || "—"}</td>
                  <td className={x.overdue ? "error" : undefined}>{x.dueDate ? formatDate(x.dueDate) : "—"}</td>
                  <td>{x.daysOpen ?? "—"}</td>
                  <td>{x.submittedAt ? formatDate(x.submittedAt) : "—"}</td>
                  <td>{x.answeredAt ? formatDate(x.answeredAt) : "—"}</td>
                  <td className="small" title={x.response ?? undefined} style={{ maxWidth: 280 }}>
                    {x.response ? (x.response.length > 120 ? `${x.response.slice(0, 120)}…` : x.response) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
