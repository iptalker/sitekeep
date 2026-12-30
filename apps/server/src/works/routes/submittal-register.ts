/**
 * Submittal register and submittal import in the Community core (phase 2). Manage's routes used
 * to provide these; they are registered when the private package is absent.
 */
import { asc, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  SUBMITTAL_DISCIPLINES,
  SUBMITTAL_TYPES,
  foldTr,
  submittalKindOf,
  shownOutcomeLabel,
  type RegisterImportResultDto,
  type RegisterImportRowDto,
  type SubmittalRegisterItem,
  type SubmittalRegisterRowDto,
  type WorkFieldValues,
} from "@sitekeep/shared";
import { projectAccess } from "../../core/security/access.js";
import { audit } from "../../core/platform/audit.js";
import { badRequest } from "../../core/platform/http.js";
import { decodeText } from "../../core/formats/text.js";
import { readXlsx } from "../../core/formats/xlsx.js";
import { parseCsvTable } from "@sitekeep/shared";
import { requestLanguage, tFor } from "../../i18n/index.js";
import { sendSheetList } from "../../sheets/export.js";
import { workRevisions, works } from "../../db/schema.js";
import { visibleWorks } from "../detail.js";
import { ballCompaniesOf, rollupParent } from "../workflow.js";
import {
  createWork,
  companyNames,
  isClosed,
  projectTypes,
  statusDef,
  todayIso,
  viewerOf,
} from "../service.js";
import type { WorksRouteContext } from "./route-helpers.js";

const textOf = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The register rows of the submittal items the caller may see. */
export async function submittalRegisterRows(
  r: WorksRouteContext,
  a: Awaited<ReturnType<typeof projectAccess>>,
  lang: string,
): Promise<SubmittalRegisterRowDto[]> {
  const { list } = await visibleWorks(r.db, a, (t) => t.category === "submittal");
  if (!list.length) return [];
  const ids = list.map(({ w }) => w.id);
  const revisions = await r.db
    .select()
    .from(workRevisions)
    .where(inArray(workRevisions.workId, ids))
    .orderBy(asc(workRevisions.rev));
  const revsOf = new Map<string, typeof revisions>();
  for (const rev of revisions) revsOf.set(rev.workId, [...(revsOf.get(rev.workId) ?? []), rev]);
  const parentIds = [...new Set(list.map(({ w }) => w.parentWorkId).filter((x): x is string => !!x))];
  const parents = parentIds.length ? await r.db.select().from(works).where(inArray(works.id, parentIds)) : [];
  const parentNumber = new Map(parents.map((p) => [p.id, p.number]));
  const ball = await ballCompaniesOf(r.db, a.project.id, list);
  const companyIds = [
    ...new Set(list.flatMap(({ w }) => [w.fromCompanyId, ...(ball.get(w.id) ?? [])])),
  ];
  const names = await companyNames(r.db, companyIds);
  const nameOf = (id: string | null | undefined) => (id ? names.get(id) ?? id : null);
  const today = todayIso();
  const out = list.map(({ w, t }): SubmittalRegisterRowDto => {
    const revs = revsOf.get(w.id) ?? [];
    const last = revs.at(-1);
    const closed = isClosed(t, w.status);
    const kind = submittalKindOf(w.fields);
    const typeOption = textOf(w.fields.tur);
    const kindLabel = typeOption?.includes(" - ") ? typeOption.split(" - ").slice(1).join(" - ") : kind ? (SUBMITTAL_TYPES.find((x) => x.code === kind)?.label ?? kind) : null;
    return {
      id: w.id,
      number: w.number,
      title: w.title,
      status: w.status,
      statusLabel: statusDef(t, w.status).label,
      statusTone: statusDef(t, w.status).tone,
      closed,
      overdue: !closed && !!w.dueDate && w.dueDate < today,
      sectionCode: textOf(w.fields.bolum_kodu),
      sectionTitle: textOf(w.fields.bolum_adi),
      kind,
      kindLabel,
      discipline: textOf(w.fields.disiplin),
      packageId: w.parentWorkId ?? null,
      packageNumber: w.parentWorkId ? parentNumber.get(w.parentWorkId) ?? null : null,
      rev: last?.rev ?? 0,
      dueDate: w.dueDate,
      submittedAt: last?.submittedAt?.toISOString() ?? null,
      decidedAt: last?.decidedAt?.toISOString() ?? null,
      outcomeLabel: last ? shownOutcomeLabel(last.outcomeLabel, last.outcome, lang) : null,
      ballInCourt: (ball.get(w.id) ?? []).map((c) => nameOf(c)).filter((x): x is string => !!x),
      from: nameOf(w.fromCompanyId),
    };
  });
  return out.sort((a, b) => b.number.localeCompare(a.number, undefined, { numeric: true }));
}

/** Match a type code/label, a Turkish source label or a work-type option to the option string. */
function matchType(raw: string | null | undefined, options: readonly string[]): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  const folded = foldTr(value);
  const direct = options.find((o) => {
    const [code, ...rest] = o.split(" - ");
    const label = rest.join(" - ");
    return foldTr(code ?? "") === folded || foldTr(label) === folded;
  });
  if (direct) return direct;
  const source = SUBMITTAL_TYPES.find((x) => foldTr(x.code) === folded || foldTr(x.label) === folded);
  if (source) return options.find((o) => o.split(" - ")[0] === source.code) ?? null;
  return null;
}

const DISCIPLINE_CODE_MAP: Record<string, string> = {
  MIM: "A",
  INS: "S",
  GEO: "Z",
  MEK: "M",
  ELK: "E",
  ALT: "I",
  PEY: "P",
  GNL: "G",
};

function matchDiscipline(raw: string | null | undefined, options: readonly string[]): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  const folded = foldTr(value);
  const direct = options.find((o) => {
    const [code, ...rest] = o.split(" - ");
    return foldTr(code ?? "") === folded || foldTr(rest.join(" - ")) === folded;
  });
  if (direct) return direct;
  const source = SUBMITTAL_DISCIPLINES.find((x) => foldTr(x.code) === folded || foldTr(x.label) === folded);
  const mapped = source ? DISCIPLINE_CODE_MAP[source.code] : undefined;
  return mapped ? options.find((o) => o.split(" - ")[0] === mapped) ?? null : null;
}

const importItem = z
  .object({
    id: z.string().max(80).optional(),
    sectionCode: z.string().max(120).nullish(),
    sectionTitle: z.string().max(300).nullish(),
    page: z.union([z.number().int(), z.string()]).nullish(),
    description: z.string().max(2000).optional().default(""),
    excerpt: z.string().max(5000).optional().default(""),
    type: z.string().max(100).nullish(),
    typeConfidence: z.number().optional().default(0),
    discipline: z.string().max(100).nullish(),
    keywords: z.array(z.string()).optional().default([]),
    excluded: z.boolean().optional(),
    aiAssisted: z.boolean().optional(),
    title: z.string().max(300).nullish(),
    sourceFileVersionId: z.string().uuid().nullish(),
  })
  .passthrough();

const importBody = z.object({
  format: z.enum(["json", "csv", "xlsx"]).optional(),
  content: z.string().max(20_000_000).optional(),
  items: z.array(importItem).max(5000).optional(),
  dryRun: z.boolean().optional(),
  packages: z.enum(["none", "section", "kind"]).optional(),
  toCompanyIds: z.array(z.string().uuid()).max(200).optional(),
});

const CSV_HEADERS: Record<string, keyof SubmittalRegisterItem | "page"> = {
  sectioncode: "sectionCode",
  sectiontitle: "sectionTitle",
  type: "type",
  discipline: "discipline",
  description: "description",
  page: "page",
  excerpt: "excerpt",
  title: "title",
  раздел: "sectionCode",
  кодраздела: "sectionCode",
  разделспецификации: "sectionCode",
  названиераздела: "sectionTitle",
  тип: "type",
  дисциплина: "discipline",
  описание: "description",
  страница: "page",
  цитата: "excerpt",
  тема: "title",
  bolumkodu: "sectionCode",
  bolumadi: "sectionTitle",
  tur: "type",
  disiplin: "discipline",
  aciklama: "description",
  sayfa: "page",
  alinti: "excerpt",
  baslik: "title",
};

const normHeader = (s: unknown) =>
  foldTr(String(s ?? "").trim())
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");

function tableToItems(table: unknown[][]): SubmittalRegisterItem[] {
  if (table.length < 2) return [];
  const header = table[0]!.map((h) => {
    const k = normHeader(h);
    return CSV_HEADERS[k] ?? null;
  });
  const out: SubmittalRegisterItem[] = [];
  for (let i = 1; i < table.length; i++) {
    const row = table[i]!;
    if (!row.some((c) => String(c ?? "").trim())) continue;
    const rec = Object.fromEntries(header.map((k, j) => [k || `_${j}`, row[j]])) as Record<string, unknown>;
    const pageRaw = rec.page;
    const page = pageRaw === null || pageRaw === undefined || String(pageRaw).trim() === "" ? null : Number(pageRaw);
    out.push({
      id: `R${String(i).padStart(3, "0")}`,
      sectionCode: textOf(rec.sectionCode),
      sectionTitle: textOf(rec.sectionTitle),
      page: Number.isFinite(page) ? Math.trunc(page!) : null,
      description: String(rec.description ?? "").trim(),
      excerpt: String(rec.excerpt ?? "").trim(),
      type: textOf(rec.type),
      typeConfidence: 0,
      discipline: textOf(rec.discipline),
      keywords: [],
      title: textOf(rec.title),
    });
  }
  return out;
}

export function registerCoreSubmittalRoutes(r: WorksRouteContext) {
  const { api, db } = r;

  api.get<{ Params: { pid: string }; Querystring: { format?: string } }>("/projects/:pid/submittals/register", async (req, reply) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    const lang = requestLanguage(req);
    const rows = await submittalRegisterRows(r, a, lang);
    if (!req.query.format) return rows;
    const t = tFor(lang);
    const columns = [
      t("works:columns.number"),
      t("works:columns.subject"),
      t("works:columns.status"),
      t("works:columns.specSection"),
      t("works:columns.sectionTitle"),
      t("works:columns.kind"),
      t("works:columns.kindLabel"),
      t("works:columns.discipline"),
      t("works:columns.package"),
      t("works:columns.rev"),
      t("works:columns.due"),
      t("works:columns.submitted"),
      t("works:columns.decided"),
      t("works:columns.outcome"),
      t("works:columns.ballInCourt"),
      t("works:columns.from"),
    ];
    const table = rows.map((x) => [
      x.number,
      x.title,
      x.statusLabel,
      x.sectionCode ?? "",
      x.sectionTitle ?? "",
      x.kind ?? "",
      x.kindLabel ?? "",
      x.discipline ?? "",
      x.packageNumber ?? "",
      x.rev,
      x.dueDate ?? "",
      x.submittedAt?.slice(0, 10) ?? "",
      x.decidedAt?.slice(0, 10) ?? "",
      x.outcomeLabel ?? "",
      x.ballInCourt.join(", "),
      x.from ?? "",
    ]);
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "works.exported",
      targetType: "project",
      targetId: a.project.id,
      details: { count: table.length, register: "submittal" },
    });
    return sendSheetList(
      reply,
      req.query.format === "csv" ? "csv" : "xlsx",
      `${a.project.code ?? "works"}-${t("works:registers.submittals")}`,
      t("works:registers.submittals"),
      columns,
      table,
    );
  });

  api.post<{ Params: { pid: string } }>("/projects/:pid/submittals/import", { bodyLimit: 25 * 1024 * 1024 }, async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    const body = importBody.parse(req.body ?? {});
    const lang = requestLanguage(req);
    const dryRun = body.dryRun !== false;
    const packagesMode = body.packages ?? "none";
    const types = await projectTypes(db, a.project.id);
    const itemType = types.find((t) => t.key === "submittal-kalemi" && !t.archivedAt) ?? types.find((t) => t.category === "submittal" && !t.archivedAt);
    if (!itemType) throw badRequest("Submittal item work type is not configured.");
    const packageType = types.find((t) => t.key === "submittal-paketi" && !t.archivedAt) ?? types.find((t) => t.category === "submittal_package" && !t.archivedAt);
    if (packagesMode !== "none" && !packageType) throw badRequest("Submittal package work type is not configured.");
    const typeOptions = (itemType.fields.find((f) => f.key === "tur")?.options ?? []) as string[];
    const disciplineOptions = (itemType.fields.find((f) => f.key === "disiplin")?.options ?? []) as string[];

    let items: SubmittalRegisterItem[] = body.items ? (body.items as unknown as SubmittalRegisterItem[]) : [];
    const format = body.format ?? (body.items ? "json" : "csv");
    if (!body.items) {
      if (!body.content) throw badRequest("No import content.");
      if (format === "xlsx") {
        try {
          items = tableToItems(readXlsx(Buffer.from(body.content, "base64"), lang));
        } catch {
          throw badRequest("The XLSX file could not be read.");
        }
      } else if (format === "csv") {
        items = tableToItems(parseCsvTable(decodeText(Buffer.from(body.content, body.content.trimStart().startsWith("data:") ? "base64" : "utf8"))));
      } else {
        throw badRequest("No import items.");
      }
    }
    const rows: RegisterImportRowDto[] = [];
    const groups = new Map<string, { key: string; bolum: string; discipline: string; rows: RegisterImportRowDto[] }>();
    let valid = 0;
    let invalid = 0;
    const prepared: { row: RegisterImportRowDto; item: SubmittalRegisterItem; packageKey: string | null }[] = [];
    items.forEach((raw, index) => {
      if (raw.excluded) return;
      const item: SubmittalRegisterItem = {
        ...raw,
        id: raw.id || `R${String(index + 1).padStart(3, "0")}`,
        description: raw.description ?? "",
        excerpt: raw.excerpt ?? "",
        page: typeof raw.page === "number" ? raw.page : raw.page ? Number(raw.page) || null : null,
        typeConfidence: raw.typeConfidence ?? 0,
        keywords: raw.keywords ?? [],
      };
      const problems: string[] = [];
      const kind = matchType(item.type, typeOptions);
      if (!kind) problems.push(`Unknown submittal type: ${item.type ?? "—"}`);
      const discipline = matchDiscipline(item.discipline, disciplineOptions);
      if (!discipline) problems.push(`Unknown discipline: ${item.discipline ?? "—"}`);
      const title = (item.title?.trim() || item.description.trim() || item.sectionTitle || item.sectionCode || "Submittal").slice(0, 300);
      if (!title) problems.push("Empty title");
      const kindCode = kind?.split(" - ")[0] ?? null;
      let packageKey: string | null = null;
      let group: { key: string; bolum: string; discipline: string } | null = null;
      if (packagesMode !== "none") {
        const bolum = packagesMode === "section" ? (item.sectionCode ?? kindCode ?? "—") : (kindCode ?? item.sectionCode ?? "—");
        const disciplineLabel = discipline ?? item.discipline ?? "—";
        packageKey = `${bolum}|${disciplineLabel}`;
        group = { key: packageKey, bolum, discipline: disciplineLabel };
      }
      const row: RegisterImportRowDto = {
        row: index + 1,
        item,
        title,
        kind,
        discipline,
        packageKey,
        problems,
      };
      rows.push(row);
      if (problems.length) {
        invalid++;
        return;
      }
      valid++;
      prepared.push({ row, item, packageKey });
      if (group) {
        const existing = groups.get(group.key);
        if (existing) existing.rows.push(row);
        else groups.set(group.key, { ...group, rows: [row] });
      }
    });

    const packageRows = [...groups.values()].map((g) => {
      const section = g.rows[0]?.item;
      return {
        key: g.key,
        bolum: g.bolum,
        discipline: g.discipline,
        count: g.rows.length,
        existingId: null as string | null,
        sectionTitle: section?.sectionTitle ?? null,
      };
    });
    if (packagesMode !== "none") {
      // Reuse an existing package with the same bolum/discipline when present.
      const packageWorks = await db.select().from(works).where(inArray(works.projectId, [a.project.id]));
      const pkgTypeIds = new Set(types.filter((t) => t.category === "submittal_package").map((t) => t.id));
      for (const p of packageRows) {
        const found = packageWorks.find(
          (w) => pkgTypeIds.has(w.typeId) && w.fields.bolum === p.bolum && w.fields.disiplin === p.discipline,
        );
        if (found) p.existingId = found.id;
      }
    }

    const result: RegisterImportResultDto = {
      dryRun,
      rows,
      valid,
      invalid,
      packages: packageRows.map(({ sectionTitle: _sectionTitle, ...p }) => p),
      created: null,
    };
    if (dryRun || !valid) return result;

    const creator = { userId: a.user.id, companyId: viewerOf(a).companyId };
    const toCompanyIds = body.toCompanyIds ?? [];
    const packageIds = new Map<string, string>();
    const createdPackages: string[] = [];
    if (packagesMode !== "none" && packageType) {
      for (const p of packageRows) {
        if (p.existingId) {
          packageIds.set(p.key, p.existingId);
          continue;
        }
        const title = `${p.bolum} — ${p.discipline}`.slice(0, 300);
        const pkg = await createWork(
          db,
          a,
          a.project,
          packageType,
          creator,
          {
            title,
            fields: { bolum: p.bolum, disiplin: p.discipline } satisfies WorkFieldValues,
            toCompanyIds,
            lang,
          },
          null,
        );
        p.existingId = pkg.id;
        packageIds.set(p.key, pkg.id);
        createdPackages.push(pkg.id);
      }
    }
    const createdItems: string[] = [];
    for (const { row, item, packageKey } of prepared) {
      const kindOption = row.kind!;
      const fields: WorkFieldValues = { tur: kindOption, disiplin: row.discipline! };
      if (item.sectionCode) fields.bolum_kodu = item.sectionCode;
      if (item.sectionTitle) fields.bolum_adi = item.sectionTitle;
      if (item.description) fields.aciklama = item.description;
      if (item.page != null) fields.sayfa = String(item.page);
      if (item.excerpt) fields.alinti = item.excerpt;
      const links = item.sourceFileVersionId ? [{ kind: "file_version" as const, targetId: item.sourceFileVersionId, role: "ilgi" as const }] : undefined;
      const created = await createWork(
        db,
        a,
        a.project,
        itemType,
        creator,
        {
          title: row.title,
          fields,
          toCompanyIds,
          parentWorkId: packageKey ? packageIds.get(packageKey) ?? null : null,
          links,
          lang,
        },
        null,
      );
      createdItems.push(created.id);
    }
    for (const parentId of new Set(packageIds.values())) await rollupParent(db, parentId, a.user.id);
    result.created = { items: createdItems, packages: createdPackages };
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "works.imported",
      targetType: "project",
      targetId: a.project.id,
      details: { items: createdItems.length, packages: createdPackages.length },
    });
    return result;
  });
}
