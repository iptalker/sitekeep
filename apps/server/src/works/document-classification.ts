/** Validates the Russian document classification before a new file is stored. */
import { and, eq } from "drizzle-orm";
import {
  DOCUMENT_CATEGORIES,
  SHIFR_REQUIRED_STAGES,
  isShifrText,
  normalizeShifrText,
  shifrLookupKey,
  splitShifrDiscipline,
  type DocumentCategory,
  type DocumentDictionaryItemDto,
  type ResolvedDocumentClassification,
} from "@sitekeep/shared";
import { audit } from "../core/platform/audit.js";
import { deliveryDeliverables, documentDictionaries } from "../db/schema.js";
import type { Db } from "../db/index.js";
import { badRequest } from "../core/platform/http.js";
import { msg, tFor } from "../i18n/index.js";
import { listDocumentDictionaries } from "./document-dictionaries.js";

export type DocumentClassificationValue = ResolvedDocumentClassification;

export async function validateDocumentClassification(
  db: Db,
  projectId: string,
  raw: unknown,
  lang: string,
  actorId?: string | null,
): Promise<{ ok: true; value: DocumentClassificationValue } | { ok: false; errors: string[] }> {
  const t = tFor(lang);
  const errorText = {
    category: t("works:documentClassification.errors.category"),
    type: t("works:documentClassification.errors.type"),
    typeCategory: t("works:documentClassification.errors.typeCategory"),
    disciplineRequired: t("works:documentClassification.errors.disciplineRequired"),
    disciplineUnknown: t("works:documentClassification.errors.disciplineUnknown"),
    stageUnknown: t("works:documentClassification.errors.stageUnknown"),
    shifrRequired: t("works:documentClassification.errors.shifrRequired"),
    shifrUnknown: t("works:documentClassification.errors.shifrUnknown"),
    shifrInvalid: t("works:documentClassification.errors.shifrInvalid"),
    planNotFound: t("works:documentClassification.errors.planNotFound"),
    planMismatch: t("works:documentClassification.errors.planMismatch"),
    bad: t("works:documentClassification.errors.bad"),
  };
  const err = (key: keyof typeof errorText) => errorText[key];
  if (!raw || typeof raw !== "object") return { ok: false, errors: [err("bad")] };
  const input = raw as Record<string, unknown>;
  const text = (key: string): string => (typeof input[key] === "string" ? String(input[key]).trim() : "");
  const dict = await listDocumentDictionaries(db, projectId);
  const errors: string[] = [];
  const category = text("category") as DocumentCategory;
  if (!(DOCUMENT_CATEGORIES as readonly string[]).includes(category)) errors.push(err("category"));
  const byId = (list: DocumentDictionaryItemDto[], id: string) => (id ? list.find((x) => x.id === id) : undefined);
  /** Id first; code or name lets integrations (WebDAV/OpenCDE) send a stable value without knowing UUIDs. */
  const resolve = (list: DocumentDictionaryItemDto[], idKey: string, textKey: string) => {
    const id = text(idKey);
    if (id) return { found: byId(list, id), provided: true };
    const value = text(textKey);
    if (!value) return { found: undefined, provided: false };
    const key = value.toLocaleLowerCase();
    return { found: list.find((x) => x.code.toLocaleLowerCase() === key || x.name.toLocaleLowerCase() === key), provided: true };
  };
  const docTypeRef = resolve(dict.types, "docTypeId", "docType");
  const docType = docTypeRef.found;
  if (!docType) errors.push(err("type"));
  else if (docType.category !== category) errors.push(err("typeCategory"));
  const disciplineRef = resolve(dict.disciplines, "disciplineId", "discipline");
  let discipline = disciplineRef.found;
  let disciplineProvided = disciplineRef.provided;
  const stageRef = resolve(dict.stages, "stageId", "stage");
  let stage = stageRef.found;
  if (stageRef.provided && !stage) errors.push(err("stageUnknown"));
  if (!stage && category === "executive") stage = dict.stages.find((x) => x.code === "ИД");
  const shifrIdText = text("shifrId");
  const rawShifr = normalizeShifrText(text("shifr"));
  let shifrText = rawShifr;
  let shifr = shifrIdText ? byId(dict.shifrs, shifrIdText) : undefined;
  // A full designation from a title block may end with the volume mark (…-КЖ). Use that mark
  // as the discipline unless the caller explicitly chose a different discipline.
  if (rawShifr) {
    const split = splitShifrDiscipline(rawShifr, dict.disciplines.map((x) => x.code));
    if (split.disciplineCode) {
      const tail = dict.disciplines.find((x) => shifrLookupKey(x.code) === shifrLookupKey(split.disciplineCode!));
      if (!disciplineProvided) {
        discipline = tail;
        disciplineProvided = true;
        shifrText = split.shifr;
      } else if (discipline && shifrLookupKey(discipline.code) === shifrLookupKey(split.disciplineCode)) {
        shifrText = split.shifr;
      }
    }
    if (!shifrIdText) {
      const key = shifrLookupKey(shifrText);
      shifr = dict.shifrs.find((x) => shifrLookupKey(x.code) === key || shifrLookupKey(x.name) === key);
    }
  }
  if (disciplineProvided && !discipline) errors.push(err("disciplineUnknown"));
  if (category === "project" && !discipline) errors.push(err("disciplineRequired"));
  if (shifrIdText && !shifr) errors.push(err("shifrUnknown"));
  else if (rawShifr && !shifr && !isShifrText(shifrText)) errors.push(err("shifrInvalid"));
  const pendingShifr = !shifr && shifrText && isShifrText(shifrText) ? shifrText : null;
  if (stage && (SHIFR_REQUIRED_STAGES as readonly string[]).includes(stage.code) && !shifr && !pendingShifr) errors.push(err("shifrRequired"));
  const planDeliverableId = text("planDeliverableId") || null;
  if (planDeliverableId) {
    const [plan] = await db
      .select()
      .from(deliveryDeliverables)
      .where(and(eq(deliveryDeliverables.id, planDeliverableId), eq(deliveryDeliverables.projectId, projectId)));
    if (!plan) errors.push(err("planNotFound"));
    else if (
      plan.category !== category ||
      plan.docTypeId !== (docType?.id ?? null) ||
      (plan.disciplineId ?? null) !== (discipline?.id ?? null) ||
      (plan.stageId && plan.stageId !== (stage?.id ?? null)) ||
      (plan.shifrId && plan.shifrId !== (shifr?.id ?? null))
    ) {
      errors.push(err("planMismatch"));
    }
  }
  if (errors.length) return { ok: false, errors: [...new Set(errors)] };
  let finalShifr = shifr;
  if (pendingShifr) {
    const key = shifrLookupKey(pendingShifr);
    const existing = dict.shifrs.find((x) => shifrLookupKey(x.code) === key || shifrLookupKey(x.name) === key);
    if (existing) finalShifr = existing;
    else {
      const position = Math.max(-1, ...dict.shifrs.map((x) => x.position)) + 1;
      const [created] = await db
        .insert(documentDictionaries)
        .values({ projectId, kind: "shifr", category: "", code: pendingShifr, name: pendingShifr, position })
        .onConflictDoNothing()
        .returning({ id: documentDictionaries.id, code: documentDictionaries.code });
      if (created) {
        await audit(db, {
          projectId,
          userId: actorId ?? null,
          action: "document_dictionary.created",
          targetType: "document_dictionary",
          targetId: created.id,
          details: { kind: "shifr", code: created.code, source: "classification" },
        });
      }
      const fresh = await listDocumentDictionaries(db, projectId);
      finalShifr = fresh.shifrs.find((x) => shifrLookupKey(x.code) === key || shifrLookupKey(x.name) === key);
    }
  }
  return {
    ok: true,
    value: {
      category,
      shifrId: finalShifr?.id ?? null,
      disciplineId: discipline?.id ?? null,
      docTypeId: docType!.id,
      stageId: stage?.id ?? null,
      sheetNo: text("sheetNo") || null,
      planDeliverableId,
      documentCode: finalShifr && discipline ? `${finalShifr.code}-${discipline.code}` : null,
    },
  };
}

/**
 * Optional classification header for the upload paths that have no form of their own
 * (WebDAV, OpenCDE): `X-SiteKeep-Classification: {json}` with the same ids as the web upload.
 * Absent → undefined; malformed or invalid → 400 before anything is stored.
 */
export async function classificationFromHeader(
  db: Db,
  projectId: string,
  header: string | string[] | undefined,
  lang: string,
  actorId?: string | null,
): Promise<DocumentClassificationValue | undefined> {
  const rawText = Array.isArray(header) ? header[0] : header;
  if (!rawText) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    throw badRequest(msg("works:documentClassification.errors.bad"));
  }
  const checked = await validateDocumentClassification(db, projectId, raw, lang, actorId);
  if (!checked.ok) throw badRequest(checked.errors.join(" "));
  return checked.value;
}
