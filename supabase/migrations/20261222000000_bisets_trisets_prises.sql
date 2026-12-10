-- Bisets, trisets et prises
--
-- Les bisets et trisets reprennent les supersets existants (exercices enchaînés
-- sans repos) : rien à changer en base pour eux. Cette migration ajoute la prise,
-- pour programmer par exemple un triset sur un même tirage vertical en pronation
-- largeur d'épaules, puis supination serrée, puis pronation large.
--
--   grip        sens de la prise : pronation | supination | neutre | mixte
--   grip_width  écartement des mains : serree | epaules | large
--
-- Tous deux facultatifs (null = non précisé), sur la programmation
-- (workout_exercises) et sur les séries faites (session_sets).
--
-- L'historique (dernière performance préremplie, stats, courbes) est séparé par
-- exercice, par marque et maintenant par prise : la vue exercise_progress gagne
-- les colonnes grip et grip_width (ajoutées à la fin). Les séries passées, sans
-- prise, gardent leur historique « prise non précisée ».
--
-- Changer d'exercice en séance remet la prise à zéro, comme la marque et la position.
-- Sans danger si le script est lancé deux fois.

-- 1. Programmation
alter table public.workout_exercises
  add column if not exists grip text,
  add column if not exists grip_width text;

alter table public.workout_exercises drop constraint if exists workout_exercises_grip_check;
alter table public.workout_exercises add constraint workout_exercises_grip_check
  check (grip is null or grip in ('pronation', 'supination', 'neutre', 'mixte'));
alter table public.workout_exercises drop constraint if exists workout_exercises_grip_width_check;
alter table public.workout_exercises add constraint workout_exercises_grip_width_check
  check (grip_width is null or grip_width in ('serree', 'epaules', 'large'));

-- 2. Séries faites
alter table public.session_sets
  add column if not exists grip text,
  add column if not exists grip_width text;

alter table public.session_sets drop constraint if exists session_sets_grip_check;
alter table public.session_sets add constraint session_sets_grip_check
  check (grip is null or grip in ('pronation', 'supination', 'neutre', 'mixte'));
alter table public.session_sets drop constraint if exists session_sets_grip_width_check;
alter table public.session_sets add constraint session_sets_grip_width_check
  check (grip_width is null or grip_width in ('serree', 'epaules', 'large'));

-- 3. Meilleure série par exercice, par marque, par prise et par séance, avec 1RM estimé (Epley)
create or replace view public.exercise_progress
with (security_invoker = true) as
select
  s.athlete_id,
  ss.exercise_id,
  s.id as session_id,
  s.started_at,
  max(ss.weight_kg) as top_weight_kg,
  max(case when ss.reps = 1 then ss.weight_kg
           else round(ss.weight_kg * (1 + ss.reps / 30.0), 1) end)
    filter (where ss.reps between 1 and 12) as estimated_1rm_kg,
  sum(ss.reps * ss.weight_kg)::numeric(10, 2) as volume_kg,
  sum(ss.reps) as total_reps,
  ss.machine_brand,
  ss.grip,
  ss.grip_width
from public.session_sets ss
join public.sessions s on s.id = ss.session_id
where ss.done and s.ended_at is not null
group by s.athlete_id, ss.exercise_id, ss.machine_brand, ss.grip, ss.grip_width, s.id, s.started_at;

-- 4. Changer d'exercice en séance : la prise de l'ancien exercice ne suit pas
create or replace function public.replace_session_exercise(p_session uuid, p_position integer, p_exercise uuid)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  target integer := p_position;
begin
  if not exists (select 1 from public.session_sets where session_id = p_session and exercise_position = p_position) then
    raise exception 'Exercice introuvable dans la séance';
  end if;

  if exists (select 1 from public.session_sets where session_id = p_session and exercise_position = p_position and done) then
    target := p_position + 1;
    update public.session_sets set exercise_position = exercise_position + 1
    where session_id = p_session and exercise_position > p_position;
    -- Commentaires : par des places négatives pour respecter la clé primaire
    update public.session_exercise_notes set exercise_position = -1 - exercise_position
    where session_id = p_session and exercise_position > p_position;
    update public.session_exercise_notes set exercise_position = -exercise_position
    where session_id = p_session and exercise_position < 0;
  end if;

  update public.session_sets
  set exercise_id = p_exercise,
      exercise_position = target,
      machine_position = null,
      machine_brand = null,
      grip = null,
      grip_width = null,
      force_block_id = null,
      force_step = null
  where session_id = p_session and exercise_position = p_position and not done;

  return target;
end;
$$;

revoke execute on function public.replace_session_exercise(uuid, integer, uuid) from public, anon;
grant execute on function public.replace_session_exercise(uuid, integer, uuid) to authenticated;
