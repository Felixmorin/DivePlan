-- The athlete and the calendar event identify the entry even across seasons.
CREATE TABLE "AnnualEntry" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Calendar deletion may remove the live link. Preserve its identity for audit.
  "eventId" text REFERENCES "PlanningEvent"(id) ON DELETE SET NULL,
  "calendarId" text NOT NULL,
  "groupId" text NOT NULL REFERENCES "TrainingGroup"(id),
  CHECK ("eventId" IS NULL OR "eventId"="calendarId"),
  "athleteId" text NOT NULL REFERENCES "Athlete"(id),
  discipline text NOT NULL CHECK (length(discipline) BETWEEN 1 AND 100),
  apparatus text NOT NULL CHECK (apparatus IN ('Tremplin','Plateforme')),
  height numeric NOT NULL CHECK (height > 0 AND height <= 30),
  UNIQUE ("eventId","athleteId",discipline,apparatus,height,"groupId")
);

-- Independent streams allow a revised round without replacing its goal or other rounds.
CREATE TABLE "AnnualRound" (
  "entryId" uuid NOT NULL REFERENCES "AnnualEntry"(id),
  stage text NOT NULL CHECK (stage IN ('Préliminaire','Demi-finale','Finale')),
  kind text NOT NULL CHECK (kind IN ('goal','result','review')),
  version integer NOT NULL CHECK (version > 0),
  "planId" uuid NOT NULL,
  revision integer NOT NULL,
  "coachId" text NOT NULL REFERENCES "Coach"(id),
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  digest text NOT NULL,
  source text NOT NULL,
  reference text NOT NULL,
  status text,
  total numeric CHECK (total >= 0),
  potential numeric CHECK (potential >= 0),
  factor numeric CHECK (factor > 0),
  mental text,
  tactics text,
  "goalVersion" integer,
  "resultVersion" integer,
  PRIMARY KEY ("entryId",stage,kind,version),
  UNIQUE ("entryId",stage,kind,digest),
  FOREIGN KEY ("planId",revision) REFERENCES "AnnualPlanRevision" ("planId",revision),
  CHECK ((kind='result') = (status IS NOT NULL)),
  CHECK (status IN ('OK','DNS','DNF','INVALID','CANCELLED')),
  CHECK (kind='review' OR ("goalVersion" IS NULL AND "resultVersion" IS NULL))
);

CREATE TABLE "AnnualPassage" (
  "entryId" uuid NOT NULL,
  stage text NOT NULL,
  kind text NOT NULL,
  version integer NOT NULL,
  position integer NOT NULL CHECK (position > 0),
  code text NOT NULL,
  dd numeric CHECK (dd > 0),
  mark numeric CHECK (mark BETWEEN 0 AND 10),
  points numeric CHECK (points >= 0),
  retained numeric CHECK (retained >= 0),
  focus text,
  achieved boolean,
  PRIMARY KEY ("entryId",stage,kind,version,position),
  FOREIGN KEY ("entryId",stage,kind,version)
    REFERENCES "AnnualRound" ("entryId",stage,kind,version)
);

CREATE INDEX annual_round_plan ON "AnnualRound" ("planId", revision);
CREATE UNIQUE INDEX annual_replay_score ON "AnnualRound"(digest) WHERE source='Replay';

CREATE TRIGGER keep_AnnualEntry BEFORE DELETE OR UPDATE OF id,"calendarId","athleteId","groupId",discipline,apparatus,height ON "AnnualEntry"
  FOR EACH ROW EXECUTE FUNCTION annual_plan_keep_revision();
ALTER TABLE "AnnualEntry" ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER keep_AnnualRound BEFORE UPDATE OR DELETE ON "AnnualRound"
  FOR EACH ROW EXECUTE FUNCTION annual_plan_keep_revision();
ALTER TABLE "AnnualRound" ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER keep_AnnualPassage BEFORE UPDATE OR DELETE ON "AnnualPassage"
  FOR EACH ROW EXECUTE FUNCTION annual_plan_keep_revision();
ALTER TABLE "AnnualPassage" ENABLE ROW LEVEL SECURITY;
