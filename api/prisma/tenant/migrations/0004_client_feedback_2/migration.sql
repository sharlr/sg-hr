-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "cnssCardNumber" TEXT,
ADD COLUMN     "drivingLicenseExpiry" DATE,
ADD COLUMN     "motherName" TEXT,
ADD COLUMN     "residencePermitExpiry" DATE,
ADD COLUMN     "residencePermitNumber" TEXT,
ADD COLUMN     "workPermitExpiry" DATE,
ADD COLUMN     "workPermitNumber" TEXT;

-- AlterTable
ALTER TABLE "Candidate" ADD COLUMN     "idNumber" TEXT,
ADD COLUMN     "jobSeekerNumber" TEXT,
ADD COLUMN     "maritalStatus" TEXT;

-- AlterTable
ALTER TABLE "Application" ADD COLUMN     "testDate" DATE,
ADD COLUMN     "testScore" INTEGER,
ADD COLUMN     "trainings" JSONB;

-- AlterTable
ALTER TABLE "StaffingRequirement" ALTER COLUMN "headcount" SET DATA TYPE DECIMAL(5,2);

-- CreateTable
CREATE TABLE "ChoiceItem" (
    "id" TEXT NOT NULL,
    "list" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ChoiceItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChoiceItem_list_value_key" ON "ChoiceItem"("list", "value");


-- Drop-down lists (editable in Administration › Listes de choix)
INSERT INTO "ChoiceItem" ("id", "list", "value", "sortOrder")
SELECT gen_random_uuid(), l, v, o FROM (VALUES
  ('EDUCATION', 'Sans diplôme', 1), ('EDUCATION', 'Primaire (CEP)', 2), ('EDUCATION', 'Collège (BEPC)', 3), ('EDUCATION', 'CAP / BEP', 4), ('EDUCATION', 'Baccalauréat', 5),
  ('EDUCATION', 'Bac+2 (BTS / DUT)', 6), ('EDUCATION', 'Licence (Bac+3)', 7), ('EDUCATION', 'Master (Bac+5)', 8), ('EDUCATION', 'Doctorat', 9),
  ('LANGUAGE', 'Français', 1), ('LANGUAGE', 'Arabe', 2), ('LANGUAGE', 'Somali', 3), ('LANGUAGE', 'Afar', 4), ('LANGUAGE', 'Anglais', 5), ('LANGUAGE', 'Amharique', 6),
  ('LICENCE', 'A', 1), ('LICENCE', 'B', 2), ('LICENCE', 'C', 3), ('LICENCE', 'D', 4), ('LICENCE', 'E', 5),
  ('SKILL', 'Gardiennage', 1), ('SKILL', 'Rondes / patrouilles', 2), ('SKILL', 'Contrôle d''accès', 3), ('SKILL', 'Vidéosurveillance', 4), ('SKILL', 'Sécurité incendie', 5),
  ('SKILL', 'Secourisme', 6), ('SKILL', 'Maître-chien', 7), ('SKILL', 'Port d''arme', 8), ('SKILL', 'Conduite', 9), ('SKILL', 'Accueil / réception', 10),
  ('SKILL', 'Informatique', 11), ('SKILL', 'Encadrement d''équipe', 12),
  ('NATIONALITY', 'Djiboutienne', 1), ('NATIONALITY', 'Éthiopienne', 2), ('NATIONALITY', 'Somalienne', 3), ('NATIONALITY', 'Érythréenne', 4), ('NATIONALITY', 'Yéménite', 5), ('NATIONALITY', 'Française', 6), ('NATIONALITY', 'Autre', 99)
) AS x(l, v, o)
ON CONFLICT DO NOTHING;

-- 8-hour shifts and the H24 7/7 rotation (2 mornings, 2 evenings, 2 nights, 1 rest — 3 full-time agents + 1 relief)
INSERT INTO "ShiftTemplate" ("id", "code", "name", "startTime", "endTime", "isNight") VALUES
  (gen_random_uuid(), 'M8', 'Matin 6h-14h', '06:00', '14:00', false),
  (gen_random_uuid(), 'S8', 'Soir 14h-22h', '14:00', '22:00', false),
  (gen_random_uuid(), 'N8', 'Nuit 22h-6h', '22:00', '06:00', true)
ON CONFLICT DO NOTHING;
INSERT INTO "RotationCycle" ("id", "code", "name", "pattern") VALUES
  (gen_random_uuid(), 'H24_8H', 'H24 7/7 — 2 matins, 2 soirs, 2 nuits, 1 repos (3,5 agents)', ARRAY['M8', 'M8', 'S8', 'S8', 'N8', 'N8', 'REST'])
ON CONFLICT DO NOTHING;
