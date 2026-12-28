declare module "frappe-gantt" {
  export interface FrappeGanttTask {
    id: string;
    name: string;
    start: string;
    end: string;
    progress?: number;
    dependencies?: string;
    custom_class?: string;
  }
  export interface FrappeGanttOptions {
    view_mode?: string;
    view_mode_select?: boolean;
    today_button?: boolean;
    scroll_to?: string;
    readonly?: boolean;
    readonly_dates?: boolean;
    readonly_progress?: boolean;
    bar_height?: number;
    column_width?: number;
    language?: string;
    on_date_change?: (task: FrappeGanttTask, start: Date, end: Date) => void;
    on_progress_change?: (task: FrappeGanttTask, progress: number) => void;
    on_click?: (task: FrappeGanttTask) => void;
  }
  export default class Gantt {
    constructor(element: HTMLElement | string, tasks: FrappeGanttTask[], options?: FrappeGanttOptions);
    refresh(tasks: FrappeGanttTask[]): void;
    change_view_mode(mode: string, maintain_pos?: boolean): void;
  }
}
