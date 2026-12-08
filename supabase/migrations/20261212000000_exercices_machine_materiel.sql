-- =====================================================================
-- Refonte des exercices et des salles
--
-- Un exercice se décrit désormais d'un seul tenant, sur sa fiche :
--   nom → muscle principal → muscles annexes → machine ?
--     oui : position (assis, debout, allongé) → marque → salle(s)
--     non : matériel (poulie, haltères, kettlebell, barre olympique…), sans salle
--
--   requires_equipment  vrai = exercice sur machine (colonne existante)
--   machine_position    assis | debout | allonge (machines seulement)
--   brand               marque de la machine (machines seulement)
--   material            matériel (exercices sans machine seulement)
--   exercise_gyms       salles où se trouve la machine
--
-- Les salles se gèrent seules (nom, adresse), dans leur onglet.
-- Les anciennes machines par salle (equipment, gym_brands, exercise_equipment)
-- ne sont plus utilisées par l'application : elles servent ici à reprendre
-- les données, puis restent en base, intactes, le temps de vérifier.
-- Sans danger si le script est lancé deux fois.
-- =====================================================================

alter table public.exercises
  add column if not exists machine_position text,
  add column if not exists brand text,
  add column if not exists material text;

alter table public.exercises drop constraint if exists exercises_machine_position_check;
alter table public.exercises add constraint exercises_machine_position_check
  check (machine_position is null or machine_position in ('assis', 'debout', 'allonge'));
alter table public.exercises drop constraint if exists exercises_brand_check;
alter table public.exercises add constraint exercises_brand_check
  check (brand is null or length(trim(brand)) between 1 and 60);
alter table public.exercises drop constraint if exists exercises_material_check;
alter table public.exercises add constraint exercises_material_check
  check (material is null or material in (
    'poulie', 'halteres', 'kettlebell', 'barre_olympique', 'barre_z', 'trap_bar',
    'poids_du_corps', 'elastique', 'medecine_ball', 'sangles', 'autre'
  ));

create table if not exists public.exercise_gyms (
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  gym_id uuid not null references public.gyms (id) on delete cascade,
  primary key (exercise_id, gym_id)
);
create index if not exists exercise_gyms_gym_idx on public.exercise_gyms (gym_id);

alter table public.exercise_gyms enable row level security;
drop policy if exists exercise_gyms_read on public.exercise_gyms;
create policy exercise_gyms_read on public.exercise_gyms for select to authenticated using (true);
drop policy if exists exercise_gyms_write on public.exercise_gyms;
create policy exercise_gyms_write on public.exercise_gyms for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
grant select, insert, update, delete on public.exercise_gyms to authenticated;
grant all on public.exercise_gyms to service_role;

-- ---------------------------------------------------------------------
-- Reprise des données existantes (seulement les exercices pas encore repris)
-- ---------------------------------------------------------------------
do $$
declare
  multi text;
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'exercises' and column_name = 'equipment_kinds') then
    -- Machines et matériel déjà reliés à chaque exercice, avec la règle de la fiche (PR précédente)
    create temporary table ex_links on commit drop as
    select ee.exercise_id, eq.kind::text as kind, nullif(trim(eq.brand), '') as brand, eq.gym_id
    from public.exercise_equipment ee
    join public.equipment eq on eq.id = ee.equipment_id;

    create temporary table ex_rule on commit drop as
    select e.id as exercise_id, e.gym_ids, e.equipment_brands, e.equipment_kinds::text[] as kinds
    from public.exercises e;
  else
    create temporary table ex_links (exercise_id uuid, kind text, brand text, gym_id uuid) on commit drop;
    create temporary table ex_rule (exercise_id uuid, gym_ids uuid[], equipment_brands text[], kinds text[]) on commit drop;
  end if;

  create temporary table ex_todo on commit drop as
  select e.id, e.name, e.muscle_group::text as muscle, e.requires_equipment,
    -- Sur machine : une machine reliée, ou un type de machine choisi sur la fiche
    (exists (select 1 from ex_links l where l.exercise_id = e.id
             and l.kind in ('machine', 'machine_assise', 'machine_debout', 'machine_allongee', 'ergometre'))
     or exists (select 1 from ex_rule r where r.exercise_id = e.id
             and r.kinds && array['machine', 'machine_assise', 'machine_debout', 'machine_allongee', 'ergometre'])) as on_machine,
    -- Du matériel relié (poulie, barre…) sans machine
    (exists (select 1 from ex_links l where l.exercise_id = e.id
             and l.kind in ('poulie', 'barre', 'halteres', 'kettlebell', 'banc', 'rack'))
     or exists (select 1 from ex_rule r where r.exercise_id = e.id
             and r.kinds && array['poulie', 'barre', 'halteres', 'kettlebell', 'banc', 'rack'])) as on_material
  from public.exercises e
  where e.machine_position is null and e.brand is null and e.material is null
    and not exists (select 1 from public.exercise_gyms g where g.exercise_id = e.id);

  -- Machine ? Une machine reliée l'emporte ; sinon du matériel ou une poulie dans le nom → non ; sinon l'ancien réglage
  update ex_todo set requires_equipment = case
    when on_machine then true
    when on_material then false
    when name ~* 'poulie|câble|cable' then false
    else requires_equipment
  end;

  -- Exercices sur machine : position, marque (la plus fréquente) et salles des machines reliées
  update public.exercises e
  set requires_equipment = true,
      machine_position = (
        select case l.kind when 'machine_assise' then 'assis' when 'machine_debout' then 'debout' when 'machine_allongee' then 'allonge' end
        from ex_links l
        where l.exercise_id = e.id and l.kind in ('machine_assise', 'machine_debout', 'machine_allongee')
        group by l.kind order by count(*) desc, l.kind limit 1
      ),
      brand = coalesce(
        (select l.brand from ex_links l where l.exercise_id = e.id and l.brand is not null
           and l.kind in ('machine', 'machine_assise', 'machine_debout', 'machine_allongee', 'ergometre')
         group by l.brand order by count(*) desc, l.brand limit 1),
        (select l.brand from ex_links l where l.exercise_id = e.id and l.brand is not null
         group by l.brand order by count(*) desc, l.brand limit 1),
        (select nullif(trim(r.equipment_brands[1]), '') from ex_rule r where r.exercise_id = e.id)
      )
  from ex_todo t
  where t.id = e.id and t.requires_equipment;

  -- Position d'après le type choisi sur la fiche, à défaut d'une machine reliée
  update public.exercises e
  set machine_position = case
      when 'machine_assise' = any (r.kinds) then 'assis'
      when 'machine_debout' = any (r.kinds) then 'debout'
      when 'machine_allongee' = any (r.kinds) then 'allonge'
    end
  from ex_todo t, ex_rule r
  where t.id = e.id and r.exercise_id = e.id and t.requires_equipment and e.machine_position is null;

  insert into public.exercise_gyms (exercise_id, gym_id)
  select distinct t.id, l.gym_id from ex_todo t join ex_links l on l.exercise_id = t.id where t.requires_equipment
  union
  select distinct t.id, g.gym_id from ex_todo t join ex_rule r on r.exercise_id = t.id
    cross join lateral unnest(r.gym_ids) as g(gym_id)
    where t.requires_equipment and exists (select 1 from public.gyms where id = g.gym_id)
  on conflict do nothing;

  -- Exercices sans machine : matériel relié, sinon d'après le nom
  update public.exercises e
  set requires_equipment = false,
      machine_position = null,
      brand = null,
      material = coalesce(
        (select case l.kind when 'poulie' then 'poulie' when 'halteres' then 'halteres' when 'kettlebell' then 'kettlebell'
                            when 'barre' then 'barre_olympique' when 'rack' then 'barre_olympique' end
         from ex_links l where l.exercise_id = e.id and l.kind in ('poulie', 'halteres', 'kettlebell', 'barre', 'rack')
         group by l.kind order by count(*) desc, l.kind limit 1),
        (select case when 'poulie' = any (r.kinds) then 'poulie' when 'halteres' = any (r.kinds) then 'halteres'
                     when 'kettlebell' = any (r.kinds) then 'kettlebell' when 'barre' = any (r.kinds) then 'barre_olympique'
                     when 'rack' = any (r.kinds) then 'barre_olympique' end
         from ex_rule r where r.exercise_id = e.id),
        case
          when t.name ~* 'poulie|câble|cable|face pull' then 'poulie'
          when t.name ~* 'kettlebell' then 'kettlebell'
          when t.name ~* 'barre au front|barre z|barre ez|curl pupitre' then 'barre_z'
          when t.name ~* 'trap bar|barre hexagonale' then 'trap_bar'
          when t.name ~* 'haltère|haltere|élévations? latérales?|curl marteau|curl incliné' then 'halteres'
          when t.name ~* '\mbarre\M|soulevé de terre|squat avant|hip thrust' then 'barre_olympique'
          when t.name ~* 'élastique|elastique' then 'elastique'
          when t.name ~* 'trx|sangle' then 'sangles'
          when t.name ~* 'médecine|medecine|slam ball|wall ball' then 'medecine_ball'
          when t.name ~* 'traction|dips|pompe|gainage|planche|relevé de jambes|crunch|burpee|corde à sauter|course à pied|natation' then 'poids_du_corps'
          when t.muscle = 'cardio' then 'autre'
        end
      )
  from ex_todo t
  where t.id = e.id and not t.requires_equipment;

  -- Exercices dont les machines reliées avaient plusieurs marques : une seule est gardée
  select string_agg(format('%s (%s)', e.name, b.brands), ', ' order by e.name) into multi
  from public.exercises e
  join (select exercise_id, string_agg(distinct brand, ', ') as brands, count(distinct brand) as n
        from ex_links where brand is not null group by exercise_id) b on b.exercise_id = e.id
  where b.n > 1 and e.requires_equipment;
  if multi is not null then
    raise notice 'Exercices sur machines de plusieurs marques, marque la plus fréquente gardée : %', multi;
  end if;
end;
$$;

-- Fiche cohérente : une machine n'a pas de matériel, un exercice sans machine n'a ni position, ni marque
alter table public.exercises drop constraint if exists exercises_machine_or_material;
alter table public.exercises add constraint exercises_machine_or_material check (
  (requires_equipment and material is null)
  or (not requires_equipment and machine_position is null and brand is null)
);

-- Un exercice qui n'est plus sur machine perd ses salles
create or replace function public.forget_gyms_without_machine()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.exercise_gyms where exercise_id = new.id;
  return new;
end;
$$;

drop trigger if exists exercises_forget_gyms on public.exercises;
create trigger exercises_forget_gyms
after update of requires_equipment on public.exercises
for each row when (not new.requires_equipment)
execute function public.forget_gyms_without_machine();

revoke execute on function public.forget_gyms_without_machine() from public, anon, authenticated;

-- Même nom permis pour deux marques (presse Technogym, presse Hammer Strength)
drop index if exists public.exercises_name_key;
create unique index if not exists exercises_name_brand_key on public.exercises (lower(name), lower(coalesce(brand, '')));

-- Fin des règles de la fiche (salles, marques, types de machine) : remplacées par la fiche ci-dessus
drop view if exists public.gym_exercises;
drop trigger if exists gyms_forget_in_exercises on public.gyms;
drop function if exists public.forget_deleted_gym();
alter table public.exercises
  drop column if exists gym_ids,
  drop column if exists equipment_brands,
  drop column if exists equipment_kinds;

-- Exercices disponibles par salle : sans machine partout, sur machine dans ses salles
create view public.gym_exercises
with (security_invoker = true) as
select g.id as gym_id, e.*
from public.gyms g
cross join public.exercises e
where not e.requires_equipment
   or exists (select 1 from public.exercise_gyms eg where eg.exercise_id = e.id and eg.gym_id = g.id);

grant select on public.gym_exercises to authenticated;
grant all on public.gym_exercises to service_role;
