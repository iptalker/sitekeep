/** Simple editable works on the project's Works Schedule (docs/features/WORKS_SCHEDULE.md). */
import { date, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { projects } from "./schema.js";

export const scheduleWorks = pgTable(
  "schedule_works",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }).notNull(),
    progress: integer("progress").notNull().default(0),
    assignee: text("assignee"),
    status: text("status"),
    notes: text("notes"),
    /** Parent work in the WBS (up to 5 levels, validated by the API). */
    parentId: uuid("parent_id"),
    /** IDs of works this work waits for; arrows are drawn by the timeline. */
    dependsOn: jsonb("depends_on").$type<string[]>().notNull().default([]),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("schedule_works_project_idx").on(t.projectId), index("schedule_works_parent_idx").on(t.parentId)],
);
