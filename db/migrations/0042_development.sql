-- Observations survive revisions and withdrawal of an annual target.
CREATE TABLE "DevelopmentObservation" (
  id uuid PRIMARY KEY,
  "athleteId" text NOT NULL REFERENCES "Athlete"(id) ON DELETE CASCADE,
  "coachId" text NOT NULL REFERENCES "Coach"(id),
  "planId" uuid REFERENCES "AnnualPlan"(id),
  "goalId" text,
  unit text,
  value double precision,
  "diveCode" text,
  height "PoolHeight",
  "platformHeight" double precision,
  stage smallint CHECK (stage BETWEEN 1 AND 4),
  note text NOT NULL DEFAULT '',
  "observedAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (("goalId" IS NOT NULL AND "planId" IS NOT NULL AND unit IS NOT NULL AND value IS NOT NULL
          AND "diveCode" IS NULL AND stage IS NULL)
      OR ("goalId" IS NULL AND "planId" IS NULL AND "diveCode" IS NOT NULL AND height IS NOT NULL AND stage IS NOT NULL))
);
CREATE INDEX "DevelopmentObservation_history" ON "DevelopmentObservation" ("athleteId", "observedAt" DESC);
