ALTER TABLE "users" ADD COLUMN "external_provider" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "external_subject" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "normoved_shelf" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "normoved_cde" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "users_external_identity" ON "users" USING btree ("external_provider","external_subject") WHERE "external_provider" IS NOT NULL AND "external_subject" IS NOT NULL;
