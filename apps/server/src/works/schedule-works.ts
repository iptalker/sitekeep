/**
 * Works Schedule (docs/features/WORKS_SCHEDULE.md): a small editable Gantt of works that sits
 * beside Delivery Plan. Only works live here; delivery-plan rows are read-only and fetched by the
 * web page separately.
 *
 *   GET    /projects/:pid/schedule-works
 *   POST   /projects/:pid/schedule-works
 *   PATCH  /projects/:pid/schedule-works/:wid
 *   DELETE /projects/:pid/schedule-works/:wid
 *   GET    /projects/:pid/schedule-works/export?format=csv
 *   POST   /projects/:pid/schedule-works/import   { fileName, content (base64), dryRun? }
 */
import { and, asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ScheduleWorkDto, ScheduleWorkImportReport } from "@sitekeep/shared";
import { parseCsvTable } from "@sitekeep/shared";
import type { AppDeps } from "../app/deps.js";
import { isUuid, projectAccess, requireProjectAdmin } from "../core/security/access.js";
import { audit } from "../core/platform/audit.js";
import { badRequest, notFound } from "../core/platform/http.js";
import { decodeText } from "../core/formats/text.js";
import { toCsv } from "../docintel/export.js";
import { scheduleWorks } from "../db/schema.js";
import type { Db } from "../db/index.js";
import { msg, requestLanguage, tFor } from "../i18n/index.js";

const isoDay = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), "YYYY-MM-DD");
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((s) => (s === undefined ? undefined : s || null));
const workBody = z
  .object({
    name: z.string().trim().min(1).max(300),
    startDate: isoDay,
    endDate: isoDay,
    progress: z.number().int().min(0).max(100).optional(),
    assignee: optText(200),
    status: optText(60),
    notes: optText(4000),
    parentId: z.string().uuid().nullable().optional(),
    dependsOn: z.array(z.string().uuid()).max(100).optional(),
    position: z.number().int().min(0).max(100_000).optional(),
  })
  .strict();

type Row = typeof scheduleWorks.$inferSelect;
const toDto = (r: Row): ScheduleWorkDto => ({
  id: r.id,
  projectId: r.projectId,
  name: r.name,
  startDate: r.startDate,
  endDate: r.endDate,
  progress: r.progress,
  assignee: r.assignee,
  status: r.status,
  notes: r.notes,
  parentId: r.parentId,
  dependsOn: r.dependsOn ?? [],
  position: r.position,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});
const changed = (before: Row, patch: Partial<Row>): string[] =>
  (["name", "startDate", "endDate", "progress", "assignee", "status", "notes", "position", "parentId", "dependsOn"] as const).filter(
    (k) => patch[k] !== undefined && JSON.stringify(patch[k]) !== JSON.stringify(before[k]),
  );

function checkDates(start: string, end: string): boolean {
  return end >= start;
}

async function requireWork(db: Db, projectId: string, id: string): Promise<Row> {
  if (!isUuid(id)) throw notFound(msg("works:scheduleWorks.errors.workNotFound"));
  const [row] = await db
    .select()
    .from(scheduleWorks)
    .where(and(eq(scheduleWorks.id, id), eq(scheduleWorks.projectId, projectId)));
  if (!row) throw notFound(msg("works:scheduleWorks.errors.workNotFound"));
  return row;
}

async function nextPosition(db: Db, projectId: string): Promise<number> {
  const rows = await db.select({ position: scheduleWorks.position }).from(scheduleWorks).where(eq(scheduleWorks.projectId, projectId));
  return Math.max(-1, ...rows.map((r) => r.position)) + 1;
}

type TreeRow = Pick<Row, "id" | "parentId" | "dependsOn">;

async function treeRows(db: Db, projectId: string): Promise<TreeRow[]> {
  return db
    .select({ id: scheduleWorks.id, parentId: scheduleWorks.parentId, dependsOn: scheduleWorks.dependsOn })
    .from(scheduleWorks)
    .where(eq(scheduleWorks.projectId, projectId));
}

function depthOf(id: string, parents: Map<string, string | null>): number {
  let depth = 1;
  let current = parents.get(id) ?? null;
  const seen = new Set<string>([id]);
  while (current) {
    if (seen.has(current)) return Number.POSITIVE_INFINITY;
    seen.add(current);
    depth++;
    current = parents.get(current) ?? null;
  }
  return depth;
}

async function checkWorkGraph(
  db: Db,
  projectId: string,
  id: string,
  parentId: string | null,
  dependsOn: string[],
): Promise<void> {
  const rows = await treeRows(db, projectId);
  const ids = new Set(rows.map((r) => r.id));
  if (parentId) {
    if (!ids.has(parentId) || parentId === id) throw badRequest(msg("works:scheduleWorks.errors.badParent"));
    const parents = new Map(rows.map((r) => [r.id, r.id === id ? parentId : r.parentId]));
    const cycle = [...parents.keys()].some((k) => !Number.isFinite(depthOf(k, parents)));
    if (cycle) throw badRequest(msg("works:scheduleWorks.errors.parentCycle"));
    if ([...parents.keys()].some((k) => depthOf(k, parents) > 5)) throw badRequest(msg("works:scheduleWorks.errors.parentDepth"));
    if (!ids.has(id) && depthOf(parentId, parents) + 1 > 5) throw badRequest(msg("works:scheduleWorks.errors.parentDepth"));
  } else if (rows.some((r) => r.id === id)) {
    const parents = new Map(rows.map((r) => [r.id, r.id === id ? null : r.parentId]));
    if ([...parents.keys()].some((k) => depthOf(k, parents) > 5)) throw badRequest(msg("works:scheduleWorks.errors.parentDepth"));
  }
  const deps = dependsOn.map((x) => String(x).trim());
  if (new Set(deps).size !== deps.length) throw badRequest(msg("works:scheduleWorks.errors.badDependency"));
  for (const d of deps) {
    if (d === id) throw badRequest(msg("works:scheduleWorks.errors.dependencySelf"));
    if (!ids.has(d)) throw badRequest(msg("works:scheduleWorks.errors.badDependency"));
  }
  const graph = new Map(rows.map((r) => [r.id, r.id === id ? deps : (r.dependsOn ?? [])]));
  const visiting = new Set<string>();
  const done = new Set<string>();
  const hasCycle = (at: string): boolean => {
    if (visiting.has(at)) return true;
    if (done.has(at)) return false;
    visiting.add(at);
    for (const next of graph.get(at) ?? []) if (hasCycle(next)) return true;
    visiting.delete(at);
    done.add(at);
    return false;
  };
  if ([...graph.keys()].some((k) => hasCycle(k))) throw badRequest(msg("works:scheduleWorks.errors.dependencyCycle"));
}

function parseImportDate(s: string): string | null {
  const v = s.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) {
    const out = `${m[1]}-${m[2]}-${m[3]}`;
    return !Number.isNaN(Date.parse(`${out}T00:00:00Z`)) ? out : null;
  }
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(v);
  if (!m) return null;
  const out = `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return !Number.isNaN(Date.parse(`${out}T00:00:00Z`)) ? out : null;
}

const COLUMNS = ["id", "name", "startDate", "endDate", "progress", "assignee", "status", "notes"] as const;
type Column = (typeof COLUMNS)[number];
const ALIASES: Record<Column, string[]> = {
  id: ["id", "uuid"],
  name: ["name", "work", "название", "наименование", "работа"],
  startDate: ["startdate", "start", "начало", "датаначала"],
  endDate: ["enddate", "end", "окончание", "датаокончания"],
  progress: ["progress", "прогресс"],
  assignee: ["assignee", "ответственный", "исполнитель"],
  status: ["status", "статус"],
  notes: ["notes", "note", "примечание", "примечания"],
};
const headerKey = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zа-я0-9]+/g, "");
const headerLookup = new Map<string, Column>();
for (const col of COLUMNS) for (const a of ALIASES[col]) headerLookup.set(headerKey(a), col);

export async function scheduleWorksRoutes(api: FastifyInstance, deps: AppDeps): Promise<void> {
  const { db } = deps;

  api.get<{ Params: { pid: string } }>("/projects/:pid/schedule-works", async (req): Promise<ScheduleWorkDto[]> => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    const rows = await db
      .select()
      .from(scheduleWorks)
      .where(eq(scheduleWorks.projectId, a.project.id))
      .orderBy(asc(scheduleWorks.position), asc(scheduleWorks.startDate), asc(scheduleWorks.name), asc(scheduleWorks.id));
    return rows.map(toDto);
  });

  api.post<{ Params: { pid: string } }>("/projects/:pid/schedule-works", async (req): Promise<ScheduleWorkDto> => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    requireProjectAdmin(a);
    const body = workBody.parse(req.body);
    if (!checkDates(body.startDate, body.endDate)) throw badRequest(msg("works:scheduleWorks.errors.dateOrder"));
    const position = body.position ?? (await nextPosition(db, a.project.id));
    const id = randomUUID();
    await checkWorkGraph(db, a.project.id, id, body.parentId ?? null, body.dependsOn ?? []);
    const [row] = await db
      .insert(scheduleWorks)
      .values({
        id,
        projectId: a.project.id,
        name: body.name,
        startDate: body.startDate,
        endDate: body.endDate,
        progress: body.progress ?? 0,
        assignee: body.assignee ?? null,
        status: body.status ?? null,
        notes: body.notes ?? null,
        parentId: body.parentId ?? null,
        dependsOn: body.dependsOn ?? [],
        position,
      })
      .returning();
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "schedule_work.created",
      targetType: "schedule_work",
      targetId: row!.id,
      details: { name: row!.name, startDate: row!.startDate, endDate: row!.endDate },
    });
    return toDto(row!);
  });

  api.patch<{ Params: { pid: string; wid: string } }>("/projects/:pid/schedule-works/:wid", async (req): Promise<ScheduleWorkDto> => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    requireProjectAdmin(a);
    const body = workBody.partial().strict().parse(req.body);
    const before = await requireWork(db, a.project.id, req.params.wid);
    const start = body.startDate ?? before.startDate;
    const end = body.endDate ?? before.endDate;
    if (!checkDates(start, end)) throw badRequest(msg("works:scheduleWorks.errors.dateOrder"));
    if (!changed(before, body).length) return toDto(before);
    await checkWorkGraph(
      db,
      a.project.id,
      before.id,
      body.parentId !== undefined ? body.parentId : before.parentId,
      body.dependsOn ?? before.dependsOn ?? [],
    );
    const [row] = await db
      .update(scheduleWorks)
      .set({ ...body, updatedAt: new Date() })
      .where(and(eq(scheduleWorks.id, before.id), eq(scheduleWorks.projectId, a.project.id)))
      .returning();
    const d = changed(before, row!);
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "schedule_work.updated",
      targetType: "schedule_work",
      targetId: before.id,
      details: {
        name: row!.name,
        changed: d,
        before: Object.fromEntries(d.map((k) => [k, before[k as keyof Row]])),
        after: Object.fromEntries(d.map((k) => [k, row![k as keyof Row]])),
      },
    });
    return toDto(row!);
  });

  api.delete<{ Params: { pid: string; wid: string } }>("/projects/:pid/schedule-works/:wid", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    requireProjectAdmin(a);
    const before = await requireWork(db, a.project.id, req.params.wid);
    await db.transaction(async (tx) => {
      const rows = await tx.select().from(scheduleWorks).where(eq(scheduleWorks.projectId, a.project.id));
      for (const row of rows) {
        if (row.parentId === before.id) {
          await tx.update(scheduleWorks).set({ parentId: null }).where(eq(scheduleWorks.id, row.id));
        }
        if ((row.dependsOn ?? []).includes(before.id)) {
          await tx
            .update(scheduleWorks)
            .set({ dependsOn: (row.dependsOn ?? []).filter((id) => id !== before.id) })
            .where(eq(scheduleWorks.id, row.id));
        }
      }
      await tx.delete(scheduleWorks).where(and(eq(scheduleWorks.id, before.id), eq(scheduleWorks.projectId, a.project.id)));
    });
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "schedule_work.deleted",
      targetType: "schedule_work",
      targetId: before.id,
      details: { name: before.name },
    });
    return { ok: true };
  });

  api.get<{ Params: { pid: string }; Querystring: { format?: string } }>("/projects/:pid/schedule-works/export", async (req, reply) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    if ((req.query.format ?? "csv") !== "csv") throw badRequest(msg("works:scheduleWorks.errors.fileType"));
    const lang = requestLanguage(req);
    const t = tFor(lang);
    const rows = await db
      .select()
      .from(scheduleWorks)
      .where(eq(scheduleWorks.projectId, a.project.id))
      .orderBy(asc(scheduleWorks.position), asc(scheduleWorks.startDate), asc(scheduleWorks.name), asc(scheduleWorks.id));
    const header = COLUMNS.map((k) => t(`works:scheduleWorks.columns.${k}`));
    const out = rows.map((r) => [r.id, r.name, r.startDate, r.endDate, String(r.progress), r.assignee ?? "", r.status ?? "", r.notes ?? ""]);
    const base = [a.project.code, t("works:scheduleWorks.fileName")].filter(Boolean).join("-").replace(/[\\/:*?"<>|\s]+/g, "_");
    const encoded = base.replace(/[^\x20-\x7e]/g, "_");
    reply.header("Content-Type", "text/csv; charset=utf-8");
    reply.header("Content-Disposition", `attachment; filename="${encoded}.csv"; filename*=UTF-8''${encodeURIComponent(base)}.csv`);
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "schedule_work.exported",
      targetType: "project",
      targetId: a.project.id,
      details: { count: out.length },
    });
    return reply.send(toCsv(header, out));
  });

  api.post<{ Params: { pid: string } }>("/projects/:pid/schedule-works/import", async (req): Promise<ScheduleWorkImportReport> => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    requireProjectAdmin(a);
    const body = z
      .object({
        fileName: z.string().trim().min(1).max(255),
        content: z.string().min(1).max(8_000_000),
        dryRun: z.boolean().optional(),
      })
      .parse(req.body);
    const t = tFor(requestLanguage(req));
    if (!/\.(csv|txt|tsv)$/i.test(body.fileName)) throw badRequest(msg("works:scheduleWorks.errors.fileType"));
    let table: string[][];
    try {
      table = parseCsvTable(decodeText(Buffer.from(body.content, "base64")));
    } catch {
      throw badRequest(msg("works:scheduleWorks.errors.fileUnreadable"));
    }
    table = table.filter((r) => r.some((c) => String(c ?? "").trim()));
    if (table.length < 2) throw badRequest(msg("works:scheduleWorks.errors.empty"));
    if (table.length - 1 > 5000) throw badRequest(msg("works:scheduleWorks.errors.tooManyRows", { max: 5000 }));

    const colAt = new Map<Column, number>();
    table[0]!.forEach((h, i) => {
      const c = headerLookup.get(headerKey(String(h ?? "")));
      if (c && !colAt.has(c)) colAt.set(c, i);
    });
    if (!colAt.has("name") || !colAt.has("startDate") || !colAt.has("endDate")) {
      throw badRequest(msg("works:scheduleWorks.errors.badHeader"));
    }
    const existingRows = await db.select().from(scheduleWorks).where(eq(scheduleWorks.projectId, a.project.id));
    const byId = new Map(existingRows.map((r) => [r.id, r]));
    const seenIds = new Set<string>();
    const errors: ScheduleWorkImportReport["errors"] = [];
    const creates: Partial<Row>[] = [];
    const updates: { id: string; patch: Partial<Row> }[] = [];
    let unchanged = 0;
    for (let ri = 1; ri < table.length; ri++) {
      const r = table[ri]!;
      const rowNo = ri + 1;
      const get = (c: Column) => (colAt.has(c) ? String(r[colAt.get(c)!] ?? "").trim() : undefined);
      const idText = get("id") ?? "";
      const before = idText ? byId.get(idText) : undefined;
      if (idText && !isUuid(idText)) {
        errors.push({ row: rowNo, message: t("works:scheduleWorks.errors.idNotFound", { row: rowNo }) });
        continue;
      }
      if (idText && !before) {
        errors.push({ row: rowNo, message: t("works:scheduleWorks.errors.idNotFound", { row: rowNo }) });
        continue;
      }
      if (idText && seenIds.has(idText)) {
        errors.push({ row: rowNo, message: t("works:scheduleWorks.errors.duplicateId", { row: rowNo }) });
        continue;
      }
      if (idText) seenIds.add(idText);

      const nameVal = get("name");
      const name = nameVal === undefined ? before?.name : nameVal;
      if (!name) {
        errors.push({ row: rowNo, message: t("works:scheduleWorks.errors.nameRequired", { row: rowNo }) });
        continue;
      }
      const startRaw = get("startDate");
      const endRaw = get("endDate");
      const start = startRaw === undefined ? before?.startDate : startRaw ? parseImportDate(startRaw) : null;
      const end = endRaw === undefined ? before?.endDate : endRaw ? parseImportDate(endRaw) : null;
      if (!start || !end) {
        if ((startRaw === undefined && !before) || (endRaw === undefined && !before) || (startRaw && !start) || (endRaw && !end)) {
          if ((startRaw || endRaw || !before) && !start && startRaw !== undefined && startRaw !== "") {
            errors.push({ row: rowNo, message: t("works:scheduleWorks.errors.badDate", { row: rowNo }) });
          } else if ((endRaw || !before) && !end && endRaw !== undefined && endRaw !== "") {
            errors.push({ row: rowNo, message: t("works:scheduleWorks.errors.badDate", { row: rowNo }) });
          } else {
            errors.push({ row: rowNo, message: t("works:scheduleWorks.errors.datesRequired", { row: rowNo }) });
          }
          continue;
        }
      }
      if (!start || !end) {
        errors.push({ row: rowNo, message: t("works:scheduleWorks.errors.badDate", { row: rowNo }) });
        continue;
      }
      if (!checkDates(start, end)) {
        errors.push({ row: rowNo, message: t("works:scheduleWorks.errors.dateOrder") });
        continue;
      }
      const progressText = get("progress");
      const progress = progressText === undefined || progressText === "" ? before?.progress ?? 0 : Number(progressText);
      if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
        errors.push({ row: rowNo, message: t("works:scheduleWorks.errors.badProgress", { row: rowNo }) });
        continue;
      }
      const patch: Partial<Row> = {
        name,
        startDate: start,
        endDate: end,
        progress,
        assignee: get("assignee") === undefined ? before?.assignee ?? null : get("assignee") || null,
        status: get("status") === undefined ? before?.status ?? null : get("status") || null,
        notes: get("notes") === undefined ? before?.notes ?? null : get("notes") || null,
      };
      if (before) {
        if (changed(before, patch).length) updates.push({ id: before.id, patch });
        else unchanged++;
      } else {
        creates.push(patch);
      }
    }
    if (errors.length) return { applied: false, created: creates.length, updated: updates.length, unchanged, errors };
    if (body.dryRun) return { applied: false, created: creates.length, updated: updates.length, unchanged, errors: [] };
    await db.transaction(async (tx) => {
      let pos = await nextPosition(tx as unknown as Db, a.project.id);
      for (const patch of creates) {
        await tx.insert(scheduleWorks).values({
          projectId: a.project.id,
          name: patch.name!,
          startDate: patch.startDate!,
          endDate: patch.endDate!,
          progress: patch.progress ?? 0,
          assignee: patch.assignee ?? null,
          status: patch.status ?? null,
          notes: patch.notes ?? null,
          position: pos++,
        });
      }
      for (const u of updates) {
        await tx
          .update(scheduleWorks)
          .set({ ...u.patch, updatedAt: new Date() })
          .where(and(eq(scheduleWorks.id, u.id), eq(scheduleWorks.projectId, a.project.id)));
      }
    });
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "schedule_work.imported",
      targetType: "project",
      targetId: a.project.id,
      details: { created: creates.length, updated: updates.length, unchanged },
    });
    return { applied: true, created: creates.length, updated: updates.length, unchanged, errors: [] };
  });
}
