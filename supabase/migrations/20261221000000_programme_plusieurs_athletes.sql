-- =====================================================================
-- Un programme peut être attribué à plusieurs athlètes.
--
-- Les attributions passent dans une table de liaison program_athletes
-- (programme, athlète). Un programme sans athlète reste un modèle.
-- La colonne programs.athlete_id n'est plus lue par l'app ni par les
-- règles d'accès : elle est gardée pour que l'ancienne version de l'app
-- continue de fonctionner le temps du déploiement, et sera retirée par
-- une prochaine migration.
-- Sans danger si le script est lancé deux fois.
-- =====================================================================

-- 1. La table de liaison, reprise des attributions existantes
create table if not exists public.program_athletes (
  program_id uuid not null references public.programs (id) on delete cascade,
  athlete_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (program_id, athlete_id)
);
create index if not exists program_athletes_athlete_idx on public.program_athletes (athlete_id);

insert into public.program_athletes (program_id, athlete_id)
select id, athlete_id from public.programs where athlete_id is not null
on conflict do nothing;

comment on column public.programs.athlete_id is 'Obsolète : remplacée par program_athletes, retirée prochainement';

-- 2. Les règles des programmes reposaient sur des fonctions (athlète,
-- créateur) : on les retire avant de les remplacer
drop policy if exists programs_read on public.programs;
drop policy if exists programs_write on public.programs;
drop policy if exists programs_insert on public.programs;
drop policy if exists programs_update on public.programs;
drop policy if exists programs_delete on public.programs;
drop function if exists public.program_readable(uuid, uuid);
drop function if exists public.program_writable(uuid, uuid);

-- Qui lit et qui modifie un programme, d'après ses athlètes.
-- Les fonctions prennent l'id et le créateur en paramètres (et non une
-- relecture de la ligne) pour fonctionner aussi sur une ligne qu'on vient
-- d'insérer.
--  · lecture : un de ses athlètes, le coach d'un de ses athlètes ; pour
--    un modèle (aucun athlète), tout coach et son créateur
--  · écriture : un coach, si c'est un modèle ou s'il encadre au moins un
--    de ses athlètes ; l'athlète autonome pour un programme qu'il s'est
--    créé et qui n'est attribué qu'à lui
create or replace function public.program_readable(p_program uuid, p_created_by uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.program_athletes a
                 where a.program_id = p_program
                   and (a.athlete_id = auth.uid() or public.coaches(a.athlete_id)))
      or (not exists (select 1 from public.program_athletes a where a.program_id = p_program)
          and (public.is_coach() or p_created_by = auth.uid()))
$$;

create or replace function public.program_writable(p_program uuid, p_created_by uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (public.is_coach() and (
            not exists (select 1 from public.program_athletes a where a.program_id = p_program)
            or exists (select 1 from public.program_athletes a
                       where a.program_id = p_program and public.coaches(a.athlete_id))))
      or (public.is_autonomous() and p_created_by = auth.uid()
          and not exists (select 1 from public.program_athletes a
                          where a.program_id = p_program and a.athlete_id <> auth.uid()))
$$;

create or replace function public.can_read_program(p_program uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.programs p where p.id = p_program and public.program_readable(p.id, p.created_by)) $$;

create or replace function public.can_write_program(p_program uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.programs p where p.id = p_program and public.program_writable(p.id, p.created_by)) $$;

revoke execute on function public.program_readable(uuid, uuid), public.program_writable(uuid, uuid) from public, anon;
grant execute on function public.program_readable(uuid, uuid), public.program_writable(uuid, uuid) to authenticated;

-- 3. Règles d'accès des programmes. Création : un coach, ou un athlète
-- autonome pour lui-même (il s'attribue ensuite le programme).
create policy programs_read on public.programs for select to authenticated
  using (public.program_readable(id, created_by));
create policy programs_insert on public.programs for insert to authenticated
  with check (public.is_coach() or (public.is_autonomous() and created_by = (select auth.uid())));
create policy programs_update on public.programs for update to authenticated
  using (public.program_writable(id, created_by))
  with check (public.program_writable(id, created_by));
create policy programs_delete on public.programs for delete to authenticated
  using (public.program_writable(id, created_by));

-- 4. Règles d'accès des attributions : on voit les siennes et celles des
-- athlètes qu'on encadre ; on attribue un programme qu'on peut modifier, à
-- un athlète qu'on encadre (ou à soi-même pour un athlète autonome)
alter table public.program_athletes enable row level security;
drop policy if exists program_athletes_read on public.program_athletes;
drop policy if exists program_athletes_insert on public.program_athletes;
drop policy if exists program_athletes_delete on public.program_athletes;
create policy program_athletes_read on public.program_athletes for select to authenticated
  using (athlete_id = (select auth.uid()) or public.coaches(athlete_id));
create policy program_athletes_insert on public.program_athletes for insert to authenticated
  with check (public.can_write_program(program_id)
              and (public.coaches(athlete_id) or (athlete_id = (select auth.uid()) and public.is_autonomous())));
create policy program_athletes_delete on public.program_athletes for delete to authenticated
  using (public.can_write_program(program_id)
         and (public.coaches(athlete_id) or (athlete_id = (select auth.uid()) and public.is_autonomous())));
grant select, insert, delete on public.program_athletes to authenticated;
grant all on public.program_athletes to service_role;

-- 5. Prochaine séance conseillée : le programme actif le plus récent parmi
-- ceux attribués à l'athlète
create or replace function public.next_workout(p_athlete uuid default auth.uid())
returns setof public.workouts
language sql stable security invoker set search_path = ''
as $$
  with program as (
    select p.id
    from public.programs p
    join public.program_athletes a on a.program_id = p.id
    where a.athlete_id = p_athlete and p.is_active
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
