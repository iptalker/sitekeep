ALTER TABLE "delivery_deliverables" ADD CONSTRAINT "delivery_deliverables_shifr_id_document_dictionaries_id_fk" FOREIGN KEY ("shifr_id") REFERENCES "public"."document_dictionaries"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "delivery_deliverables" ADD CONSTRAINT "delivery_deliverables_discipline_id_document_dictionaries_id_fk" FOREIGN KEY ("discipline_id") REFERENCES "public"."document_dictionaries"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "delivery_deliverables" ADD CONSTRAINT "delivery_deliverables_doc_type_id_document_dictionaries_id_fk" FOREIGN KEY ("doc_type_id") REFERENCES "public"."document_dictionaries"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "delivery_deliverables" ADD CONSTRAINT "delivery_deliverables_stage_id_document_dictionaries_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."document_dictionaries"("id") ON DELETE set null ON UPDATE no action;
