-- =====================================================================
-- Tempo facultatif (comme le RPE) : « 3-1-X-0 » = descente, pause en bas,
-- montée, pause en haut, en secondes ; X = montée explosive.
-- Réglé par exercice dans le programme, recopié sur chaque série de la
-- séance, où l'athlète peut le modifier ou le retirer.
-- =====================================================================
alter table public.workout_exercises add column if not exists tempo text;
alter table public.session_sets add column if not exists tempo text;

alter table public.workout_exercises drop constraint if exists workout_exercises_tempo_check;
alter table public.workout_exercises add constraint workout_exercises_tempo_check
  check (tempo ~ '^([0-9]{1,2}|X)(-([0-9]{1,2}|X)){3}$');

alter table public.session_sets drop constraint if exists session_sets_tempo_check;
alter table public.session_sets add constraint session_sets_tempo_check
  check (tempo ~ '^([0-9]{1,2}|X)(-([0-9]{1,2}|X)){3}$');
