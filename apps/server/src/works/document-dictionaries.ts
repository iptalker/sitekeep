/**
 * Project-scoped dictionaries for the Russian document classification
 * (шифры, дисциплины, типы, стадии). Base values are seeded once per project; the project
 * administrator can add/remove values. The same dictionaries feed upload validation and plan.
 */
import { and, asc, eq, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  DEFAULT_DOCUMENT_DISCIPLINES,
  DEFAULT_DOCUMENT_STAGES,
  DEFAULT_DOCUMENT_TYPES,
  DOCUMENT_CATEGORIES,
  DOCUMENT_DICTIONARY_KINDS,
  type DocumentDictionariesDto,
  type DocumentDictionaryInput,
  type DocumentDictionaryItemDto,
} from "@sitekeep/shared";
import type { AppDeps } from "../app/deps.js";
import { projectAccess, requireProjectAdmin } from "../core/security/access.js";
import { audit } from "../core/platform/audit.js";
import { badRequest, conflict, notFound } from "../core/platform/http.js";
import { documentDictionaries, workflowTemplates } from "../db/schema.js";
import type { Db } from "../db/index.js";
import { msg } from "../i18n/index.js";

type Row = typeof documentDictionaries.$inferSelect;
const toDto = (r: Row): DocumentDictionaryItemDto => ({
  id: r.id,
  projectId: r.projectId,
  kind: r.kind,
  category: r.category || null,
  code: r.code,
  name: r.name,
  position: r.position,
  defaultWorkflowTemplateId: r.defaultWorkflowTemplateId ?? null,
});

/**
 * Seeds the standard Russian base values when a project still has no dictionaries at all.
 * Shifr (object codes) has no universal default: the project administrator adds them.
 */
export async function ensureDocumentDictionaries(db: Db, projectId: string): Promise<void> {
  const [any] = await db.select({ id: documentDictionaries.id }).from(documentDictionaries).where(eq(documentDictionaries.projectId, projectId)).limit(1);
  if (any) return;
  const rows: (typeof documentDictionaries.$inferInsert)[] = [];
  let pos = 0;
  for (const s of DEFAULT_DOCUMENT_STAGES) rows.push({ projectId, kind: "stage", category: "", code: s.code, name: s.name, position: pos++ });
  pos = 0;
  for (const d of DEFAULT_DOCUMENT_DISCIPLINES) rows.push({ projectId, kind: "discipline", category: "", code: d, name: d, position: pos++ });
  pos = 0;
  for (const [category, name] of DEFAULT_DOCUMENT_TYPES) rows.push({ projectId, kind: "type", category, code: name, name, position: pos++ });
  await db.insert(documentDictionaries).values(rows).onConflictDoNothing();
}

export async function listDocumentDictionaries(db: Db, projectId: string): Promise<DocumentDictionariesDto> {
  await ensureDocumentDictionaries(db, projectId);
  const rows = await db
    .select()
    .from(documentDictionaries)
    .where(eq(documentDictionaries.projectId, projectId))
    .orderBy(asc(documentDictionaries.kind), asc(documentDictionaries.category), asc(documentDictionaries.position), asc(documentDictionaries.name));
  const all = rows.map(toDto);
  return {
    shifrs: all.filter((x) => x.kind === "shifr"),
    disciplines: all.filter((x) => x.kind === "discipline"),
    types: all.filter((x) => x.kind === "type"),
    stages: all.filter((x) => x.kind === "stage"),
  };
}

const dictionaryBody = z.object({
  kind: z.enum(DOCUMENT_DICTIONARY_KINDS),
  category: z.enum(DOCUMENT_CATEGORIES).nullable().optional(),
  code: z.string().trim().max(80).optional(),
  name: z.string().trim().min(1).max(200),
  position: z.number().int().min(0).max(100_000).optional(),
});

const dictionaryPatch = z.object({ defaultWorkflowTemplateId: z.string().uuid().nullable() }).strict();

export async function documentDictionariesRoutes(api: FastifyInstance, deps: AppDeps): Promise<void> {
  const { db } = deps;

  api.get<{ Params: { pid: string } }>("/projects/:pid/document-dictionaries", async (req): Promise<DocumentDictionariesDto> => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    return listDocumentDictionaries(db, a.project.id);
  });

  api.post<{ Params: { pid: string } }>("/projects/:pid/document-dictionaries", async (req): Promise<DocumentDictionaryItemDto> => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    requireProjectAdmin(a);
    const body = dictionaryBody.parse(req.body) as DocumentDictionaryInput;
    if (body.kind === "type" && !body.category) throw badRequest(msg("works:documentDictionaries.errors.typeCategoryRequired"));
    await ensureDocumentDictionaries(db, a.project.id);
    const category = body.kind === "type" ? (body.category ?? "") : "";
    const code = (body.code?.trim() || body.name.trim()).slice(0, 80);
    const [dup] = await db
      .select({ id: documentDictionaries.id })
      .from(documentDictionaries)
      .where(
        and(
          eq(documentDictionaries.projectId, a.project.id),
          eq(documentDictionaries.kind, body.kind),
          eq(documentDictionaries.category, category),
          eq(documentDictionaries.code, code),
        ),
      );
    if (dup) throw conflict(msg("works:documentDictionaries.errors.duplicate"));
    const existing = await db.select({ position: documentDictionaries.position }).from(documentDictionaries).where(and(eq(documentDictionaries.projectId, a.project.id), eq(documentDictionaries.kind, body.kind)));
    const position = body.position ?? Math.max(-1, ...existing.map((x) => x.position)) + 1;
    const [row] = await db
      .insert(documentDictionaries)
      .values({ projectId: a.project.id, kind: body.kind, category, code, name: body.name.trim(), position })
      .returning();
    await audit(db, { projectId: a.project.id, userId: a.user.id, action: "document_dictionary.created", targetType: "document_dictionary", targetId: row!.id, details: { kind: row!.kind, code: row!.code } });
    return toDto(row!);
  });

  api.patch<{ Params: { pid: string; did: string } }>(
    "/projects/:pid/document-dictionaries/:did",
    async (req): Promise<DocumentDictionaryItemDto> => {
      const a = await projectAccess(db, req.params.pid, req.user!);
      requireProjectAdmin(a);
      const body = dictionaryPatch.parse(req.body);
      const [row] = await db
        .select()
        .from(documentDictionaries)
        .where(and(eq(documentDictionaries.id, req.params.did), eq(documentDictionaries.projectId, a.project.id)));
      if (!row) throw notFound(msg("works:documentDictionaries.errors.notFound"));
      if (body.defaultWorkflowTemplateId) {
        if (row.kind !== "type") throw badRequest(msg("works:documentDictionaries.errors.defaultRouteOnlyForType"));
        const [template] = await db
          .select({ id: workflowTemplates.id })
          .from(workflowTemplates)
          .where(
            and(
              eq(workflowTemplates.id, body.defaultWorkflowTemplateId),
              eq(workflowTemplates.projectId, a.project.id),
              eq(workflowTemplates.kind, "review"),
              isNull(workflowTemplates.archivedAt),
            ),
          );
        if (!template) throw badRequest(msg("works:documentDictionaries.errors.workflowTemplateNotFound"));
      }
      const [updated] = await db
        .update(documentDictionaries)
        .set({ defaultWorkflowTemplateId: body.defaultWorkflowTemplateId })
        .where(eq(documentDictionaries.id, row.id))
        .returning();
      await audit(db, {
        projectId: a.project.id,
        userId: a.user.id,
        action: "document_dictionary.updated",
        targetType: "document_dictionary",
        targetId: row.id,
        details: { kind: row.kind, code: row.code, defaultWorkflowTemplateId: body.defaultWorkflowTemplateId },
      });
      return toDto(updated!);
    },
  );

  api.delete<{ Params: { pid: string; did: string } }>("/projects/:pid/document-dictionaries/:did", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    requireProjectAdmin(a);
    const [row] = await db
      .select()
      .from(documentDictionaries)
      .where(and(eq(documentDictionaries.id, req.params.did), eq(documentDictionaries.projectId, a.project.id)));
    if (!row) throw notFound(msg("works:documentDictionaries.errors.notFound"));
    await db.delete(documentDictionaries).where(eq(documentDictionaries.id, row.id));
    await audit(db, { projectId: a.project.id, userId: a.user.id, action: "document_dictionary.deleted", targetType: "document_dictionary", targetId: row.id, details: { kind: row.kind, code: row.code } });
    return { ok: true };
  });
}
