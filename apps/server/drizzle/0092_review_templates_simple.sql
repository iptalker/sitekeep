-- Fork policy: review number and copy-subfolder patterns are no longer used.
-- Keep workflow/review history; clear the stored patterns and make existing review copies go to
-- the chosen target folder directly.
UPDATE "workflow_templates"
SET "chain_config" = CASE
  WHEN jsonb_typeof("chain_config"->'copyTarget') = 'object'
    THEN jsonb_set("chain_config" - 'namePattern', '{copyTarget}', ("chain_config"->'copyTarget') - 'pattern')
  ELSE "chain_config" - 'namePattern'
END;--> statement-breakpoint
UPDATE "reviews" SET "target_pattern" = NULL, "target_fallback" = false;--> statement-breakpoint
UPDATE "workflow_instances"
SET "template" = jsonb_set("template", '{chain}', (("template"->'chain') - 'namePattern') #- '{copyTarget,pattern}')
WHERE jsonb_typeof("template"->'chain') = 'object';
