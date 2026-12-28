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
