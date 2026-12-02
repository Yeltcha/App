-- =====================================================================
-- Profils cumulables : un même compte peut être coach, athlète et
-- athlète autonome à la fois (l'app bascule entre « Coach » et « Athlète »).
--
--  · is_coach      : crée et modifie programmes, séances et exercices de la
--                    bibliothèque ; voit les séances et stats de SES athlètes
--                    (ceux dont il est le coach) et peut renseigner leurs 1RM
--                    et objectifs.
--  · is_athlete    : fait ses séances, voit ses stats, édite son profil,
--                    voit son coach.
--  · is_autonomous : athlète qui crée aussi sa propre programmation.
--  · is_admin      : gère les profils de tous les comptes (et les voit tous).
--
-- La colonne « role » est gardée telle quelle pour l'ancienne version de
-- l'app le temps de la mise à jour ; elle n'est plus utilisée ensuite.
-- Sans danger si le script est lancé deux fois.
-- =====================================================================

-- 1. Les profils
do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_coach') then
    alter table public.profiles
      add column is_admin boolean not null default false,
      add column is_coach boolean not null default false,
      add column is_athlete boolean not null default true,
      add column is_autonomous boolean not null default false;
    -- Reprise de l'existant : admin = admin + coach ; coach = coach ;
    -- athlète = athlète. Un coach qui a déjà des séances ou un programme
    -- à son nom garde aussi son profil athlète.
    update public.profiles p set
      is_admin = p.role = 'admin',
      is_coach = p.role in ('admin', 'coach'),
      is_athlete = p.role = 'athlete'
        or exists (select 1 from public.sessions s where s.athlete_id = p.id)
        or exists (select 1 from public.programs g where g.athlete_id = p.id);
  end if;
end $$;

alter table public.profiles drop constraint if exists profiles_admin_is_coach;
alter table public.profiles add constraint profiles_admin_is_coach check (not is_admin or is_coach);
alter table public.profiles drop constraint if exists profiles_autonomous_is_athlete;
alter table public.profiles add constraint profiles_autonomous_is_athlete check (not is_autonomous or is_athlete);
alter table public.profiles drop constraint if exists profiles_has_a_profile;
alter table public.profiles add constraint profiles_has_a_profile check (is_coach or is_athlete);

-- 2. Fonctions d'aide (SECURITY DEFINER : elles lisent profiles sans boucler sur sa RLS)
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select is_admin from public.profiles where id = auth.uid()), false) $$;

create or replace function public.is_coach()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select is_coach from public.profiles where id = auth.uid()), false) $$;

-- Ancien nom, gardé pour la fonction d'invitation : coach = staff
create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.is_coach() $$;

create or replace function public.is_autonomous()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select is_autonomous from public.profiles where id = auth.uid()), false) $$;

create or replace function public.my_coach_id()
returns uuid language sql stable security definer set search_path = ''
as $$ select coach_id from public.profiles where id = auth.uid() $$;

-- L'utilisateur connecté encadre-t-il cet athlète ? (son coach, lui-même s'il
-- est coach, ou un administrateur)
create or replace function public.coaches(p_athlete uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.is_admin()
      or (public.is_coach() and (
            p_athlete = auth.uid()
            or exists (select 1 from public.profiles where id = p_athlete and coach_id = auth.uid())))
$$;

-- Qui peut modifier un programme (et ses séances) : le coach de l'athlète
-- (ou n'importe quel coach pour un modèle), ou l'athlète autonome pour un
-- programme qu'il s'est créé lui-même.
create or replace function public.program_writable(p_athlete uuid, p_created_by uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (public.is_coach() and (p_athlete is null or public.coaches(p_athlete)))
      or (public.is_autonomous() and p_athlete = auth.uid() and p_created_by = auth.uid())
$$;

create or replace function public.program_readable(p_athlete uuid, p_created_by uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_athlete = auth.uid()
      or public.coaches(p_athlete)
      or (p_athlete is null and (public.is_coach() or p_created_by = auth.uid()))
$$;

create or replace function public.can_read_program(p_program uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.programs p where p.id = p_program and public.program_readable(p.athlete_id, p.created_by)) $$;

create or replace function public.can_write_program(p_program uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.programs p where p.id = p_program and public.program_writable(p.athlete_id, p.created_by)) $$;

create or replace function public.workout_program(p_workout uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select program_id from public.workouts where id = p_workout $$;

create or replace function public.session_athlete(p_session uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select athlete_id from public.sessions where id = p_session $$;

revoke execute on function public.is_coach(), public.is_autonomous(), public.my_coach_id(), public.coaches(uuid),
  public.program_writable(uuid, uuid), public.program_readable(uuid, uuid), public.can_read_program(uuid),
  public.can_write_program(uuid), public.workout_program(uuid), public.session_athlete(uuid) from public, anon;
grant execute on function public.is_coach(), public.is_autonomous(), public.my_coach_id(), public.coaches(uuid),
  public.program_writable(uuid, uuid), public.program_readable(uuid, uuid), public.can_read_program(uuid),
  public.can_write_program(uuid), public.workout_program(uuid), public.session_athlete(uuid) to authenticated;

-- 3. Nouveaux comptes : le tout premier est admin, coach et athlète ; les suivants athlètes
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare first boolean := not exists (select 1 from public.profiles);
begin
  insert into public.profiles (id, full_name, role, is_admin, is_coach, is_athlete)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    case when first then 'admin'::public.app_role else 'athlete'::public.app_role end,
    first, first, true
  );
  return new;
end;
$$;

-- 4. Seul un administrateur change les profils (ou le coach) d'un compte.
-- Il reste toujours au moins un administrateur.
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new; -- appel côté serveur (invitation)
  end if;
  if (new.is_admin, new.is_coach, new.is_athlete, new.is_autonomous, new.coach_id, new.role)
     is distinct from (old.is_admin, old.is_coach, old.is_athlete, old.is_autonomous, old.coach_id, old.role)
     and not public.is_admin() then
    raise exception 'Seul un administrateur peut modifier les profils d’un compte ou son coach';
  end if;
  if old.is_admin and not new.is_admin
     and not exists (select 1 from public.profiles where is_admin and id <> old.id) then
    raise exception 'Il faut garder au moins un administrateur';
  end if;
  return new;
end;
$$;

-- 5. Règles d'accès
-- Profils : le sien, ceux de ses athlètes, son coach ; l'admin voit tout
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.coaches(id)) or id = (select public.my_coach_id()));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.coaches(id)))
  with check (id = (select auth.uid()) or (select public.coaches(id)));
drop policy if exists profiles_delete on public.profiles;
create policy profiles_delete on public.profiles for delete to authenticated
  using ((select public.is_admin()) and id <> (select auth.uid()));

-- Bibliothèque : inchangée (lecture pour tous, écriture coach via is_staff)

-- Programmation
drop policy if exists programs_read on public.programs;
drop policy if exists programs_write on public.programs;
create policy programs_read on public.programs for select to authenticated
  using (public.program_readable(athlete_id, created_by));
create policy programs_write on public.programs for all to authenticated
  using (public.program_writable(athlete_id, created_by))
  with check (public.program_writable(athlete_id, created_by));

drop policy if exists workouts_read on public.workouts;
drop policy if exists workouts_write on public.workouts;
create policy workouts_read on public.workouts for select to authenticated
  using (public.can_read_program(program_id));
create policy workouts_write on public.workouts for all to authenticated
  using (public.can_write_program(program_id)) with check (public.can_write_program(program_id));

drop policy if exists workout_exercises_read on public.workout_exercises;
drop policy if exists workout_exercises_write on public.workout_exercises;
create policy workout_exercises_read on public.workout_exercises for select to authenticated
  using (public.can_read_program(public.workout_program(workout_id)));
create policy workout_exercises_write on public.workout_exercises for all to authenticated
  using (public.can_write_program(public.workout_program(workout_id)))
  with check (public.can_write_program(public.workout_program(workout_id)));

-- Séances : l'athlète gère les siennes ; son coach les consulte
drop policy if exists sessions_all on public.sessions;
drop policy if exists sessions_own on public.sessions;
drop policy if exists sessions_coach_read on public.sessions;
create policy sessions_own on public.sessions for all to authenticated
  using (athlete_id = (select auth.uid())) with check (athlete_id = (select auth.uid()));
create policy sessions_coach_read on public.sessions for select to authenticated
  using ((select public.coaches(athlete_id)));

drop policy if exists session_sets_all on public.session_sets;
drop policy if exists session_sets_own on public.session_sets;
drop policy if exists session_sets_coach_read on public.session_sets;
create policy session_sets_own on public.session_sets for all to authenticated
  using (public.session_athlete(session_id) = (select auth.uid()))
  with check (public.session_athlete(session_id) = (select auth.uid()));
create policy session_sets_coach_read on public.session_sets for select to authenticated
  using (public.coaches(public.session_athlete(session_id)));

drop policy if exists session_exercise_notes_all on public.session_exercise_notes;
drop policy if exists session_exercise_notes_own on public.session_exercise_notes;
drop policy if exists session_exercise_notes_coach_read on public.session_exercise_notes;
create policy session_exercise_notes_own on public.session_exercise_notes for all to authenticated
  using (public.session_athlete(session_id) = (select auth.uid()))
  with check (public.session_athlete(session_id) = (select auth.uid()));
create policy session_exercise_notes_coach_read on public.session_exercise_notes for select to authenticated
  using (public.coaches(public.session_athlete(session_id)));

-- Poids et favoris : l'athlète ; son coach consulte
drop policy if exists body_weights_all on public.body_weights;
drop policy if exists body_weights_own on public.body_weights;
drop policy if exists body_weights_coach_read on public.body_weights;
create policy body_weights_own on public.body_weights for all to authenticated
  using (athlete_id = (select auth.uid())) with check (athlete_id = (select auth.uid()));
create policy body_weights_coach_read on public.body_weights for select to authenticated
  using ((select public.coaches(athlete_id)));

drop policy if exists favorite_exercises_all on public.favorite_exercises;
drop policy if exists favorite_exercises_own on public.favorite_exercises;
drop policy if exists favorite_exercises_coach_read on public.favorite_exercises;
create policy favorite_exercises_own on public.favorite_exercises for all to authenticated
  using (athlete_id = (select auth.uid())) with check (athlete_id = (select auth.uid()));
create policy favorite_exercises_coach_read on public.favorite_exercises for select to authenticated
  using ((select public.coaches(athlete_id)));

-- 1RM et objectifs : l'athlète et son coach (utiles pour programmer au RPE)
drop policy if exists one_rep_maxes_all on public.one_rep_maxes;
create policy one_rep_maxes_all on public.one_rep_maxes for all to authenticated
  using (athlete_id = (select auth.uid()) or (select public.coaches(athlete_id)))
  with check (athlete_id = (select auth.uid()) or (select public.coaches(athlete_id)));

drop policy if exists goals_all on public.goals;
create policy goals_all on public.goals for all to authenticated
  using (athlete_id = (select auth.uid()) or (select public.coaches(athlete_id)))
  with check (athlete_id = (select auth.uid()) or (select public.coaches(athlete_id)));
