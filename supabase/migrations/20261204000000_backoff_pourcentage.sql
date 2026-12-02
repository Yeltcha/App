-- =====================================================================
-- Back-off en % de la top set : dans le programme, une série back-off peut
-- indiquer le pourcentage de charge à retirer par rapport à la top set qui
-- la précède (champ « backoff_pct » des objets de workout_exercises.set_plan,
-- sans changement de schéma). En séance, ce pourcentage est recopié sur la
-- série pour recalculer sa charge à partir de la charge réelle de la top set.
-- =====================================================================
alter table public.session_sets add column if not exists backoff_pct numeric(4, 1);

alter table public.session_sets drop constraint if exists session_sets_backoff_pct_check;
alter table public.session_sets add constraint session_sets_backoff_pct_check
  check (backoff_pct is null or (backoff_pct > 0 and backoff_pct < 100));
