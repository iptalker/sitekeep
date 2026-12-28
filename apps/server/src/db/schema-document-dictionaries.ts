/** Project-scoped dictionaries for Russian document classification (шифры, дисциплины, типы, стадии). */
import type { DocumentCategory, DocumentDictionaryKind } from "@sitekeep/shared";
import { index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { projects } from "./schema.js";

export const documentDictionaries = pgTable(
  "document_dictionaries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text("kind").$type<DocumentDictionaryKind>().notNull(),
    /** Only for kind = "type": project / executive / support; "" for other kinds. */
    category: text("category").$type<DocumentCategory | "">().notNull().default(""),
    code: text("code").notNull(),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    /** type rows: review workflow preselected for documents of this type (FK added by migration 0097). */
    defaultWorkflowTemplateId: uuid("default_workflow_template_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("document_dictionaries_unique").on(t.projectId, t.kind, t.category, t.code),
    index("document_dictionaries_project_idx").on(t.projectId, t.kind),
  ],
);
