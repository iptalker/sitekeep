/** Validates the Russian document classification before a new file is stored. */
import { and, eq } from "drizzle-orm";
import {
  DOCUMENT_CATEGORIES,
  SHIFR_REQUIRED_STAGES,
  type DocumentCategory,
  type DocumentDictionaryItemDto,
  type ResolvedDocumentClassification,
} from "@sitekeep/shared";
import { deliveryDeliverables } from "../db/schema.js";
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
  const discipline = disciplineRef.found;
  if (disciplineRef.provided && !discipline) errors.push(err("disciplineUnknown"));
  if (category === "project" && !discipline) errors.push(err("disciplineRequired"));
  const stageRef = resolve(dict.stages, "stageId", "stage");
  let stage = stageRef.found;
  if (stageRef.provided && !stage) errors.push(err("stageUnknown"));
  if (!stage && category === "executive") stage = dict.stages.find((x) => x.code === "ИД");
  const shifrRef = resolve(dict.shifrs, "shifrId", "shifr");
  const shifr = shifrRef.found;
  if (shifrRef.provided && !shifr) errors.push(err("shifrUnknown"));
  if (stage && (SHIFR_REQUIRED_STAGES as readonly string[]).includes(stage.code) && !shifr) errors.push(err("shifrRequired"));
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
  return {
    ok: true,
    value: {
      category,
      shifrId: shifr?.id ?? null,
      disciplineId: discipline?.id ?? null,
      docTypeId: docType!.id,
      stageId: stage?.id ?? null,
      sheetNo: text("sheetNo") || null,
      planDeliverableId,
      documentCode: shifr && discipline ? `${shifr.code}-${discipline.code}` : null,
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
): Promise<DocumentClassificationValue | undefined> {
  const rawText = Array.isArray(header) ? header[0] : header;
  if (!rawText) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    throw badRequest(msg("works:documentClassification.errors.bad"));
  }
  const checked = await validateDocumentClassification(db, projectId, raw, lang);
  if (!checked.ok) throw badRequest(checked.errors.join(" "));
  return checked.value;
}
