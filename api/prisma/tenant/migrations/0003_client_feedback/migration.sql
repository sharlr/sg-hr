-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "bloodGroup" TEXT,
ADD COLUMN     "cnssNumber" TEXT,
ADD COLUMN     "drivingLicense" TEXT,
ADD COLUMN     "educationLevel" TEXT,
ADD COLUMN     "emergencyPhone" TEXT,
ADD COLUMN     "languages" TEXT,
ADD COLUMN     "leaveDaysPerMonth" DECIMAL(6,2),
ADD COLUMN     "payrollTemplateId" TEXT,
ADD COLUMN     "phone2" TEXT,
ADD COLUMN     "photoDocumentId" TEXT,
ADD COLUMN     "weaponPermitExpiry" DATE,
ADD COLUMN     "weaponPermitNumber" TEXT;

-- AlterTable
ALTER TABLE "Candidate" ADD COLUMN     "availability" TEXT,
ADD COLUMN     "drivingLicense" TEXT,
ADD COLUMN     "expectedSalary" DECIMAL(14,2),
ADD COLUMN     "languages" TEXT,
ADD COLUMN     "notes" TEXT;

-- AlterTable
ALTER TABLE "AbsenceType" ADD COLUMN     "indemnityRubricCode" TEXT;

-- AlterTable
ALTER TABLE "Overtime" ADD COLUMN     "tier1Minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "tier2Minutes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "LeaveRequest" ADD COLUMN     "allocation" JSONB;

-- AlterTable
ALTER TABLE "PayrollRubric" ADD COLUMN     "baseCode" TEXT,
ADD COLUMN     "carryOver" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "PayrollTemplate" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollTemplateLine" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "rubricCode" TEXT NOT NULL,
    "amount" DECIMAL(14,2),
    "quantity" DECIMAL(10,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollTemplateLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollBase" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rubricCodes" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollBase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeLoan" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'LOAN',
    "reference" TEXT,
    "label" TEXT NOT NULL,
    "rubricCode" TEXT NOT NULL DEFAULT 'PRET',
    "principal" DECIMAL(14,2) NOT NULL,
    "installment" DECIMAL(14,2) NOT NULL,
    "startDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeLoan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoanRepayment" (
    "id" TEXT NOT NULL,
    "loanId" TEXT NOT NULL,
    "periodId" TEXT,
    "date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "kind" TEXT NOT NULL,
    "notes" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoanRepayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayrollTemplate_code_key" ON "PayrollTemplate"("code");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollTemplateLine_templateId_rubricCode_key" ON "PayrollTemplateLine"("templateId", "rubricCode");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollBase_code_key" ON "PayrollBase"("code");

-- CreateIndex
CREATE INDEX "EmployeeLoan_employeeId_status_idx" ON "EmployeeLoan"("employeeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LoanRepayment_loanId_periodId_key" ON "LoanRepayment"("loanId", "periodId");

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_payrollTemplateId_fkey" FOREIGN KEY ("payrollTemplateId") REFERENCES "PayrollTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollTemplateLine" ADD CONSTRAINT "PayrollTemplateLine_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "PayrollTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeLoan" ADD CONSTRAINT "EmployeeLoan_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoanRepayment" ADD CONSTRAINT "LoanRepayment_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "EmployeeLoan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Reference data for existing tenants (new tenants receive the same rows from the baseline seed) ──
INSERT INTO "PayrollRubric" ("id","code","label","kind","calcMethod","parameterCode","multiplier","taxable","socialSubject","displayOrder","accountingCode","source","updatedAt") VALUES
  (gen_random_uuid(),'HS_25','Heures supplémentaires majorées 25 %','EARNING','QUANTITY_X_HOURLY','OT_T1_RATE',NULL,true,true,44,'6614','HR',now()),
  (gen_random_uuid(),'HS_50','Heures supplémentaires majorées 50 %','EARNING','QUANTITY_X_HOURLY','OT_T2_RATE',NULL,true,true,45,'6614','HR',now()),
  (gen_random_uuid(),'IND_MALADIE','Indemnité maladie (absence indemnisée)','EARNING','QUANTITY_X_HOURLY',NULL,0.5,true,true,51,'6611','HR',now()),
  (gen_random_uuid(),'SAISIE','Saisie sur salaire','DEDUCTION','AMOUNT',NULL,NULL,false,false,98,'427','ANY',now())
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "PayrollParameter" ("id","code","label","value","effectiveFrom","validated","notes") VALUES
  (gen_random_uuid(),'OT_T1_RATE','Majoration HS hebdomadaires : premières heures au-delà du seuil',1.25,'2025-01-01',false,'Règle client : au-delà de 48 h/semaine, les 8 premières heures à +25 %'),
  (gen_random_uuid(),'OT_T2_RATE','Majoration HS hebdomadaires : heures suivantes',1.5,'2025-01-01',false,'Règle client : au-delà des 8 premières heures supplémentaires, +50 %')
ON CONFLICT ("code","effectiveFrom") DO NOTHING;

INSERT INTO "AbsenceType" ("id","code","name","justified","paid","payrollRubricCode","indemnityRubricCode") VALUES
  (gen_random_uuid(),'MALADIE_IND','Maladie indemnisée (retenue + indemnité)',true,false,'ABS_NP','IND_MALADIE')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "PayrollBase" ("id","code","name","rubricCodes","updatedAt") VALUES
  (gen_random_uuid(),'BASE','Salaire de base',ARRAY['SAL_BASE'],now()),
  (gen_random_uuid(),'BASE_PRIMES','Salaire de base + primes fixes',ARRAY['SAL_BASE','PRIME_PANIER','PRIME_ARME','PRIME_ANC'],now())
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "Setting" ("key","value","updatedAt") VALUES
  ('attendance.presumePresent','true'::jsonb,now()),
  ('overtime.weeklyThresholdHours','48'::jsonb,now()),
  ('overtime.tier1Hours','8'::jsonb,now())
ON CONFLICT ("key") DO NOTHING;
