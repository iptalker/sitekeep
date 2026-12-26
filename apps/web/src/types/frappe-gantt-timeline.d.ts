declare module "frappe-gantt/timeline" {
  export type TimelineZoom = "Hour" | "Day" | "Week" | "Month";

  export interface TimelineTask {
    id: string;
    name: string;
    start: string;
    end?: string;
    point?: boolean;
    progress?: number;
    tone?: "blue" | "green" | "amber" | "red";
    late_days?: number;
    overdue?: boolean;
    status?: string;
    custom_class?: string;
    [key: string]: unknown;
  }

  export interface TimelineOptions {
    parent: HTMLElement;
    tasks: TimelineTask[];
    show_links?: boolean;
    zoom?: TimelineZoom;
    column_label?: string;
    texts?: Record<string, string>;
    language?: string;
    week_start?: number;
    today?: () => string;
    [key: string]: unknown;
  }

  export class Timeline {
    constructor(options: TimelineOptions);
    render(options?: { keep_scroll?: boolean; keep_rows?: boolean; show?: { date: string; where?: "start" | "center" } }): void;
    set_tasks(tasks: TimelineTask[], options?: { keep_rows?: boolean }): void;
    set_zoom(zoom: TimelineZoom): void;
    show_date(date: string): void;
    destroy(): void;
    [key: string]: unknown;
  }
}

declare module "frappe-gantt/timeline.css";
