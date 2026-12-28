CREATE TABLE "document_dictionaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"category" text DEFAULT '' NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "document_dictionaries" ADD CONSTRAINT "document_dictionaries_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "document_dictionaries_unique" ON "document_dictionaries" USING btree ("project_id","kind","category","code");
--> statement-breakpoint
CREATE INDEX "document_dictionaries_project_idx" ON "document_dictionaries" USING btree ("project_id","kind");
--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "doc_category" text;
--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "shifr_id" uuid REFERENCES "document_dictionaries"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "discipline_id" uuid REFERENCES "document_dictionaries"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "doc_type_id" uuid REFERENCES "document_dictionaries"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "stage_id" uuid REFERENCES "document_dictionaries"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "sheet_no" text;
--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "plan_deliverable_id" uuid;
--> statement-breakpoint
ALTER TABLE "delivery_deliverables" ADD COLUMN "category" text;
--> statement-breakpoint
ALTER TABLE "delivery_deliverables" ADD COLUMN "shifr_id" uuid;
--> statement-breakpoint
ALTER TABLE "delivery_deliverables" ADD COLUMN "discipline_id" uuid;
--> statement-breakpoint
ALTER TABLE "delivery_deliverables" ADD COLUMN "doc_type_id" uuid;
--> statement-breakpoint
ALTER TABLE "delivery_deliverables" ADD COLUMN "stage_id" uuid;
