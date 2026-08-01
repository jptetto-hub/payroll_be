ALTER TABLE "SystemSetting"
  ADD COLUMN IF NOT EXISTS "requireMfaForAllUsers" BOOLEAN NOT NULL DEFAULT true;

-- Prevent existing password-only sessions from bypassing the new policy.
UPDATE "AuthSessionRecord"
SET "revokedAt" = CURRENT_TIMESTAMP
WHERE "revokedAt" IS NULL
  AND "appUserId" IN (
    SELECT id FROM "AppUser" WHERE "mfaEnabled" = false
  );
