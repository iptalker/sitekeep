import type { DocumentDictionariesDto, DocumentDictionaryInput, DocumentDictionaryItemDto } from "@sitekeep/shared";
import { del, get, patch, post } from "../../shared/api/client";

const base = (pid: string) => `/projects/${pid}/document-dictionaries`;

export const documentDictionariesApi = {
  get: (pid: string) => get<DocumentDictionariesDto>(base(pid)),
  add: (pid: string, body: DocumentDictionaryInput) => post<DocumentDictionaryItemDto>(base(pid), body),
  setDefaultWorkflow: (pid: string, id: string, defaultWorkflowTemplateId: string | null) =>
    patch<DocumentDictionaryItemDto>(`${base(pid)}/${id}`, { defaultWorkflowTemplateId }),
  remove: (pid: string, id: string) => del<{ ok: true }>(`${base(pid)}/${id}`),
};
