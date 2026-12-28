-- Keep immutable revisions and their references. A replacement gets a new id.
ALTER TABLE "AnnualPlan"
  ADD COLUMN "deletedAt" timestamptz,
  ADD COLUMN "deletedById" text REFERENCES "Coach"(id),
  ADD CONSTRAINT annual_plan_deletion_actor CHECK (("deletedAt" IS NULL) = ("deletedById" IS NULL));
