-- Fiche exercice sans salles, plusieurs positions par machine
--
-- La salle n'est plus utilisée par l'app : la marque suffit pour reconnaître
-- une machine. Une même fiche peut maintenant avoir plusieurs positions
-- (leg curl Technogym assis et allongé, par exemple).
--
--   exercises.positions  text[] parmi assis | debout | allonge (machines seulement)
--
-- Rien n'est supprimé côté salles : les tables gyms, exercise_gyms et les
-- colonnes gym_id des séances restent en base, simplement plus lues par l'app.
-- Seuls la vue gym_exercises et le déclencheur qui vidait les salles d'un
-- exercice sans machine disparaissent.

alter table public.exercises
  add column if not exists positions text[] not null default '{}';

-- Reprise de l'ancienne position unique (seulement au premier passage)
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'exercises' and column_name = 'machine_position'
  ) then
    update public.exercises
    set positions = array[machine_position]
    where machine_position is not null and positions = '{}';
  end if;
end;
$$;

-- La vue reprend e.* : elle bloquerait la suppression de la colonne
drop view if exists public.gym_exercises;
drop trigger if exists exercises_forget_gyms on public.exercises;
drop function if exists public.forget_gyms_without_machine();

alter table public.exercises drop constraint if exists exercises_machine_or_material;
alter table public.exercises drop constraint if exists exercises_machine_position_check;
alter table public.exercises drop column if exists machine_position;

alter table public.exercises drop constraint if exists exercises_positions_check;
alter table public.exercises add constraint exercises_positions_check
  check (positions <@ array['assis', 'debout', 'allonge']::text[]);

-- Fiche cohérente : une machine n'a pas de matériel, un exercice sans machine n'a ni position, ni marque
alter table public.exercises add constraint exercises_machine_or_material check (
  (requires_equipment and material is null)
  or (not requires_equipment and positions = '{}' and brands = '{}')
);
