-- Phase 5: frontend v0.21–v0.22. The level is only Qırmızı / Sadə (no 1–5 priority), the rating is gone,
-- and a profile may lack a birth date and an identity check.

-- Calls: the level columns. Existing calls keep their triage suggestion and their confirmation.
ALTER TABLE "Call" ADD COLUMN "suggestedRedFlag" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "levelConfirmed" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Call" SET "suggestedRedFlag" = "redFlag", "levelConfirmed" = "severityConfirmed";

ALTER TABLE "Call" DROP COLUMN "rating",
DROP COLUMN "severity",
DROP COLUMN "severityConfirmed",
DROP COLUMN "suggestedSeverity";

-- Call types: no priority. Chest pain and breathing became red types; only built-ins a manager never changed follow.
ALTER TABLE "Reason" DROP COLUMN "priority";

UPDATE "Reason" SET "redFlag" = true WHERE "id" IN ('chest', 'breath') AND "builtIn" = true AND "updatedAt" IS NULL;

-- Profile: an unverified account has no registry data yet.
ALTER TABLE "Profile" ALTER COLUMN "birthDate" DROP NOT NULL,
ALTER COLUMN "verifiedVia" DROP NOT NULL,
ALTER COLUMN "verifiedAt" DROP NOT NULL;
