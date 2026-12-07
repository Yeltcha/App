-- =====================================================================
-- Fiche exercice : on y attache directement des salles, des marques et des
-- types de machine. Ces choix servent à cocher d'un coup les machines qui
-- correspondent (exercise_equipment reste la seule source de vérité pour
-- savoir où un exercice est faisable) et à relier automatiquement les
-- machines ajoutées plus tard qui correspondent.
--   gym_ids            salles choisies (vide : toutes les salles)
--   equipment_brands   noms de marques choisies (vide : toutes les marques)
--   equipment_kinds    types de machine choisis (vide : tous les types)
-- Nouveaux types de machine : assise, debout, allongée.
-- =====================================================================
alter type public.equipment_kind add value if not exists 'machine_assise' after 'machine';
alter type public.equipment_kind add value if not exists 'machine_debout' after 'machine_assise';
alter type public.equipment_kind add value if not exists 'machine_allongee' after 'machine_debout';

alter table public.exercises
  add column gym_ids uuid[] not null default '{}',
  add column equipment_brands text[] not null default '{}',
  add column equipment_kinds public.equipment_kind[] not null default '{}';

-- Une salle supprimée disparaît des fiches exercices
create function public.forget_deleted_gym()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.exercises set gym_ids = array_remove(gym_ids, old.id) where old.id = any (gym_ids);
  return old;
end;
$$;

create trigger gyms_forget_in_exercises
after delete on public.gyms
for each row execute function public.forget_deleted_gym();

revoke execute on function public.forget_deleted_gym() from public, anon, authenticated;

-- La vue reprend les nouvelles colonnes (ajoutées à la fin)
create or replace view public.gym_exercises
with (security_invoker = true) as
select g.id as gym_id, e.*
from public.gyms g
cross join public.exercises e
where not e.requires_equipment
   or exists (
     select 1
     from public.exercise_equipment ee
     join public.equipment eq on eq.id = ee.equipment_id
     where ee.exercise_id = e.id and eq.gym_id = g.id
   );
