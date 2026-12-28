/** A simple work line on the project's Works Schedule (not the Planning module's schedule). */
export interface ScheduleWorkDto {
  id: string;
  projectId: string;
  name: string;
  startDate: string;
  endDate: string;
  progress: number;
  assignee: string | null;
  status: string | null;
  notes: string | null;
  /** Parent work in the WBS tree; null for a root work. */
  parentId: string | null;
  /** Other works this work waits for (IDs of works in the same project). */
  dependsOn: string[];
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleWorkInput {
  name: string;
  startDate: string;
  endDate: string;
  progress?: number;
  assignee?: string | null;
  status?: string | null;
  notes?: string | null;
  parentId?: string | null;
  dependsOn?: string[];
  position?: number;
}

export interface ScheduleWorkImportError {
  row: number;
  message: string;
}

export interface ScheduleWorkImportReport {
  applied: boolean;
  created: number;
  updated: number;
  unchanged: number;
  errors: ScheduleWorkImportError[];
}
