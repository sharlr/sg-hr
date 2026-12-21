-- DropForeignKey
ALTER TABLE "TrainingAttendance" DROP CONSTRAINT "TrainingAttendance_employeeId_fkey";

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "paymentMethod" TEXT,
ADD COLUMN     "seniorityDate" DATE;

-- AlterTable
ALTER TABLE "Candidate" ADD COLUMN     "domains" TEXT;

-- AlterTable
ALTER TABLE "ShiftSwap" ADD COLUMN     "toAssignmentId" TEXT;

-- AlterTable
ALTER TABLE "TrainingSession" ADD COLUMN     "kind" TEXT,
ADD COLUMN     "trainer" TEXT;

-- AlterTable
ALTER TABLE "TrainingAttendance" ADD COLUMN     "candidateId" TEXT,
ALTER COLUMN "employeeId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "TrainingAttendance_sessionId_candidateId_key" ON "TrainingAttendance"("sessionId", "candidateId");

-- AddForeignKey
ALTER TABLE "TrainingAttendance" ADD CONSTRAINT "TrainingAttendance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingAttendance" ADD CONSTRAINT "TrainingAttendance_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Skill domains (client list, editable in Administration › Listes de choix)
INSERT INTO "ChoiceItem" ("id", "list", "value", "sortOrder")
SELECT gen_random_uuid(), 'DOMAIN', v, o FROM (VALUES
  ('Administratif', 1), ('Commercial', 2), ('Comptabilité & Finance', 3), ('Informatique & Digital', 4), ('Juridique', 5), ('Ressources Humaines', 6), ('Communication & Marketing', 7),
  ('Transport & Logistique', 8), ('BTP', 9), ('Technique Mécanique & Ingénierie', 10), ('Hôtellerie Restauration & Tourisme', 11), ('Environnement et Développement Durable', 12), ('Qualité & Hygiène', 13),
  ('Education & Formation', 14), ('Industrie & Production', 15), ('Banque & Assurance', 16), ('Sécurité & Défense', 17), ('Santé & Social', 18), ('Agriculture & Pêche', 19), ('Sport & Loisirs', 20), ('Autre', 99)
) AS x(v, o)
ON CONFLICT DO NOTHING;
