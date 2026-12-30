CREATE TYPE "CompetitionType" AS ENUM (
  'SIMULATION', 'REGIONAL', 'ESPOIR', 'PROVINCIAL', 'NATIONAL', 'INTERNATIONAL'
);

ALTER TABLE "PlanningEvent"
  ADD COLUMN "competitionType" "CompetitionType",
  ADD CONSTRAINT "PlanningEvent_competitionType_check"
    CHECK ("competitionType" IS NULL OR type = 'COMPETITION');
