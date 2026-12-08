-- =====================================================================
-- Suppression des vestiges des salles et des machines par salle
--
-- Depuis les migrations 20261212 à 20261214, l'app décrit chaque exercice
-- sur sa fiche (machine ou matériel, positions, marques) et ne lit plus
-- les salles ni les anciennes machines. Ces objets restaient en base
-- « le temps de vérifier » ; ils sont supprimés ici :
--   · tables gyms, gym_brands, equipment, exercise_equipment, exercise_gyms
--   · colonnes workouts.gym_id, sessions.gym_id,
--     workout_exercises.equipment_id, session_sets.equipment_id
--   · fonctions sync_equipment_brand, propagate_brand_name, type equipment_kind
--   · ancien modèle Bloc Force : table force_plans (convertie en force_blocks
--     par la migration 20261207) et fonction force_plans_same_program
--
-- profiles.role (et current_role_name) reste en place pour l'instant.
-- Sans danger si le script est lancé deux fois.
-- =====================================================================

-- La vue des séances terminées expose gym_id : on la recrée sans
drop view if exists public.session_summaries;
create view public.session_summaries
with (security_invoker = true) as
select
  s.id as session_id,
  s.athlete_id,
  s.workout_id,
  s.name,
  s.started_at,
  s.ended_at,
  s.rpe,
  extract(epoch from (s.ended_at - s.started_at))::integer as duration_sec,
  count(ss.id) filter (where ss.done) as sets_done,
  coalesce(sum(ss.reps * ss.weight_kg) filter (where ss.done), 0)::numeric(10, 2) as volume_kg,
  coalesce((select w.is_bonus from public.workouts w where w.id = s.workout_id), false) as is_bonus,
  array(
    select distinct coalesce(x.specialty::text, 'bodybuilding')
    from public.session_sets x
    where x.session_id = s.id and x.done
    order by 1
  ) as specialties,
  exists (select 1 from public.one_rep_maxes m where m.session_id = s.id) as has_1rm_test
from public.sessions s
left join public.session_sets ss on ss.session_id = s.id
where s.ended_at is not null
group by s.id;

revoke all on public.session_summaries from anon;
grant select on public.session_summaries to authenticated;
grant all on public.session_summaries to service_role;

-- Colonnes qui pointaient vers les salles et les machines
alter table public.workouts drop column if exists gym_id;
alter table public.sessions drop column if exists gym_id;
alter table public.workout_exercises drop column if exists equipment_id;
alter table public.session_sets drop column if exists equipment_id;

-- Salles et machines (leurs règles RLS et déclencheurs partent avec elles)
drop table if exists public.exercise_gyms;
drop table if exists public.exercise_equipment;
drop table if exists public.equipment;
drop table if exists public.gym_brands;
drop table if exists public.gyms;
drop function if exists public.sync_equipment_brand();
drop function if exists public.propagate_brand_name();
drop type if exists public.equipment_kind;

-- Ancien modèle Bloc Force
drop table if exists public.force_plans;
drop function if exists public.force_plans_same_program();
