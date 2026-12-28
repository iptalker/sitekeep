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
