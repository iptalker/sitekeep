/**
 * RFI log (the project's register of requests for information), part of the Community core since
 * phase 1. Manage's package used to provide this endpoint; the core now owns it when Manage is
 * not installed.
 */
import { asc, inArray } from "drizzle-orm";
import type { RfiLogRowDto } from "@sitekeep/shared";
import { projectAccess } from "../../core/security/access.js";
import { audit } from "../../core/platform/audit.js";
import { requestLanguage, tFor } from "../../i18n/index.js";
import { workRevisions } from "../../db/schema.js";
import { sendSheetList } from "../../sheets/export.js";
import { visibleWorks } from "../detail.js";
import { ballCompaniesOf } from "../workflow.js";
import { companyRows, isClosed, statusDef, todayIso } from "../service.js";
import type { WorksRouteContext } from "./route-helpers.js";

const textOf = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The register rows of the RFIs the caller may see (drafts of other companies stay hidden). */
export async function rfiLogRows(
  r: WorksRouteContext,
  a: Awaited<ReturnType<typeof projectAccess>>,
): Promise<RfiLogRowDto[]> {
  const { list } = await visibleWorks(r.db, a, (t) => t.category === "rfi");
  if (!list.length) return [];
  const ids = list.map(({ w }) => w.id);
  const revisions = await r.db
    .select()
    .from(workRevisions)
    .where(inArray(workRevisions.workId, ids))
    .orderBy(asc(workRevisions.rev));
  const revsOf = new Map<string, typeof revisions>();
  for (const rev of revisions) revsOf.set(rev.workId, [...(revsOf.get(rev.workId) ?? []), rev]);
  const ball = await ballCompaniesOf(r.db, a.project.id, list);
  const companies = await companyRows(r.db, [
    ...new Set(list.flatMap(({ w }) => [w.fromCompanyId, ...w.toCompanyIds, ...(ball.get(w.id) ?? [])])),
  ]);
  const code = (id: string) => companies.get(id)?.code ?? companies.get(id)?.name ?? id;
  const today = todayIso();
  const now = Date.now();
  const out = list.map(({ w, t }): RfiLogRowDto => {
    const revs = revsOf.get(w.id) ?? [];
    const first = revs[0];
    const answered = [...revs].reverse().find((x) => x.response || x.decidedAt);
    const closed = isClosed(t, w.status);
    const submittedAt = first?.submittedAt ?? null;
    const answeredAt = answered?.decidedAt ?? (answered ? answered.submittedAt : null);
    const end = answeredAt ?? (submittedAt ? new Date(now) : null);
    const daysOpen =
      submittedAt && end ? Math.max(0, Math.floor((end.getTime() - submittedAt.getTime()) / 86_400_000)) : null;
    const response = answered?.response ?? textOf(w.fields.resmi_cevap);
    return {
      id: w.id,
      number: w.number,
      title: w.title,
      status: w.status,
      statusLabel: statusDef(t, w.status).label,
      statusTone: statusDef(t, w.status).tone,
      closed,
      category: textOf(w.fields.kategori),
      discipline: textOf(w.fields.disiplin),
      priority: textOf(w.fields.oncelik),
      costImpact: textOf(w.fields.maliyet_etkisi),
      scheduleImpact: textOf(w.fields.takvim_etkisi),
      from: w.fromCompanyId ? code(w.fromCompanyId) : null,
      to: w.toCompanyIds.map(code),
      createdAt: w.createdAt.toISOString(),
      submittedAt: submittedAt?.toISOString() ?? null,
      answeredAt: answeredAt?.toISOString() ?? null,
      dueDate: w.dueDate,
      overdue: !closed && !response && !!w.dueDate && w.dueDate < today,
      daysOpen,
      ballInCourt: (ball.get(w.id) ?? []).map(code),
      response,
    };
  });
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function registerRfiLogRoutes(r: WorksRouteContext) {
  const { api, db } = r;

  api.get<{ Params: { pid: string }; Querystring: { format?: string } }>("/projects/:pid/rfis/log", async (req, reply) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    const rows = await rfiLogRows(r, a);
    if (!req.query.format) return rows;
    const t = tFor(requestLanguage(req));
    const columns = [
      t("works:columns.number"),
      t("works:columns.subject"),
      t("works:columns.status"),
      t("works:columns.category"),
      t("works:columns.discipline"),
      t("works:columns.priority"),
      t("works:columns.costImpact"),
      t("works:columns.scheduleImpact"),
      t("works:columns.from"),
      t("works:columns.to"),
      t("works:columns.ballInCourt"),
      t("works:columns.due"),
      t("works:columns.submitted"),
      t("works:columns.answered"),
      t("works:columns.daysOpen"),
      t("works:columns.officialResponse"),
    ];
    const table = rows.map((x) => [
      x.number,
      x.title,
      x.statusLabel,
      x.category ?? "",
      x.discipline ?? "",
      x.priority ?? "",
      x.costImpact ?? "",
      x.scheduleImpact ?? "",
      x.from ?? "",
      x.to.join(", "),
      x.ballInCourt.join(", "),
      x.dueDate ?? "",
      x.submittedAt?.slice(0, 10) ?? "",
      x.answeredAt?.slice(0, 10) ?? "",
      x.daysOpen ?? "",
      x.response ?? "",
    ]);
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "works.exported",
      targetType: "project",
      targetId: a.project.id,
      details: { count: table.length, register: "rfi" },
    });
    return sendSheetList(
      reply,
      req.query.format === "csv" ? "csv" : "xlsx",
      `${a.project.code ?? "works"}-${t("works:registers.rfis")}`,
      t("works:registers.rfis"),
      columns,
      table,
    );
  });
}
