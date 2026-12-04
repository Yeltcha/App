-- =====================================================================
-- Blocs Force réutilisables : un bloc Force se crée dans son propre outil
-- (un exercice et son protocole séance par séance), puis s'ajoute dans
-- n'importe quelle séance d'un programme comme un exercice. À chaque fois
-- que l'athlète fait l'exercice, il passe à la séance suivante du bloc ;
-- un bloc peut boucler (retour à la séance 1, avec les charges en % du 1RM
-- recalculées sur le 1RM du moment) ou s'arrêter (la dernière séance se répète).
--
--  · force_blocks : le bloc (nom, exercice, boucle, séances en JSON)
--  · workout_exercises.force_block_id : un exercice de séance qui suit un bloc
--  · force_block_progress : prochaine séance du bloc pour chaque athlète
--  · session_sets.force_block_id / force_step : séance du bloc faite
--  · à la fin d'une séance, la progression avance (déclencheur)
--  · les blocs Force de l'ancien modèle (force_plans) sont convertis
--
-- Sans danger si le script est lancé deux fois.
-- =====================================================================

create table if not exists public.force_blocks (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  exercise_id uuid not null references public.exercises (id) on delete restrict,
  -- Après la dernière séance : retour à la séance 1 (sinon la dernière se répète)
  loops boolean not null default false,
  rest_sec integer not null default 180 check (rest_sec between 0 and 900),
  notes text,
  -- Séances du bloc, dans l'ordre : [{ "set_plan": [...], "notes": "…", "test_1rm": false }]
  steps jsonb not null default '[]'::jsonb
    check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) <= 60),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists force_blocks_exercise_idx on public.force_blocks (exercise_id);

alter table public.workout_exercises
  add column if not exists force_block_id uuid references public.force_blocks (id) on delete set null;
create index if not exists workout_exercises_force_block_idx on public.workout_exercises (force_block_id);

alter table public.session_sets
  add column if not exists force_block_id uuid references public.force_blocks (id) on delete set null,
  add column if not exists force_step integer check (force_step between 1 and 60);

create table if not exists public.force_block_progress (
  athlete_id uuid not null references public.profiles (id) on delete cascade,
  block_id uuid not null references public.force_blocks (id) on delete cascade,
  -- Prochaine séance du bloc (1 = la première)
  next_step integer not null default 1 check (next_step between 1 and 60),
  -- Tours terminés (bloc qui boucle)
  laps integer not null default 0 check (laps >= 0),
  updated_at timestamptz not null default now(),
  primary key (athlete_id, block_id)
);

-- ---------------------------------------------------------------------
-- Droits : les blocs sont une bibliothèque des coachs (comme les modèles de
-- programme) ; l'athlète lit ceux de son coach et les siens. La progression
-- se lit et se corrige par l'athlète et ses coachs.
-- ---------------------------------------------------------------------
alter table public.force_blocks enable row level security;
alter table public.force_block_progress enable row level security;

drop policy if exists force_blocks_read on public.force_blocks;
drop policy if exists force_blocks_write on public.force_blocks;
create policy force_blocks_read on public.force_blocks for select to authenticated
  using (public.is_coach() or created_by = auth.uid() or created_by = public.my_coach_id()
         or exists (select 1 from public.workout_exercises we where we.force_block_id = force_blocks.id
                    and public.can_read_program(public.workout_program(we.workout_id))));
create policy force_blocks_write on public.force_blocks for all to authenticated
  using (public.is_coach() or (public.is_autonomous() and created_by = auth.uid()))
  with check (public.is_coach() or (public.is_autonomous() and created_by = auth.uid()));

drop policy if exists force_block_progress_all on public.force_block_progress;
create policy force_block_progress_all on public.force_block_progress for all to authenticated
  using (athlete_id = auth.uid() or public.coaches(athlete_id))
  with check (athlete_id = auth.uid() or public.coaches(athlete_id));

-- ---------------------------------------------------------------------
-- Fin de séance : chaque bloc Force fait (au moins une série cochée) passe à
-- la séance suivante. Bloc qui boucle : après la dernière, retour à la 1re.
-- Bloc sans boucle : la dernière séance se répète.
-- ---------------------------------------------------------------------
create or replace function public.advance_force_blocks()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  total integer;
  is_loop boolean;
  next integer;
  lap integer;
begin
  if new.ended_at is null or old.ended_at is not null then
    return new;
  end if;
  for r in
    select s.force_block_id as block_id, max(s.force_step) as step
    from public.session_sets s
    where s.session_id = new.id and s.done and s.force_block_id is not null and s.force_step is not null
    group by s.force_block_id
  loop
    select jsonb_array_length(b.steps), b.loops into total, is_loop
    from public.force_blocks b where b.id = r.block_id;
    if total is null or total = 0 then
      continue;
    end if;
    lap := 0;
    if r.step >= total then
      if is_loop then
        next := 1;
        lap := 1;
      else
        next := total;
      end if;
    else
      next := r.step + 1;
    end if;
    insert into public.force_block_progress (athlete_id, block_id, next_step, laps, updated_at)
    values (new.athlete_id, r.block_id, next, lap, now())
    on conflict (athlete_id, block_id) do update
      set next_step = excluded.next_step,
          laps = public.force_block_progress.laps + excluded.laps,
          updated_at = now();
  end loop;
  return new;
end $$;

drop trigger if exists sessions_advance_force_blocks on public.sessions;
create trigger sessions_advance_force_blocks
  after update of ended_at on public.sessions
  for each row execute function public.advance_force_blocks();

-- ---------------------------------------------------------------------
-- Conversion de l'ancien modèle : chaque exercice Force qui a des séries
-- programmées par bloc (force_plans) devient un bloc Force, avec ses séances
-- dans l'ordre des blocs du programme. Les blocs du programme qui ne
-- servaient qu'à ce bloc Force (aucune séance dedans) sont ensuite retirés.
-- ---------------------------------------------------------------------
do $$
declare
  r record;
  new_id uuid;
begin
  if to_regclass('public.force_plans') is null then
    return;
  end if;
  for r in
    select we.id as we_id, we.exercise_id, we.rest_sec, w.program_id, p.created_by,
           e.name || ' · ' || p.name as block_name,
           jsonb_agg(jsonb_build_object('set_plan', fp.set_plan, 'notes', fp.notes, 'test_1rm', false)
                     order by pb.position, pb.created_at, fp.week) as steps
    from public.force_plans fp
    join public.workout_exercises we on we.id = fp.workout_exercise_id
    join public.workouts w on w.id = we.workout_id
    join public.programs p on p.id = w.program_id
    join public.exercises e on e.id = we.exercise_id
    join public.program_blocks pb on pb.id = fp.block_id
    where we.force_block_id is null and fp.week <= pb.weeks
    group by we.id, we.exercise_id, we.rest_sec, w.program_id, p.created_by, e.name, p.name
  loop
    insert into public.force_blocks (name, exercise_id, rest_sec, steps, created_by)
    values (left(r.block_name, 80), r.exercise_id, r.rest_sec, r.steps, r.created_by)
    returning id into new_id;
    update public.workout_exercises set force_block_id = new_id where id = r.we_id;
  end loop;
  -- Blocs de l'ancien bloc Force (convertis) : sans séance, ils ne servent plus
  delete from public.program_blocks pb
  where exists (select 1 from public.force_plans fp
                join public.workout_exercises we on we.id = fp.workout_exercise_id
                where fp.block_id = pb.id and we.force_block_id is not null)
    and not exists (select 1 from public.workouts w where w.block_id = pb.id);
end $$;
