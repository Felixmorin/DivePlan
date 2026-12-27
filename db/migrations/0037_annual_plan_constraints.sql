-- Individual decisions are never part of a shared or copied section.
CREATE TABLE "AnnualPlanConstraint" (
  "planId" uuid NOT NULL,
  revision integer NOT NULL,
  sequence integer NOT NULL CHECK (sequence > 0),
  "requestId" uuid NOT NULL,
  "requestHash" text NOT NULL,
  "coachId" text NOT NULL REFERENCES "Coach"(id),
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  decision jsonb NOT NULL CHECK (jsonb_typeof(decision) = 'object'),
  impact jsonb NOT NULL CHECK (jsonb_typeof(impact) = 'object'),
  PRIMARY KEY ("planId", sequence),
  UNIQUE ("planId", "requestId"),
  FOREIGN KEY ("planId", revision) REFERENCES "AnnualPlanRevision" ("planId", revision)
);
CREATE TRIGGER annual_constraint_keep_history BEFORE UPDATE OR DELETE ON "AnnualPlanConstraint"
  FOR EACH ROW EXECUTE FUNCTION annual_plan_keep_revision();
ALTER TABLE "AnnualPlanConstraint" ENABLE ROW LEVEL SECURITY;
