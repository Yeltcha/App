-- Drop sets à part dans le volume et les statistiques
--
-- Un drop set prolonge la série qu'il suit, sans repos : pour un pratiquant,
-- « 3 séries + 2 drops » reste 3 séries, pas 5. Les drops restent du travail
-- réel : ils comptent dans le volume (tonnage), mais leur part est exposée
-- à côté pour qu'on la voie.
--
--   session_summaries
--     sets_done       séries faites, hors drops (une série et ses drops = 1)
--     drop_sets_done  drops faits (nouvelle colonne)
--     volume_kg       volume total, drops compris (inchangé)
--     drop_volume_kg  part du volume faite en drops (nouvelle colonne)
--
--   exercise_progress
--     volume_kg, total_reps   inchangés (drops compris)
--     drop_volume_kg, drop_reps   part des drops (nouvelles colonnes)
--
-- Les nouvelles colonnes sont ajoutées à la fin : les vues gardent les mêmes
-- colonnes, dans le même ordre, et leurs droits.
-- Sans danger si le script est lancé deux fois.

-- 1. Résumé par séance terminée
create or replace view public.session_summaries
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
  count(ss.id) filter (where ss.done and ss.set_kind <> 'drop') as sets_done,
  coalesce(sum(ss.reps * ss.weight_kg) filter (where ss.done), 0)::numeric(10, 2) as volume_kg,
  coalesce((select w.is_bonus from public.workouts w where w.id = s.workout_id), false) as is_bonus,
  array(
    select distinct coalesce(x.specialty::text, 'bodybuilding')
    from public.session_sets x
    where x.session_id = s.id and x.done
    order by 1
  ) as specialties,
  exists (select 1 from public.one_rep_maxes m where m.session_id = s.id) as has_1rm_test,
  count(ss.id) filter (where ss.done and ss.set_kind = 'drop') as drop_sets_done,
  coalesce(sum(ss.reps * ss.weight_kg) filter (where ss.done and ss.set_kind = 'drop'), 0)::numeric(10, 2) as drop_volume_kg
from public.sessions s
left join public.session_sets ss on ss.session_id = s.id
where s.ended_at is not null
group by s.id;

-- 2. Meilleure série par exercice, par marque, par prise et par séance (hors drops),
--    volume et répétitions de tout ce qui a été fait, et la part des drops
create or replace view public.exercise_progress
with (security_invoker = true) as
select
  s.athlete_id,
  ss.exercise_id,
  s.id as session_id,
  s.started_at,
  coalesce(max(ss.weight_kg) filter (where ss.set_kind <> 'drop'), max(ss.weight_kg)) as top_weight_kg,
  max(case when ss.reps = 1 then ss.weight_kg
           else round(ss.weight_kg * (1 + ss.reps / 30.0), 1) end)
    filter (where ss.reps between 1 and 12 and ss.set_kind <> 'drop') as estimated_1rm_kg,
  sum(ss.reps * ss.weight_kg)::numeric(10, 2) as volume_kg,
  sum(ss.reps) as total_reps,
  ss.machine_brand,
  ss.grip,
  ss.grip_width,
  coalesce(sum(ss.reps * ss.weight_kg) filter (where ss.set_kind = 'drop'), 0)::numeric(10, 2) as drop_volume_kg,
  coalesce(sum(ss.reps) filter (where ss.set_kind = 'drop'), 0) as drop_reps
from public.session_sets ss
join public.sessions s on s.id = ss.session_id
where ss.done and s.ended_at is not null
group by s.athlete_id, ss.exercise_id, ss.machine_brand, ss.grip, ss.grip_width, s.id, s.started_at;
