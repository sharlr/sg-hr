-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "probationRenewedUntil" DATE,
ADD COLUMN     "probationStatus" TEXT;

-- the planner validates leave requests (and can adjust their dates)
UPDATE "Role" SET "permissions" = "permissions" || ARRAY['leave.update','leave.validate'], "updatedAt" = now()
WHERE "code" = 'PLANNER' AND "system" = true AND NOT ('leave.validate' = ANY("permissions"));
