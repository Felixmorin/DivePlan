ALTER TABLE "AnnualPlan" ADD COLUMN locked boolean NOT NULL DEFAULT false,
  ADD COLUMN archived boolean NOT NULL DEFAULT false;

-- Revisions and their pinned models are already immutable.
CREATE TABLE "AnnualPublication" (
  "planId" uuid NOT NULL,
  revision integer NOT NULL,
  competitions jsonb CHECK (jsonb_typeof(competitions) = 'array'),
  "coachId" text NOT NULL REFERENCES "Coach"(id),
  "publishedAt" timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY ("planId", revision),
  FOREIGN KEY ("planId",revision) REFERENCES "AnnualPlanRevision" ("planId",revision)
);
ALTER TABLE "AnnualPublication" ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER annual_publication_keep BEFORE UPDATE OR DELETE ON "AnnualPublication"
  FOR EACH ROW EXECUTE FUNCTION annual_plan_keep_revision();

-- Preserve the status previously displayed for existing plans.
INSERT INTO "AnnualPublication" ("planId",revision,"coachId","publishedAt")
SELECT p.id,r.revision,r."coachId",r."createdAt"
FROM "AnnualPlan" p
JOIN "AnnualPlanRevision" r ON r."planId"=p.id AND r.revision=p.revision
LEFT JOIN "AnnualPlanRevision" m ON m."planId"=r."templateId" AND m.revision=r."templateRevision"
WHERE NOT coalesce((coalesce(r.sections->'structure',m.sections->'structure')->>'draft')::boolean,false);
