-- =====================================================================
-- Programmation par blocs (périodisation).
--
--  · programs.start_date : date de début facultative, pour afficher la
--    semaine du calendrier de chaque semaine de programmation.
--  · program_blocks : les blocs (mésocycles) d'un programme, dans l'ordre :
--    nom, objectif, durée en semaines, séances prévues par semaine, notes.
--  · workouts.block_id + workouts.week : la séance appartient à la semaine N
--    d'un bloc ; position = sa place (colonne) dans la semaine.
--    Sans bloc (null), la séance fait partie du cycle classique, comme avant.
--
-- La prochaine séance suit l'ordre : séances hors bloc, puis bloc par bloc,
-- semaine par semaine, séance par séance. Un programme par blocs ne
-- recommence pas au début une fois terminé ; un cycle classique, si.
-- Sans danger si le script est lancé deux fois.
-- =====================================================================

alter table public.programs
  add column if not exists start_date date;

create table if not exists public.program_blocks (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  goal text not null default 'hypertrophie' check (goal in (
    'hypertrophie', 'force', 'puissance', 'endurance', 'affutage', 'decharge', 'preparation', 'technique', 'autre')),
  weeks integer not null default 4 check (weeks between 1 and 26),
  sessions_per_week integer not null default 3 check (sessions_per_week between 1 and 14),
  position integer not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  -- Pour que la séance et son bloc soient forcément du même programme
  unique (id, program_id)
);
create index if not exists program_blocks_program_idx on public.program_blocks (program_id, position);

alter table public.workouts
  add column if not exists block_id uuid,
  add column if not exists week integer;

alter table public.workouts drop constraint if exists workouts_block_fk;
alter table public.workouts add constraint workouts_block_fk
  foreign key (block_id, program_id) references public.program_blocks (id, program_id) on delete cascade;
alter table public.workouts drop constraint if exists workouts_block_week;
alter table public.workouts add constraint workouts_block_week
  check ((block_id is null) = (week is null) and (week is null or week between 1 and 26));
create index if not exists workouts_block_idx on public.workouts (block_id, week, position);

-- Droits : comme les séances du programme
alter table public.program_blocks enable row level security;
grant select, insert, update, delete on public.program_blocks to authenticated;
grant all on public.program_blocks to service_role;
revoke all on public.program_blocks from anon;

drop policy if exists program_blocks_read on public.program_blocks;
drop policy if exists program_blocks_write on public.program_blocks;
create policy program_blocks_read on public.program_blocks for select to authenticated
  using (public.can_read_program(program_id));
create policy program_blocks_write on public.program_blocks for all to authenticated
  using (public.can_write_program(program_id)) with check (public.can_write_program(program_id));

-- Prochaine séance conseillée
create or replace function public.next_workout(p_athlete uuid default auth.uid())
returns setof public.workouts
language sql stable security invoker set search_path = ''
as $$
  with program as (
    select p.id
    from public.programs p
    where p.athlete_id = p_athlete and p.is_active
    order by p.updated_at desc
    limit 1
  ),
  -- Le parcours : séances hors bonus, hors bloc d'abord, puis bloc, semaine, place
  ordered as (
    select w.id, w.block_id,
      row_number() over (order by b.position nulls first, b.created_at nulls first, w.week nulls first, w.position, w.created_at) as rn
    from public.workouts w
    left join public.program_blocks b on b.id = w.block_id
    where w.program_id = (select id from program) and not w.is_bonus
  ),
  -- Dernière séance du parcours terminée (les séances bonus sont ignorées)
  last_done as (
    select o.rn
    from public.sessions s
    join ordered o on o.id = s.workout_id
    where s.athlete_id = p_athlete and s.ended_at is not null
    order by s.ended_at desc
    limit 1
  ),
  target as (
    select case
      when (select rn from last_done) is null then 1
      when (select rn from last_done) < (select max(rn) from ordered) then (select rn from last_done) + 1
      -- Fin du parcours : un cycle classique recommence, une programmation par blocs s'arrête
      when exists (select 1 from ordered where block_id is not null) then null
      else 1
    end as rn
  )
  select w.*
  from public.workouts w
  where w.id = (select o.id from ordered o where o.rn = (select rn from target));
$$;
