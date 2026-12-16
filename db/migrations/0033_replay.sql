CREATE TABLE "ReplayCampaign" (
 id text PRIMARY KEY, "clubId" text NOT NULL REFERENCES "Club"(id), "coachId" text NOT NULL REFERENCES "Coach"(id),
 name text NOT NULL, season text NOT NULL, start date NOT NULL, "end" date NOT NULL, language text NOT NULL DEFAULT 'fr-CA',
 "createdAt" timestamptz NOT NULL DEFAULT now(), CHECK ("end">=start)
);
CREATE TABLE "AthleteReplay" (
 id text PRIMARY KEY, "campaignId" text NOT NULL REFERENCES "ReplayCampaign"(id) ON DELETE CASCADE,
 "athleteId" text NOT NULL REFERENCES "Athlete"(id) ON DELETE CASCADE, stories jsonb NOT NULL,
 revision integer NOT NULL DEFAULT 0, ready boolean NOT NULL DEFAULT false,
 "updatedAt" timestamptz NOT NULL DEFAULT now(), UNIQUE("campaignId","athleteId")
);
CREATE TABLE "ReplayPublication" (
 id text PRIMARY KEY, "replayId" text NOT NULL REFERENCES "AthleteReplay"(id) ON DELETE CASCADE,
 snapshot jsonb NOT NULL, "availableAt" timestamptz NOT NULL DEFAULT now(), "withdrawnAt" timestamptz,
 "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON "ReplayPublication" ("replayId", "createdAt" DESC);
CREATE TABLE "ReplayView" (
 "publicationId" text PRIMARY KEY REFERENCES "ReplayPublication"(id) ON DELETE CASCADE,
 position integer NOT NULL DEFAULT 0, "firstViewedAt" timestamptz NOT NULL DEFAULT now(), "lastViewedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE "ReplayTemplate" (
 id text PRIMARY KEY, "clubId" text NOT NULL REFERENCES "Club"(id), "coachId" text NOT NULL REFERENCES "Coach"(id),
 name text NOT NULL, stories jsonb NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now()
);
