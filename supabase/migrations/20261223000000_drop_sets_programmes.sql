-- Drop sets programmés par le coach
--
-- Le coach règle les drops dans la programmation, sur une série de travail :
-- nombre de drops, baisse de charge à chaque drop (en % ou en kg) et répétitions
-- (vide = jusqu'à l'échec). Ces réglages vivent dans le plan série par série
-- (champs drop_count, drop_pct, drop_kg, drop_reps des objets de
-- workout_exercises.set_plan, en JSON) : rien à changer pour la programmation.
--
-- Au démarrage de la séance, chaque drop devient une ligne de session_sets
-- (set_kind = 'drop', déjà accepté depuis le 28 novembre), qui garde sa baisse
-- pour suivre la charge réelle de la série qu'il prolonge :
--
--   drop_pct  baisse en % de la charge de la ligne précédente (0 à 100 exclus)
--   drop_kg   baisse en kg (un seul des deux ; aucun = drop ajouté à la main)
--
-- Historique : les drops comptent dans le volume et le total de répétitions,
-- mais plus dans la charge max ni le 1RM estimé de la vue exercise_progress
-- (une série allégée à beaucoup de répétitions pouvait gonfler le 1RM).
-- Les colonnes de la vue restent les mêmes, dans le même ordre.
-- Sans danger si le script est lancé deux fois.

-- 1. Baisse programmée d'un drop
alter table public.session_sets
  add column if not exists drop_pct numeric(4, 1),
  add column if not exists drop_kg numeric(5, 2);

alter table public.session_sets drop constraint if exists session_sets_drop_pct_check;
alter table public.session_sets add constraint session_sets_drop_pct_check
  check (drop_pct is null or (drop_pct > 0 and drop_pct < 100));
alter table public.session_sets drop constraint if exists session_sets_drop_kg_check;
alter table public.session_sets add constraint session_sets_drop_kg_check
  check (drop_kg is null or (drop_kg > 0 and drop_kg <= 500));

-- 2. Meilleure série par exercice, par marque, par prise et par séance, hors drop sets,
--    avec 1RM estimé (Epley) ; volume et répétitions comptent tout ce qui a été fait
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
  ss.grip_width
from public.session_sets ss
join public.sessions s on s.id = ss.session_id
where ss.done and s.ended_at is not null
group by s.athlete_id, ss.exercise_id, ss.machine_brand, ss.grip, ss.grip_width, s.id, s.started_at;
