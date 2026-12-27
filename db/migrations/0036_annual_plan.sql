-- A null athlete identifies the group's template. Membership stays on Athlete.
CREATE TABLE "AnnualPlan" (
  id uuid PRIMARY KEY,
  "clubId" text NOT NULL REFERENCES "Club"(id),
  "groupId" text NOT NULL REFERENCES "TrainingGroup"(id),
  "athleteId" text REFERENCES "Athlete"(id),
  "templateId" uuid REFERENCES "AnnualPlan"(id),
  revision integer NOT NULL CHECK (revision > 0),
  CHECK ("templateId" IS NULL OR ("athleteId" IS NOT NULL AND "templateId" <> id)),
  UNIQUE ("templateId", "athleteId")
);

-- Only the local sections are stored. The composite FK pins the missing sections
-- to one immutable template publication, never to its current head.
CREATE TABLE "AnnualPlanRevision" (
  "planId" uuid NOT NULL REFERENCES "AnnualPlan"(id),
  revision integer NOT NULL CHECK (revision > 0),
  "coachId" text NOT NULL REFERENCES "Coach"(id),
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "requestId" uuid NOT NULL,
  "requestHash" text NOT NULL,
  "templateId" uuid,
  "templateRevision" integer,
  "copiedFromId" uuid,
  "copiedFromRevision" integer,
  "effectiveFrom" date NOT NULL,
  sections jsonb NOT NULL CHECK (jsonb_typeof(sections) = 'object'),
  goals jsonb NOT NULL CHECK (jsonb_typeof(goals) = 'array'),
  PRIMARY KEY ("planId", revision),
  UNIQUE ("planId", "requestId"),
  FOREIGN KEY ("templateId", "templateRevision")
    REFERENCES "AnnualPlanRevision" ("planId", revision) MATCH FULL,
  FOREIGN KEY ("copiedFromId", "copiedFromRevision")
    REFERENCES "AnnualPlanRevision" ("planId", revision) MATCH FULL,
  CHECK ("copiedFromId" IS NULL OR (revision = 1 AND "copiedFromId" <> "planId" AND "templateId" IS NULL)),
  CHECK ("templateId" IS DISTINCT FROM "planId")
);
ALTER TABLE "AnnualPlan" ADD FOREIGN KEY (id, revision)
  REFERENCES "AnnualPlanRevision" ("planId", revision) DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION annual_plan_keep_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Annual plan revisions are append-only';
END
$$;
CREATE TRIGGER annual_plan_keep_revision BEFORE UPDATE OR DELETE ON "AnnualPlanRevision"
  FOR EACH ROW EXECUTE FUNCTION annual_plan_keep_revision();

-- Server connection only, as in 0027. No policies for browser roles.
ALTER TABLE "AnnualPlan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AnnualPlanRevision" ENABLE ROW LEVEL SECURITY;
