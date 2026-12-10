-- Position et marque par défaut d'un exercice sur machine, choisies par le coach
-- dans la programmation de la séance. En séance, elles sont présélectionnées
-- (recopiées sur les séries), et le menu Options permet toujours d'en changer.
--
--   workout_exercises.machine_position  assis | debout | allonge ; null = celle(s) de la fiche
--   workout_exercises.machine_brand     marque de la fiche ; null = celle(s) de la fiche
--
-- Sans danger si le script est lancé deux fois.

alter table public.workout_exercises
  add column if not exists machine_position text,
  add column if not exists machine_brand text;

alter table public.workout_exercises drop constraint if exists workout_exercises_machine_position_check;
alter table public.workout_exercises add constraint workout_exercises_machine_position_check
  check (machine_position is null or machine_position in ('assis', 'debout', 'allonge'));
alter table public.workout_exercises drop constraint if exists workout_exercises_machine_brand_check;
alter table public.workout_exercises add constraint workout_exercises_machine_brand_check
  check (machine_brand is null or length(trim(machine_brand)) between 1 and 60);
