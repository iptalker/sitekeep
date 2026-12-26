-- Fork policy: ISO 19650-5 security classes are switched off. Clear every assignment and every
-- custom class list so old values cannot hide, restrict or watermark documents.
UPDATE "files" SET "security_class" = NULL WHERE "security_class" IS NOT NULL;--> statement-breakpoint
UPDATE "folders" SET "security_class" = NULL WHERE "security_class" IS NOT NULL;--> statement-breakpoint
DELETE FROM "project_security_classes";
