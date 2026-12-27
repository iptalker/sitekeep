-- Fork policy: work records use a simple Russian-office number: YYYY-0001 per work type,
-- starting again each year. Existing numbers are kept; only future numbers use the new pattern.
UPDATE "work_types" SET "numbering_pattern" = '{YYYY}-{0000}', "counter_group" = NULL;
