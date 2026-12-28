import type { ScheduleWorkDto, ScheduleWorkImportReport, ScheduleWorkInput } from "@sitekeep/shared";
import { del, get, patch, post } from "../../shared/api/client";

const base = (pid: string) => `/projects/${pid}/schedule-works`;

export const scheduleWorksApi = {
  list: (pid: string) => get<ScheduleWorkDto[]>(base(pid)),
  add: (pid: string, body: ScheduleWorkInput) => post<ScheduleWorkDto>(base(pid), body),
  update: (pid: string, id: string, body: Partial<ScheduleWorkInput>) => patch<ScheduleWorkDto>(`${base(pid)}/${id}`, body),
  remove: (pid: string, id: string) => del<{ ok: true }>(`${base(pid)}/${id}`),
  exportUrl: (pid: string) => `/api/v1${base(pid)}/export?format=csv`,
  importFile: (pid: string, body: { fileName: string; content: string; dryRun?: boolean }) =>
    post<ScheduleWorkImportReport>(`${base(pid)}/import`, body),
};
