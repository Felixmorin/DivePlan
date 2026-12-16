CREATE TABLE "ReplayMedia" (
 id text PRIMARY KEY, "replayId" text NOT NULL REFERENCES "AthleteReplay"(id) ON DELETE CASCADE,
 mime text NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp','video/mp4','video/webm')),
 data bytea NOT NULL CHECK (octet_length(data)<=20971520), "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON "ReplayMedia" ("replayId");
ALTER TABLE "ReplayCampaign" ADD COLUMN "plannedAt" timestamptz;
