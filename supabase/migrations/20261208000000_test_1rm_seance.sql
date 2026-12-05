-- Test 1RM validé en séance (séance « Test 1RM » d'un bloc Force)
-- created_at : départage deux 1RM saisis le même jour (le plus récent fait foi,
-- par exemple une correction du coach après le test de l'athlète).
-- session_id : séance où le 1RM a été validé ; un seul 1RM par exercice et par séance.

alter table public.one_rep_maxes
  add column if not exists created_at timestamptz not null default clock_timestamp(),
  add column if not exists session_id uuid references public.sessions (id) on delete set null;

create unique index if not exists one_rep_maxes_session_exercise_idx
  on public.one_rep_maxes (session_id, exercise_id) where session_id is not null;

drop index if exists public.one_rep_maxes_athlete_idx;
create index if not exists one_rep_maxes_athlete_idx
  on public.one_rep_maxes (athlete_id, exercise_id, tested_on desc, created_at desc);
