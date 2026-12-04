-- =====================================================================
-- Cardio : disciplines et ergomètres dans la bibliothèque, objectifs
-- d'intervalle (temps, distance, calories, watts) et saisie du réalisé.
-- Les objectifs programmés sont rangés avec les séries (champs
-- « duration_sec », « distance_m », « calories », « watts » de set_plan),
-- sans changement de schéma pour le programme.
-- Sans danger si le script est lancé deux fois.
-- =====================================================================

-- Type de machine pour les ergomètres d'une salle
alter type public.equipment_kind add value if not exists 'ergometre' before 'autre';

-- Disciplines et ergomètres courants (Rameur et Vélo existent déjà)
insert into public.exercises (name, muscle_group, secondary_muscles, requires_equipment, description, created_by) values
  ('SkiErg', 'cardio', '{dos,triceps,abdominaux}', false, 'Ergomètre de ski de fond : tirage des deux bras vers le bas.', null),
  ('BikeErg', 'cardio', '{quadriceps,fessiers}', false, 'Vélo ergomètre à air.', null),
  ('Assault Bike', 'cardio', '{quadriceps,epaules}', false, 'Air bike : jambes et bras ensemble.', null),
  ('Echo Bike', 'cardio', '{quadriceps,epaules}', false, 'Air bike : jambes et bras ensemble.', null),
  ('Vélo elliptique', 'cardio', '{quadriceps,fessiers}', false, null, null),
  ('Tapis de course', 'cardio', '{quadriceps,mollets}', false, null, null),
  ('Course à pied', 'cardio', '{quadriceps,mollets}', false, 'En extérieur ou sur piste.', null),
  ('Marche inclinée', 'cardio', '{fessiers,mollets}', false, 'Sur tapis, pente forte.', null),
  ('Stepper', 'cardio', '{fessiers,quadriceps}', false, 'Escalier mécanique ou stepper.', null),
  ('Corde à sauter', 'cardio', '{mollets}', false, null, null),
  ('Natation', 'cardio', '{dos,epaules}', false, null, null)
on conflict do nothing;

-- Séance : objectifs de l'intervalle et réalisé (null hors cardio)
alter table public.session_sets
  add column if not exists target_duration_sec integer,
  add column if not exists target_distance_m integer,
  add column if not exists target_calories integer,
  add column if not exists target_watts integer,
  add column if not exists duration_sec integer,
  add column if not exists distance_m integer,
  add column if not exists calories integer,
  add column if not exists watts integer;

alter table public.session_sets drop constraint if exists session_sets_cardio_check;
alter table public.session_sets add constraint session_sets_cardio_check check (
  (target_duration_sec is null or target_duration_sec between 1 and 21600)
  and (duration_sec is null or duration_sec between 0 and 21600)
  and (target_distance_m is null or target_distance_m between 1 and 100000)
  and (distance_m is null or distance_m between 0 and 100000)
  and (target_calories is null or target_calories between 1 and 5000)
  and (calories is null or calories between 0 and 5000)
  and (target_watts is null or target_watts between 1 and 3000)
  and (watts is null or watts between 0 and 3000)
);
