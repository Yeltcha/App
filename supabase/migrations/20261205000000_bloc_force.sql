-- =====================================================================
-- Bloc Force : dans un programme à séances fixes (cycle qui se répète),
-- les exercices étiquetés « Force » reçoivent un plan semaine par semaine
-- sur les blocs du programme. En séance, le plan de la semaine en cours
-- remplace le réglage de base de l'exercice ; hors bloc, le réglage de base
-- s'applique. Les séances des programmes par blocs existants ne changent pas.
-- Le % du 1RM est rangé avec les séries (champ « pct_1rm » de set_plan),
-- sans changement de schéma.
-- Sans danger si le script est lancé deux fois.
-- =====================================================================

create table if not exists public.force_plans (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null,
  block_id uuid not null,
  workout_exercise_id uuid not null references public.workout_exercises (id) on delete cascade,
  -- Semaine dans le bloc (1 à N)
  week integer not null check (week between 1 and 26),
  set_plan jsonb not null
    check (jsonb_typeof(set_plan) = 'array' and jsonb_array_length(set_plan) between 1 and 20),
  -- Consignes propres à cette semaine (sinon celles de l'exercice)
  notes text,
  created_at timestamptz not null default now(),
  foreign key (block_id, program_id) references public.program_blocks (id, program_id) on delete cascade,
  unique (block_id, workout_exercise_id, week)
);
create index if not exists force_plans_program_idx on public.force_plans (program_id);
create index if not exists force_plans_exercise_idx on public.force_plans (workout_exercise_id);

-- L'exercice doit appartenir au même programme que le bloc
create or replace function public.force_plans_same_program()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if (select w.program_id from public.workout_exercises we join public.workouts w on w.id = we.workout_id
      where we.id = new.workout_exercise_id) is distinct from new.program_id then
    raise exception 'L''exercice et le bloc doivent être du même programme' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function public.force_plans_same_program() from public, anon;

drop trigger if exists force_plans_same_program on public.force_plans;
create trigger force_plans_same_program before insert or update on public.force_plans
  for each row execute function public.force_plans_same_program();

-- Droits : comme les séances du programme
alter table public.force_plans enable row level security;
grant select, insert, update, delete on public.force_plans to authenticated;
grant all on public.force_plans to service_role;
revoke all on public.force_plans from anon;

drop policy if exists force_plans_read on public.force_plans;
drop policy if exists force_plans_write on public.force_plans;
create policy force_plans_read on public.force_plans for select to authenticated
  using (public.can_read_program(program_id));
create policy force_plans_write on public.force_plans for all to authenticated
  using (public.can_write_program(program_id)) with check (public.can_write_program(program_id));
