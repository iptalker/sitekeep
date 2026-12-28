ALTER TABLE "schedule_works" ADD COLUMN "parent_id" uuid;
--> statement-breakpoint
ALTER TABLE "schedule_works" ADD COLUMN "depends_on" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
CREATE INDEX "schedule_works_parent_idx" ON "schedule_works" USING btree ("parent_id");
