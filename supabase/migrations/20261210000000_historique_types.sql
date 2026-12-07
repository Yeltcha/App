-- =====================================================================
-- Historique en calendrier : le type de chaque séance terminée, pour
-- filtrer l'historique (programme, bonus, libre, force, bodybuilding,
-- cardio, test 1RM).
-- Trois colonnes ajoutées à la fin de la vue session_summaries
-- (les colonnes existantes ne changent pas) :
--   is_bonus      séance bonus du programme
--   specialties   spécialités des séries faites (une série sans spécialité,
--                 en séance libre, compte comme du bodybuilding)
--   has_1rm_test  un 1RM a été validé pendant la séance
-- =====================================================================
create or replace view public.session_summaries
with (security_invoker = true) as
select
  s.id as session_id,
  s.athlete_id,
  s.workout_id,
  s.gym_id,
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
