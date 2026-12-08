-- ITS slabs by amount: fixed tax amount per slab (+ optional rate on the excess over the lower bound)
ALTER TABLE "TaxBracket" ADD COLUMN "fixedAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "TaxBracket" ALTER COLUMN "rate" SET DEFAULT 0;
-- Calculation method (SLAB_AMOUNT | PROGRESSIVE); existing tenants keep the progressive method until their slab amounts are entered
INSERT INTO "Setting" ("key", "value", "updatedAt") VALUES ('payroll.itsMethod', '"PROGRESSIVE"'::jsonb, now()) ON CONFLICT ("key") DO NOTHING;
