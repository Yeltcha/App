-- Historique des charges séparé par marque de machine
--
-- La dernière performance préremplie, les stats et les courbes d'un exercice
-- sur machine se lisent par marque : une chest press Matrix et une chest press
-- Technogym ont chacune leur historique. La marque utilisée est celle des séries
-- (session_sets.machine_brand) ; la position ne sépare pas l'historique.
--
--   1. Une machine d'une seule marque : la marque est toujours enregistrée sur
--      ses séries (reprise des séries passées, puis déclencheur).
--   2. Vue exercise_progress : une ligne par exercice, par marque et par séance
--      (colonne machine_brand ajoutée à la fin).
--
-- Les séries passées d'une machine à plusieurs marques, faites sans choisir de
-- marque, restent sans marque : elles forment leur propre historique.
-- Sans danger si le script est lancé deux fois.

-- 1. Marque unique de la fiche recopiée sur les séries qui n'en ont pas
create or replace function public.session_set_default_brand()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.machine_brand is null then
    select e.brands[1] into new.machine_brand
    from public.exercises e
    where e.id = new.exercise_id and e.requires_equipment and cardinality(e.brands) = 1;
  end if;
  return new;
end;
$$;

drop trigger if exists session_sets_default_brand on public.session_sets;
create trigger session_sets_default_brand
  before insert or update of exercise_id, machine_brand on public.session_sets
  for each row execute function public.session_set_default_brand();

update public.session_sets ss
set machine_brand = e.brands[1]
from public.exercises e
where e.id = ss.exercise_id and ss.machine_brand is null
  and e.requires_equipment and cardinality(e.brands) = 1;

-- 2. Meilleure série par exercice, par marque et par séance, avec 1RM estimé (Epley)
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
  ss.machine_brand
from public.session_sets ss
join public.sessions s on s.id = ss.session_id
where ss.done and s.ended_at is not null
group by s.athlete_id, ss.exercise_id, ss.machine_brand, s.id, s.started_at;
