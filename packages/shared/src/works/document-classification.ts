/** Russian document classification: project dictionaries and per-file classification fields. */
export const DOCUMENT_CATEGORIES = ["project", "executive", "support"] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const DOCUMENT_DICTIONARY_KINDS = ["shifr", "discipline", "type", "stage"] as const;
export type DocumentDictionaryKind = (typeof DOCUMENT_DICTIONARY_KINDS)[number];

export interface DocumentDictionaryItemDto {
  id: string;
  projectId: string;
  kind: DocumentDictionaryKind;
  category: DocumentCategory | null;
  code: string;
  name: string;
  position: number;
  /** Only for kind = "type": review workflow preselected for this document type. */
  defaultWorkflowTemplateId: string | null;
}

export interface DocumentDictionariesDto {
  shifrs: DocumentDictionaryItemDto[];
  disciplines: DocumentDictionaryItemDto[];
  types: DocumentDictionaryItemDto[];
  stages: DocumentDictionaryItemDto[];
}

export interface DocumentDictionaryInput {
  kind: DocumentDictionaryKind;
  category?: DocumentCategory | null;
  code?: string;
  name: string;
  position?: number;
}

export interface DocumentDictionaryPatch {
  defaultWorkflowTemplateId?: string | null;
}

export interface DocumentClassificationDto {
  category: DocumentCategory | null;
  shifrId: string | null;
  disciplineId: string | null;
  docTypeId: string | null;
  stageId: string | null;
  sheetNo: string | null;
  planDeliverableId: string | null;
}

/** Validated classification stored with a new document (and its calculated designation). */
export interface ResolvedDocumentClassification extends DocumentClassificationDto {
  documentCode: string | null;
}

/** True when the file already carries the fields a new version inherits. */
export function hasDocumentClassification(row: {
  docCategory?: DocumentCategory | null;
  docTypeId?: string | null;
  disciplineId?: string | null;
}): boolean {
  return !!row.docCategory && !!row.docTypeId && (row.docCategory !== "project" || !!row.disciplineId);
}

/** Stage codes for which the Russian GOST requires a project shifr. */
export const SHIFR_REQUIRED_STAGES = ["ЭП", "ПП", "П", "Р", "РД"] as const;

/** Canonical text of a free-form document code: NFC, single spaces, no surrounding blanks. */
export function normalizeShifrText(value: string): string {
  return value.normalize("NFC").replace(/\s+/g, " ").trim();
}

/** Case-insensitive key used to find a shifr already known in the project dictionary. */
export function shifrLookupKey(value: string): string {
  return normalizeShifrText(value).toLocaleLowerCase("ru-RU");
}

/**
 * A GOST-like document designation: letters, digits and the separators `-`, `/`, `.`
 * (spaces inside are normalized). The code need not have a fixed number of parts.
 */
export function isShifrText(value: string): boolean {
  const text = normalizeShifrText(value);
  return (
    text.length > 0 &&
    text.length <= 120 &&
    /^[\p{L}\p{N}][\p{L}\p{N}\s\-/._]*$/u.test(text) &&
    /[\p{L}\p{N}]/u.test(text)
  );
}

/**
 * Splits a full designation (`XXX-XXX-XX/XXX-КЖ`) into the project/section shifr and the trailing
 * volume mark. Only a known discipline code at the end is split; otherwise the text stays whole.
 */
export function splitShifrDiscipline(
  value: string,
  disciplineCodes: readonly string[],
): { shifr: string; disciplineCode: string | null } {
  const raw = normalizeShifrText(value);
  let best: { shifr: string; code: string; length: number } | null = null;
  for (const code of disciplineCodes) {
    const known = normalizeShifrText(code);
    if (!known) continue;
    const escaped = known.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = raw.match(new RegExp(`^(.*?)\\s*[-/.]\\s*${escaped}$`, "iu"));
    const shifr = match?.[1]?.trim();
    if (shifr && (!best || known.length > best.length)) best = { shifr, code: known, length: known.length };
  }
  return best ? { shifr: best.shifr, disciplineCode: best.code } : { shifr: raw, disciplineCode: null };
}

export const DEFAULT_DOCUMENT_STAGES: readonly { code: string; name: string }[] = [
  { code: "ПП", name: "Предпроектная подготовка" },
  { code: "ЭП", name: "Эскизный проект" },
  { code: "П", name: "Проектная документация" },
  { code: "Р", name: "Рабочая документация" },
  { code: "РД", name: "Рабочая документация" },
  { code: "ИИ", name: "Инженерные изыскания" },
  { code: "ИРД", name: "Исходно-разрешительная документация" },
  { code: "ИД", name: "Исполнительная документация" },
];

export const DEFAULT_DOCUMENT_DISCIPLINES = [
  "АР", "КР", "КЖ", "КМ", "ОВ1", "ОВ2", "ОВ3", "ОВ4", "ВК", "ЭОМ", "СС", "ТХ", "ГП", "ПЗ",
  "МПБ", "АППЗ", "СОУЭ", "СПС", "АУВПТ", "В2", "ТС", "ИТП", "ХС",
] as const;

/** Base type names grouped by category. The category itself is a required field of a document. */
export const DEFAULT_DOCUMENT_TYPES: readonly (readonly [DocumentCategory, string])[] = [
  ["project", "Том"],
  ["project", "Лист"],
  ["executive", "Исполнительная схема"],
  ["executive", "Акт"],
  ["executive", "Паспорт"],
  ["executive", "Сертификат"],
  ["executive", "Протокол"],
  ["executive", "Заключение"],
  ["executive", "Журнал"],
  ["executive", "Реестр"],
  ["support", "Письмо"],
  ["support", "Опись"],
  ["support", "Реестр"],
  ["support", "Извещение"],
];
