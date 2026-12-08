-- ═══════════════════════════════════════════════════════════════════════════
-- SUPER GESTION – S3 — database-level invariants (appended to tenant migration)
-- These are enforced in the database in addition to the service layer.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ── Date sanity checks ──
ALTER TABLE "Contract" ADD CONSTRAINT contract_dates_chk CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "Contract" ADD CONSTRAINT contract_salary_chk CHECK ("baseSalary" >= 0);
ALTER TABLE "Absence" ADD CONSTRAINT absence_dates_chk CHECK ("endDate" >= "date");
ALTER TABLE "Absence" ADD CONSTRAINT absence_hours_chk CHECK ("hours" >= 0);
ALTER TABLE "LeaveRequest" ADD CONSTRAINT leave_dates_chk CHECK ("endDate" >= "startDate" AND "days" > 0);
ALTER TABLE "ScheduleAssignment" ADD CONSTRAINT shift_times_chk CHECK ("endAt" > "startAt");
ALTER TABLE "PayrollPeriod" ADD CONSTRAINT period_dates_chk CHECK ("endDate" >= "startDate");
ALTER TABLE "Overtime" ADD CONSTRAINT overtime_minutes_chk CHECK ("excessMinutes" >= 0);
ALTER TABLE "AttendanceEvent" ADD CONSTRAINT event_end_chk CHECK ("endTime" IS NULL OR "actualTime" IS NULL OR "endTime" >= "actualTime");

-- ── No overlapping active contracts for the same employee ──
ALTER TABLE "Contract" ADD CONSTRAINT contract_no_overlap EXCLUDE USING gist (
  "employeeId" WITH =,
  daterange("startDate", COALESCE("endDate", 'infinity'::date), '[]') WITH &&
) WHERE (status IN ('ACTIVE', 'DRAFT'));

-- ── No double assignment: the same employee cannot have two overlapping non-cancelled shifts ──
ALTER TABLE "ScheduleAssignment" ADD CONSTRAINT shift_no_overlap EXCLUDE USING gist (
  "employeeId" WITH =,
  tsrange("startAt", "endAt", '[)') WITH &&
) WHERE (status <> 'CANCELLED');

-- ── Payroll period lock: no change to payroll data of a CLOSED period ──
CREATE OR REPLACE FUNCTION s3_assert_period_open() RETURNS trigger AS $$
DECLARE
  pid text;
  st  text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    pid := OLD."periodId";
  ELSE
    pid := NEW."periodId";
  END IF;
  SELECT status INTO st FROM "PayrollPeriod" WHERE id = pid;
  IF st = 'CLOSED' THEN
    RAISE EXCEPTION 'PAYROLL_PERIOD_LOCKED: payroll period % is closed', pid USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payroll_variable_lock BEFORE INSERT OR UPDATE OR DELETE ON "PayrollVariable"
  FOR EACH ROW EXECUTE FUNCTION s3_assert_period_open();
CREATE TRIGGER payslip_lock BEFORE INSERT OR UPDATE OR DELETE ON "Payslip"
  FOR EACH ROW EXECUTE FUNCTION s3_assert_period_open();

CREATE OR REPLACE FUNCTION s3_assert_payslip_line_open() RETURNS trigger AS $$
DECLARE
  st text;
  sid text;
BEGIN
  IF TG_OP = 'DELETE' THEN sid := OLD."payslipId"; ELSE sid := NEW."payslipId"; END IF;
  SELECT p.status INTO st FROM "Payslip" s JOIN "PayrollPeriod" p ON p.id = s."periodId" WHERE s.id = sid;
  IF st = 'CLOSED' THEN
    RAISE EXCEPTION 'PAYROLL_PERIOD_LOCKED: payslip line belongs to a closed period' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payslip_line_lock BEFORE INSERT OR UPDATE OR DELETE ON "PayslipLine"
  FOR EACH ROW EXECUTE FUNCTION s3_assert_payslip_line_open();

-- ── Audit trail is append-only ──
CREATE OR REPLACE FUNCTION s3_audit_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_APPEND_ONLY: audit events cannot be modified or deleted' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_no_update BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION s3_audit_append_only();

-- ── Theoretical shift times are immutable once an attendance fact references the shift ──
-- (absences / evacuations / replacements must never alter the planned shift)
CREATE OR REPLACE FUNCTION s3_protect_observed_shift() RETURNS trigger AS $$
BEGIN
  IF (NEW."startAt" <> OLD."startAt" OR NEW."endAt" <> OLD."endAt" OR NEW."employeeId" <> OLD."employeeId")
     AND (EXISTS (SELECT 1 FROM "AttendanceEvent" e WHERE e."assignmentId" = OLD.id)
          OR EXISTS (SELECT 1 FROM "Absence" a WHERE a."assignmentId" = OLD.id)) THEN
    RAISE EXCEPTION 'SHIFT_HAS_FACTS: a shift with recorded attendance facts cannot be re-timed or re-assigned' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER shift_protect BEFORE UPDATE ON "ScheduleAssignment"
  FOR EACH ROW EXECUTE FUNCTION s3_protect_observed_shift();

-- ── PostGIS geography columns for location features ──
ALTER TABLE "ClientSite" ADD COLUMN geom geography(Point, 4326)
  GENERATED ALWAYS AS (
    CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL
      THEN ST_SetSRID(ST_MakePoint(longitude::float8, latitude::float8), 4326)::geography END
  ) STORED;
ALTER TABLE "GpsPing" ADD COLUMN geom geography(Point, 4326)
  GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude::float8, latitude::float8), 4326)::geography) STORED;
CREATE INDEX clientsite_geom_idx ON "ClientSite" USING gist (geom);
CREATE INDEX gpsping_geom_idx ON "GpsPing" USING gist (geom);

-- ── Helpful indexes for reporting ──
CREATE INDEX employee_active_idx ON "Employee" ("hireDate", "exitDate") WHERE "deletedAt" IS NULL;
