-- AlterTable
ALTER TABLE "Departure" ADD COLUMN     "noticeDays" DECIMAL(6,2),
ADD COLUMN     "noticeAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "noticeRetainedDays" DECIMAL(6,2),
ADD COLUMN     "noticeRetainedAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "retirementAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "otherAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- ── Client payroll rules (« Règles paie »). Existing rows are only changed while they still hold the seeded values. ──
INSERT INTO "PayrollRubric" ("id","code","label","kind","nature","calcMethod","multiplier","taxable","socialSubject","sign","displayOrder","accountingCode","source","updatedAt") VALUES
  (gen_random_uuid(),'PRIME_SITE','Prime de site','EARNING','FIXED','AMOUNT',NULL,true,true,1,23,'6612','ANY',now()),
  (gen_random_uuid(),'PRIME_NUIT','Prime de nuit','EARNING','FIXED','AMOUNT',NULL,true,true,1,24,'6612','ANY',now()),
  (gen_random_uuid(),'PRIME_RESP','Prime de responsabilité','EARNING','FIXED','AMOUNT',NULL,true,true,1,25,'6612','ANY',now()),
  (gen_random_uuid(),'PRIME_EXC','Prime exceptionnelle','EARNING','VARIABLE','AMOUNT',NULL,true,true,1,32,'6613','ANY',now()),
  (gen_random_uuid(),'PRIME_REMP','Prime de remplacement','EARNING','VARIABLE','AMOUNT',NULL,true,true,1,33,'6613','ANY',now()),
  (gen_random_uuid(),'IND_MATERNITE','Indemnité maternité (50 %)','EARNING','VARIABLE','QUANTITY_X_HOURLY',0.5,true,true,1,52,'6611','HR',now()),
  (gen_random_uuid(),'IND_AT','Indemnité accident du travail (50 %)','EARNING','VARIABLE','QUANTITY_X_HOURLY',0.5,true,true,1,53,'6611','HR',now()),
  (gen_random_uuid(),'RETARD','Retenue pour retard (heures)','EARNING','VARIABLE','QUANTITY_X_HOURLY',1,true,true,-1,54,'6611','HR',now()),
  (gen_random_uuid(),'ABS_CP','Absence congés payés (jours au salaire de base)','EARNING','VARIABLE','QUANTITY_X_HOURLY',1,true,true,-1,56,'6611','HR',now()),
  (gen_random_uuid(),'IND_CP','Indemnité de congés payés (moyenne brut 12 mois)','EARNING','VARIABLE','AMOUNT',NULL,true,true,1,55,'6611','HR',now()),
  (gen_random_uuid(),'IND_CP_SOLDE','Indemnité de solde de congés payés','EARNING','VARIABLE','AMOUNT',NULL,false,true,1,62,'6611','HR',now()),
  (gen_random_uuid(),'IND_LIC','Indemnité de licenciement','EARNING','VARIABLE','AMOUNT',NULL,false,false,1,63,'6611','HR',now()),
  (gen_random_uuid(),'IND_PREAVIS','Indemnité de préavis non effectué','EARNING','VARIABLE','AMOUNT',NULL,false,true,1,64,'6611','HR',now()),
  (gen_random_uuid(),'RET_PREAVIS','Préavis non effectué retenu','EARNING','VARIABLE','AMOUNT',NULL,false,true,-1,65,'6611','HR',now()),
  (gen_random_uuid(),'IND_RETRAITE','Indemnité de départ à la retraite','EARNING','VARIABLE','AMOUNT',NULL,false,false,1,66,'6611','HR',now()),
  (gen_random_uuid(),'IND_AUTRE','Autre indemnité de fin de contrat','EARNING','VARIABLE','AMOUNT',NULL,false,false,1,67,'6611','HR',now())
ON CONFLICT ("code") DO NOTHING;

UPDATE "PayrollRubric" SET "label" = 'Avance exceptionnelle', "updatedAt" = now() WHERE "code" = 'AVANCE' AND "label" = 'Avance sur salaire';
UPDATE "PayrollRubric" SET "label" = 'Autres retenues (SIAF, Arulos…)', "updatedAt" = now() WHERE "code" = 'RET_DIV' AND "label" = 'Retenue diverse';

INSERT INTO "PayrollBase" ("id","code","name","rubricCodes","updatedAt") VALUES
  (gen_random_uuid(),'IND_FIN','Indemnités de fin de contrat (exonérées d''ITS jusqu''au plafond)',ARRAY['IND_CP_SOLDE','IND_LIC','IND_PREAVIS','RET_PREAVIS','IND_RETRAITE','IND_AUTRE'],now())
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "PayrollParameter" ("id","code","label","value","effectiveFrom","validated","notes") VALUES
  (gen_random_uuid(),'SEVERANCE_RATE_1','Indemnité de licenciement : % du brut moyen par an (5 premières années)',0.2,'2025-01-01',false,'Règle client'),
  (gen_random_uuid(),'SEVERANCE_RATE_2','Indemnité de licenciement : % du brut moyen par an (5 années suivantes)',0.3,'2025-01-01',false,'Règle client'),
  (gen_random_uuid(),'SEVERANCE_RATE_3','Indemnité de licenciement : % du brut moyen par an (au-delà de 10 ans)',0.4,'2025-01-01',false,'Règle client'),
  (gen_random_uuid(),'SEVERANCE_CAP_MONTHS','Indemnité de licenciement : plafond (en mois de brut moyen)',12,'2025-01-01',false,'Règle client'),
  (gen_random_uuid(),'EXIT_TAX_EXEMPTION','Indemnités de fin de contrat : plafond exonéré d''ITS (DJF)',1500000,'2025-01-01',false,'Règle client : seul l''excédent est imposable'),
  (gen_random_uuid(),'MATERNITY_PAID_DAYS','Maternité : jours indemnisés à 50 % avant le passage à 0 %',98,'2025-01-01',false,'Règle client : 14 semaines à 50 %, puis 12 semaines à 0 %')
ON CONFLICT ("code","effectiveFrom") DO NOTHING;

-- holiday work « payé double »: the monthly salary already pays the hours once, the holiday line adds the second time
UPDATE "PayrollParameter" SET "value" = 1.0, "notes" = 'Règle client : travail des jours fériés payé double (salaire + 100 %)' WHERE "code" = 'OT_HOLIDAY_RATE' AND "value" = 2.0 AND "validated" = false;

INSERT INTO "AbsenceType" ("id","code","name","justified","paid","payrollRubricCode","indemnityRubricCode") VALUES
  (gen_random_uuid(),'MALADIE_0','Absence maladie 0 %',true,false,'ABS_NP',NULL),
  (gen_random_uuid(),'MATERNITE','Maternité (14 semaines à 50 %, puis 12 semaines à 0 %)',true,false,'ABS_NP','IND_MATERNITE'),
  (gen_random_uuid(),'MATERNITE_50','Absence maternité 50 %',true,false,'ABS_NP','IND_MATERNITE'),
  (gen_random_uuid(),'MATERNITE_0','Absence maternité 0 %',true,false,'ABS_NP',NULL)
ON CONFLICT ("code") DO NOTHING;

UPDATE "AbsenceType" SET "name" = 'Absence maladie 50 %' WHERE "code" = 'MALADIE_IND' AND "name" = 'Maladie indemnisée (retenue + indemnité)';
UPDATE "AbsenceType" SET "name" = 'Absence autorisée payée' WHERE "code" = 'ABS_JP' AND "name" = 'Absence justifiée payée';
UPDATE "AbsenceType" SET "name" = 'Absence autorisée non payée' WHERE "code" = 'ABS_JNP' AND "name" = 'Absence justifiée non payée';
UPDATE "AbsenceType" SET "name" = 'Mise à pied' WHERE "code" = 'MISE_A_PIED' AND "name" = 'Mise à pied disciplinaire';
UPDATE "AbsenceType" SET "paid" = false, "payrollRubricCode" = 'ABS_NP', "indemnityRubricCode" = 'IND_AT' WHERE "code" = 'AT' AND "paid" = true AND "payrollRubricCode" IS NULL;
-- sickness is now either 50 % or 0 %
UPDATE "AbsenceType" SET "active" = false WHERE "code" = 'MALADIE' AND "name" = 'Maladie (certificat)' AND "paid" = true;

-- maternity: 14 weeks at 50 % then 12 weeks at 0 % (26 weeks)
UPDATE "LeaveType" SET "annualDays" = 182 WHERE "code" = 'MAT' AND "annualDays" = 98;

UPDATE "Setting" SET "value" = '["DISMISSAL"]'::jsonb, "updatedAt" = now() WHERE "key" = 'departure.indemnityReasons' AND "value" = '["DISMISSAL", "RETIREMENT", "MUTUAL"]'::jsonb;
