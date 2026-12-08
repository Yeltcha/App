-- =====================================================================
-- Plusieurs marques pour une même machine
-- Ex. les adducteurs : machine Matrix chez Basic-Fit, Technogym chez Fitness Park.
--   exercises.brands     marques de la machine (remplace exercises.brand)
--   exercise_gyms.brand  marque de la machine dans cette salle
-- Sans danger si le script est lancé deux fois.
-- =====================================================================

alter table public.exercises add column if not exists brands text[] not null default '{}';
alter table public.exercise_gyms add column if not exists brand text;
alter table public.exercise_gyms drop constraint if exists exercise_gyms_brand_check;
alter table public.exercise_gyms add constraint exercise_gyms_brand_check
  check (brand is null or length(trim(brand)) between 1 and 60);

-- Reprise de la marque unique : elle devient la marque de la machine dans chacune de ses salles
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'exercises' and column_name = 'brand') then
    execute $q$
      update public.exercises set brands = array[trim(brand)]
      where nullif(trim(brand), '') is not null and brands = '{}'
    $q$;
    execute $q$
      update public.exercise_gyms eg set brand = trim(e.brand)
      from public.exercises e
      where e.id = eg.exercise_id and eg.brand is null and nullif(trim(e.brand), '') is not null
    $q$;
    -- Les anciennes machines par salle (gardées en base) disent quelle marque était dans quelle salle :
    -- on retrouve les marques que la migration précédente avait dû réduire à une seule
    if to_regclass('public.exercise_equipment') is not null and to_regclass('public.equipment') is not null then
      update public.exercise_gyms eg set brand = old.brand
      from (
        select distinct on (ee.exercise_id, eq.gym_id) ee.exercise_id, eq.gym_id, trim(eq.brand) as brand
        from public.exercise_equipment ee
        join public.equipment eq on eq.id = ee.equipment_id
        where nullif(trim(eq.brand), '') is not null
        group by ee.exercise_id, eq.gym_id, trim(eq.brand)
        order by ee.exercise_id, eq.gym_id, count(*) desc, trim(eq.brand)
      ) old
      join public.exercises e on e.id = old.exercise_id and e.requires_equipment
      where eg.exercise_id = old.exercise_id and eg.gym_id = old.gym_id;
    end if;
    -- Marques de la machine : celle de la fiche, plus celles de ses salles
    update public.exercises e
    set brands = (
      select coalesce(array_agg(b order by lower(b)), '{}')
      from (
        select distinct on (lower(b)) b
        from unnest(e.brands || array(select eg.brand from public.exercise_gyms eg
                                     where eg.exercise_id = e.id and eg.brand is not null)) as b
        order by lower(b), b
      ) d
    )
    where e.requires_equipment;
  end if;
end;
$$;

-- La vue reprend e.* : on la recrée après le changement de colonnes
drop view if exists public.gym_exercises;
alter table public.exercises drop constraint if exists exercises_machine_or_material;
drop index if exists public.exercises_name_brand_key;
alter table public.exercises drop column if exists brand;

alter table public.exercises drop constraint if exists exercises_brands_check;
alter table public.exercises add constraint exercises_brands_check
  check (cardinality(brands) <= 20 and array_position(brands, null) is null);

-- Fiche cohérente : une machine n'a pas de matériel, un exercice sans machine n'a ni position, ni marque
alter table public.exercises add constraint exercises_machine_or_material check (
  (requires_equipment and material is null)
  or (not requires_equipment and machine_position is null and brands = '{}')
);

-- Un nom par exercice (les marques vivent maintenant sur la même fiche).
-- Si des doublons existent déjà, on les signale sans bloquer la migration.
do $$
declare
  dups text;
begin
  select string_agg(n, ', ' order by n) into dups
  from (select min(name) as n from public.exercises group by lower(name) having count(*) > 1) d;
  if dups is null then
    create unique index if not exists exercises_name_key on public.exercises (lower(name));
  else
    raise notice 'Exercices du même nom (à fusionner ou renommer à la main) : %', dups;
  end if;
end;
$$;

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
