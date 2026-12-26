-- Fork policy: naming standards are switched off. Remove existing standards and every binding so
-- no validation, name-field extraction or document-code derivation can run from an old setting.
ALTER TABLE "folders" ALTER COLUMN "naming_mode" SET DEFAULT 'none';--> statement-breakpoint
UPDATE "folders" SET "naming_mode" = 'none', "naming_standard_id" = NULL;--> statement-breakpoint
UPDATE "project_cde_settings" SET "container_standard_id" = NULL;--> statement-breakpoint
UPDATE "files" SET "name_fields" = '{}'::jsonb WHERE "name_fields" IS NOT NULL;--> statement-breakpoint
DELETE FROM "naming_standards";
