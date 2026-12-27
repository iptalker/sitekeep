-- Fork policy: suitability/revision codes are switched off. Folder states, transitions and review
-- decisions remain; clear version codes, custom code profiles and planned milestone code targets.
UPDATE "file_versions" SET "suitability_code" = NULL, "revision_code" = NULL, "codes_set_by" = NULL, "codes_set_at" = NULL;--> statement-breakpoint
UPDATE "project_cde_settings" SET "code_scheme" = 'iso_uk_na', "suitability_codes" = NULL, "revision_rules" = NULL;--> statement-breakpoint
UPDATE "delivery_deliverables" SET "targets" = '[]'::jsonb WHERE "targets" <> '[]'::jsonb;
