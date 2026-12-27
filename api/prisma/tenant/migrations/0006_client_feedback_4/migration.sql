-- AlterTable
ALTER TABLE "TrainingSession" ADD COLUMN     "nature" TEXT,
ADD COLUMN     "mode" TEXT,
ADD COLUMN     "durationHours" DECIMAL(6,1);

-- Training natures (editable in Administration › Listes de choix)
INSERT INTO "ChoiceItem" ("id", "list", "value", "sortOrder")
SELECT gen_random_uuid(), 'TRAINING_NATURE', v, o FROM (VALUES
  ('Formation initiale', 1), ('Formation continue', 2), ('Recyclage', 3), ('Habilitation', 4), ('Sensibilisation', 5)
) AS x(v, o)
ON CONFLICT DO NOTHING;

-- Hours worked on public holidays are kept apart from overtime
UPDATE "PayrollRubric" SET "label" = 'Heures travaillées jour férié' WHERE "code" = 'HS_FERIE' AND "label" = 'Heures supplémentaires jour férié';
UPDATE "PayrollParameter" SET "label" = 'Majoration heures jour férié' WHERE "code" = 'OT_HOLIDAY_RATE' AND "label" = 'Majoration HS jour férié';
