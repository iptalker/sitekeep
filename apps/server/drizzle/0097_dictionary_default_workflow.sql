ALTER TABLE "document_dictionaries" ADD COLUMN "default_workflow_template_id" uuid;
--> statement-breakpoint
ALTER TABLE "document_dictionaries" ADD CONSTRAINT "document_dictionaries_default_workflow_template_id_workflow_templates_id_fk" FOREIGN KEY ("default_workflow_template_id") REFERENCES "public"."workflow_templates"("id") ON DELETE set null ON UPDATE no action;
