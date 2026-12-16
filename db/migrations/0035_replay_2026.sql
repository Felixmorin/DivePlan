ALTER TABLE "ReplayCampaign" ADD COLUMN edition text;
CREATE UNIQUE INDEX "ReplayCampaign_edition_period_key"
    ON "ReplayCampaign" ("clubId", "coachId", edition, start, "end");
