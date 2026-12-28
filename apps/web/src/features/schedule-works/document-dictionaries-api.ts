import type { DocumentDictionariesDto, DocumentDictionaryInput, DocumentDictionaryItemDto } from "@sitekeep/shared";
import { del, get, post } from "../../shared/api/client";

const base = (pid: string) => `/projects/${pid}/document-dictionaries`;

export const documentDictionariesApi = {
  get: (pid: string) => get<DocumentDictionariesDto>(base(pid)),
  add: (pid: string, body: DocumentDictionaryInput) => post<DocumentDictionaryItemDto>(base(pid), body),
  remove: (pid: string, id: string) => del<{ ok: true }>(`${base(pid)}/${id}`),
};
