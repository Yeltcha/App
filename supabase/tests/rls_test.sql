-- Tests des règles de sécurité.
-- Sur la base locale Supabase (npx supabase start) :
--   npm run test:db
-- Le script s'exécute dans une transaction annulée à la fin : aucune donnée n'est conservée.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@test', '{"full_name":"Admin"}'),
  ('00000000-0000-0000-0000-00000000000b', 'athlete1@test', '{"full_name":"Athlète 1"}'),
  ('00000000-0000-0000-0000-00000000000c', 'athlete2@test', '{"full_name":"Athlète 2"}'),
  ('00000000-0000-0000-0000-00000000000d', 'coach2@test', '{"full_name":"Coach 2"}'),
  ('00000000-0000-0000-0000-00000000000e', 'autonome@test', '{"full_name":"Autonome"}');

do $$ begin
  -- Le premier compte devient admin, coach et athlète (vérifiable seulement sur une base vide)
  if (select count(*) from public.profiles) = 5 then
    assert (select is_admin and is_coach and is_athlete from public.profiles where id = '00000000-0000-0000-0000-00000000000a'), 'premier compte = admin, coach et athlète';
  end if;
  assert (select is_athlete and not is_coach and not is_admin from public.profiles where id = '00000000-0000-0000-0000-00000000000b'), 'suivants = athlète';
end $$;
-- Profils (côté serveur) : A admin et coach de l'athlète 1 ; D coach de l'athlète 2 ; E autonome sans coach
update public.profiles set is_admin = true, is_coach = true, is_athlete = true where id = '00000000-0000-0000-0000-00000000000a';
update public.profiles set coach_id = '00000000-0000-0000-0000-00000000000a' where id = '00000000-0000-0000-0000-00000000000b';
update public.profiles set is_coach = true, is_athlete = false where id = '00000000-0000-0000-0000-00000000000d';
update public.profiles set coach_id = '00000000-0000-0000-0000-00000000000d' where id = '00000000-0000-0000-0000-00000000000c';
update public.profiles set is_autonomous = true where id = '00000000-0000-0000-0000-00000000000e';
do $$ begin
  begin
    update public.profiles set is_autonomous = true, is_athlete = false where id = '00000000-0000-0000-0000-00000000000b';
    assert false, 'un autonome doit être athlète';
  exception when check_violation then null;
  end;
end $$;

-- ----- En tant qu'admin -----
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.exercises (id, name, muscle_group, requires_equipment, material, positions, brands) values
  ('30000000-0000-0000-0000-000000000001', 'Test squat', 'quadriceps', false, 'barre_olympique', '{}', '{}'),
  ('30000000-0000-0000-0000-000000000002', 'Test presse', 'quadriceps', true, null, '{assis,allonge}', '{Technogym,Matrix}'),
  ('30000000-0000-0000-0000-000000000004', 'Test chest press', 'pectoraux', true, null, '{assis}', '{Matrix}');
insert into public.programs (id, name) values ('40000000-0000-0000-0000-000000000001', 'Force');
insert into public.program_athletes (program_id, athlete_id) values ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b');
insert into public.workouts (id, program_id, name, position) values
  ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'Jambes', 0),
  ('50000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000001', 'Haut du corps', 1);
-- Séance bonus : hors du cycle
insert into public.workouts (id, program_id, name, position, is_bonus) values
  ('50000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000001', 'Bras bonus', 2, true);
insert into public.workout_exercises (workout_id, exercise_id, position) values ('50000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 0);

-- Fiche exercice : machine (positions, marques) ou matériel, jamais les deux
do $$ begin
  begin
    insert into public.exercises (name, muscle_group, requires_equipment, material) values ('Test incohérent', 'dos', true, 'poulie');
    assert false, 'une machine n’a pas de matériel';
  exception when check_violation then null;
  end;
  begin
    insert into public.exercises (name, muscle_group, requires_equipment, brands) values ('Test incohérent', 'dos', false, '{Matrix}');
    assert false, 'un exercice sans machine n’a pas de marque';
  exception when check_violation then null;
  end;
  begin
    insert into public.exercises (name, muscle_group, requires_equipment, positions) values ('Test incohérent', 'dos', true, '{assis,couché}');
    assert false, 'position inconnue refusée';
  exception when check_violation then null;
  end;
  begin
    insert into public.exercises (name, muscle_group, requires_equipment, material, positions) values ('Test incohérent', 'dos', false, 'poulie', '{debout}');
    assert false, 'un exercice sans machine n’a pas de position';
  exception when check_violation then null;
  end;
  -- Un nom par exercice : les marques vivent sur la même fiche
  begin
    insert into public.exercises (name, muscle_group, requires_equipment, brands) values ('test presse', 'quadriceps', true, '{Hammer Strength}');
    assert false, 'même nom refusé';
  exception when unique_violation then null;
  end;
  -- Une machine peut devenir « sans machine » (positions et marques vidées)
  insert into public.exercises (id, name, muscle_group, requires_equipment, positions, brands) values
    ('30000000-0000-0000-0000-000000000003', 'Test leg curl', 'ischios', true, '{assis,allonge}', '{Technogym}');
  update public.exercises set requires_equipment = false, positions = '{}', brands = '{}', material = 'autre' where id = '30000000-0000-0000-0000-000000000003';
  delete from public.exercises where id = '30000000-0000-0000-0000-000000000003';
end $$;

-- ----- En tant qu'athlète 1 -----
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert (select count(*) from public.profiles) = 2, 'athlète voit son profil et celui de son coach';
  assert (select full_name from public.profiles where id = public.my_coach_id()) = 'Admin', 'athlète voit qui est son coach';
  assert (select count(*) from public.programs) = 1, 'athlète voit son programme';
  assert (select count(*) from public.workout_exercises) = 1, 'athlète voit les exercices de son programme';
  assert (select name from public.next_workout()) = 'Jambes', 'première séance suggérée';
end $$;

-- L'athlète ne peut pas modifier la bibliothèque
do $$ begin
  begin
    insert into public.exercises (name, muscle_group) values ('Triche', 'dos');
    assert false, 'insertion exercice aurait dû échouer';
  exception when insufficient_privilege then null;
  end;
end $$;

-- L'athlète ne peut pas se promouvoir
do $$ begin
  begin
    update public.profiles set is_coach = true where id = auth.uid();
    assert false, 'auto-promotion aurait dû échouer';
  exception when raise_exception then null;
  end;
end $$;

-- Un athlète non autonome ne crée pas de programme
do $$ begin
  begin
    insert into public.programs (name) values ('Perso');
    assert false, 'programme créé par un athlète non autonome';
  exception when insufficient_privilege then null;
  end;
end $$;

-- L'athlète enregistre une séance
insert into public.sessions (id, workout_id, name, started_at, ended_at, rpe)
values ('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'Jambes', now() - interval '70 minutes', now() - interval '5 minutes', 8);
insert into public.session_sets (session_id, exercise_id, set_number, reps, weight_kg, done) values
  ('60000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 1, 5, 100, true),
  ('60000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 2, 5, 105, true),
  ('60000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 3, 3, 110, false);
insert into public.body_weights (weight_kg) values (82.5);
insert into public.goals (exercise_id, target_1rm_kg) values ('30000000-0000-0000-0000-000000000001', 150);

do $$ begin
  assert (select duration_sec from public.session_summaries) = 3900, 'durée 65 min';
  assert (select volume_kg from public.session_summaries) = 1025, 'volume des séries faites';
  assert (select estimated_1rm_kg from public.exercise_progress) = 122.5, '1RM estimé Epley';
  assert (select name from public.next_workout()) = 'Haut du corps', 'séance suivante suggérée';
end $$;

-- Une séance bonus faite après ne fait pas avancer le cycle
insert into public.sessions (workout_id, name, started_at, ended_at)
values ('50000000-0000-0000-0000-000000000003', 'Bras bonus', now() - interval '4 minutes', now() - interval '1 minute');
do $$ begin
  assert (select name from public.next_workout()) = 'Haut du corps', 'la séance bonus ne compte pas dans le cycle';
  assert (select count(*) from public.next_workout() where is_bonus) = 0, 'une séance bonus n’est jamais suggérée';
end $$;

-- Pendant la séance : drop set, ordre des exercices, commentaire
insert into public.session_sets (session_id, exercise_id, exercise_position, set_number, reps, weight_kg, set_kind) values
  ('60000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 1, 1, 10, 50, 'normal'),
  ('60000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 1, 2, 10, 40, 'drop');
insert into public.session_exercise_notes (session_id, exercise_position, note)
values ('60000000-0000-0000-0000-000000000001', 0, 'Genou un peu sensible');
select public.swap_session_exercises('60000000-0000-0000-0000-000000000001', 0, 1);
do $$ begin
  assert (select count(*) from public.session_sets where set_kind = 'drop') = 1, 'drop set enregistré';
  assert (select distinct exercise_position from public.session_sets
          where exercise_id = '30000000-0000-0000-0000-000000000002') = 0, 'exercice remonté en première place';
  assert (select distinct exercise_position from public.session_sets
          where exercise_id = '30000000-0000-0000-0000-000000000001') = 1, 'exercice descendu en deuxième place';
  assert (select exercise_position from public.session_exercise_notes) = 1, 'le commentaire suit son exercice';
end $$;
-- Back-off en % de la top set : réduction recopiée sur la série, entre 0 et 100 %
insert into public.session_sets (session_id, exercise_id, exercise_position, set_number, reps, weight_kg, set_kind, backoff_pct) values
  ('60000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 0, 3, 8, 45, 'backoff', 10);
do $$ begin
  assert (select backoff_pct from public.session_sets where set_kind = 'backoff') = 10, 'réduction du back-off enregistrée';
  begin
    update public.session_sets set backoff_pct = 120 where set_kind = 'backoff';
    raise exception 'réduction de 120 %% acceptée';
  exception when check_violation then null;
  end;
end $$;
delete from public.session_sets where set_kind = 'backoff';
-- Tempo facultatif : l'athlète le modifie ou le retire sur sa séance, format contrôlé
update public.session_sets set tempo = '3-1-X-0' where session_id = '60000000-0000-0000-0000-000000000001' and exercise_position = 0;
do $$ begin
  assert (select count(*) from public.session_sets where tempo = '3-1-X-0') = 2, 'tempo réglé sur les séries de l''exercice';
  begin
    update public.session_sets set tempo = 'lent' where session_id = '60000000-0000-0000-0000-000000000001';
    raise exception 'un tempo mal écrit aurait dû être refusé';
  exception when check_violation then null;
  end;
end $$;
update public.session_sets set tempo = null where session_id = '60000000-0000-0000-0000-000000000001';
-- Options d'un exercice en séance : position et marque choisies, remplacement d'exercice
insert into public.sessions (id, name, started_at) values ('60000000-0000-0000-0000-000000000009', 'Libre', now());
insert into public.session_sets (session_id, exercise_id, exercise_position, set_number, reps, weight_kg, done) values
  ('60000000-0000-0000-0000-000000000009', '30000000-0000-0000-0000-000000000002', 0, 1, 10, 100, false),
  ('60000000-0000-0000-0000-000000000009', '30000000-0000-0000-0000-000000000002', 0, 2, 10, 100, false),
  ('60000000-0000-0000-0000-000000000009', '30000000-0000-0000-0000-000000000001', 1, 1, 5, 80, true),
  ('60000000-0000-0000-0000-000000000009', '30000000-0000-0000-0000-000000000001', 1, 2, 5, 80, false),
  ('60000000-0000-0000-0000-000000000009', '30000000-0000-0000-0000-000000000002', 2, 1, 12, 60, false);
insert into public.session_exercise_notes (session_id, exercise_position, note) values
  ('60000000-0000-0000-0000-000000000009', 1, 'Squat lourd'),
  ('60000000-0000-0000-0000-000000000009', 2, 'Presse en finition');
update public.session_sets set machine_position = 'allonge', machine_brand = 'Technogym'
where session_id = '60000000-0000-0000-0000-000000000009' and exercise_position = 0;
do $$ declare p integer; begin
  begin
    update public.session_sets set machine_position = 'couché' where session_id = '60000000-0000-0000-0000-000000000009';
    raise exception 'une position inconnue aurait dû être refusée';
  exception when check_violation then null;
  end;
  -- Aucune série faite : tout l'exercice change, à la même place, sans la position ni la marque de l'ancien
  p := public.replace_session_exercise('60000000-0000-0000-0000-000000000009', 0, '30000000-0000-0000-0000-000000000001');
  assert p = 0, 'remplacé à la même place';
  assert (select count(*) from public.session_sets where session_id = '60000000-0000-0000-0000-000000000009'
          and exercise_position = 0 and exercise_id = '30000000-0000-0000-0000-000000000001' and machine_position is null and machine_brand is null) = 2,
    'les deux séries passent au nouvel exercice, sans position ni marque';
  -- Une série déjà faite : elle reste à l'ancien exercice, le reste passe juste après
  p := public.replace_session_exercise('60000000-0000-0000-0000-000000000009', 1, '30000000-0000-0000-0000-000000000002');
  assert p = 2, 'nouvel exercice juste après';
  assert (select count(*) from public.session_sets where session_id = '60000000-0000-0000-0000-000000000009'
          and exercise_position = 1 and exercise_id = '30000000-0000-0000-0000-000000000001' and done) = 1, 'la série faite reste à l’ancien exercice';
  assert (select count(*) from public.session_sets where session_id = '60000000-0000-0000-0000-000000000009'
          and exercise_position = 2 and exercise_id = '30000000-0000-0000-0000-000000000002' and not done) = 1, 'la série restante passe au nouvel exercice';
  assert (select count(*) from public.session_sets where session_id = '60000000-0000-0000-0000-000000000009' and exercise_position = 3) = 1, 'l’exercice suivant recule d’une place';
  assert (select note from public.session_exercise_notes where session_id = '60000000-0000-0000-0000-000000000009' and exercise_position = 1) = 'Squat lourd', 'le commentaire reste à l’ancien exercice';
  assert (select note from public.session_exercise_notes where session_id = '60000000-0000-0000-0000-000000000009' and exercise_position = 3) = 'Presse en finition', 'le commentaire suivant recule avec son exercice';
  begin
    perform public.replace_session_exercise('60000000-0000-0000-0000-000000000009', 9, '30000000-0000-0000-0000-000000000002');
    raise exception 'une place vide aurait dû être refusée';
  exception when raise_exception then
    if sqlerrm <> 'Exercice introuvable dans la séance' then raise; end if;
  end;
end $$;
delete from public.sessions where id = '60000000-0000-0000-0000-000000000009';
-- Historique par marque : une machine d'une seule marque l'enregistre toujours sur ses séries
insert into public.sessions (id, name, started_at) values ('60000000-0000-0000-0000-000000000010', 'Libre', now());
insert into public.session_sets (session_id, exercise_id, exercise_position, set_number, reps, weight_kg, done) values
  ('60000000-0000-0000-0000-000000000010', '30000000-0000-0000-0000-000000000004', 0, 1, 10, 50, true),
  ('60000000-0000-0000-0000-000000000010', '30000000-0000-0000-0000-000000000002', 1, 1, 10, 100, true),
  ('60000000-0000-0000-0000-000000000010', '30000000-0000-0000-0000-000000000001', 2, 1, 5, 80, true);
update public.session_sets set machine_brand = 'Technogym' where session_id = '60000000-0000-0000-0000-000000000010' and exercise_position = 1;
update public.sessions set ended_at = now() where id = '60000000-0000-0000-0000-000000000010';
do $$ begin
  assert (select machine_brand from public.session_sets where session_id = '60000000-0000-0000-0000-000000000010' and exercise_position = 0) = 'Matrix',
    'marque unique de la fiche enregistrée sur la série';
  assert (select machine_brand from public.session_sets where session_id = '60000000-0000-0000-0000-000000000010' and exercise_position = 2) is null,
    'pas de marque sans machine';
  update public.session_sets set machine_brand = null where session_id = '60000000-0000-0000-0000-000000000010' and exercise_position = 0;
  assert (select machine_brand from public.session_sets where session_id = '60000000-0000-0000-0000-000000000010' and exercise_position = 0) = 'Matrix',
    'la marque unique revient si on la retire';
  assert (select machine_brand from public.exercise_progress where session_id = '60000000-0000-0000-0000-000000000010'
          and exercise_id = '30000000-0000-0000-0000-000000000002') = 'Technogym', 'les stats se lisent par marque';
end $$;
delete from public.sessions where id = '60000000-0000-0000-0000-000000000010';
-- Cardio : l'athlète saisit son réalisé (temps, distance, calories, watts) à côté de l'objectif
insert into public.session_sets (session_id, exercise_id, exercise_position, set_number, reps, weight_kg, specialty,
  target_distance_m, target_duration_sec, distance_m, duration_sec, done)
select '60000000-0000-0000-0000-000000000001', id, 2, 1, 0, 0, 'cardio', 500, 105, 500, 105, true
from public.exercises where name = 'SkiErg';
update public.session_sets set duration_sec = 102, watts = 260 where specialty = 'cardio';
do $$ begin
  assert (select duration_sec from public.session_sets where specialty = 'cardio') = 102, 'temps réalisé enregistré';
  assert (select target_duration_sec from public.session_sets where specialty = 'cardio') = 105, 'objectif gardé';
  begin
    update public.session_sets set watts = 5000 where specialty = 'cardio';
    raise exception 'des watts hors bornes auraient dû être refusés';
  exception when check_violation then null;
  end;
end $$;
delete from public.session_sets where specialty = 'cardio';

-- Une seule séance en cours
insert into public.sessions (name) values ('En cours');
do $$ begin
  begin
    insert into public.sessions (name) values ('Deuxième en cours');
    assert false, 'deux séances en cours aurait dû échouer';
  exception when unique_violation then null;
  end;
end $$;

-- ----- En tant qu'athlète 2 -----
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.programs) = 0, 'athlète 2 ne voit pas le programme de 1';
  assert (select count(*) from public.sessions) = 0, 'athlète 2 ne voit pas les séances de 1';
  assert (select count(*) from public.session_sets) = 0, 'athlète 2 ne voit pas les séries de 1';
  assert (select count(*) from public.session_exercise_notes) = 0, 'athlète 2 ne voit pas les commentaires de 1';
  assert (select count(*) from public.body_weights) = 0, 'athlète 2 ne voit pas le poids de 1';
  assert (select count(*) from public.next_workout('00000000-0000-0000-0000-00000000000b')) = 0, 'pas de fuite via next_workout';
end $$;
do $$ begin
  begin
    insert into public.sessions (athlete_id, name) values ('00000000-0000-0000-0000-00000000000b', 'Usurpation');
    assert false, 'usurpation aurait dû échouer';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.replace_session_exercise('60000000-0000-0000-0000-000000000001', 0, '30000000-0000-0000-0000-000000000002');
    raise exception 'athlète 2 a remplacé un exercice de la séance de 1';
  exception when raise_exception then
    if sqlerrm <> 'Exercice introuvable dans la séance' then raise; end if;
  end;
end $$;

-- ----- Coach 2 : seulement ses athlètes -----
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$ declare n int; begin
  assert (select count(*) from public.profiles) = 2, 'coach : son profil et celui de son athlète';
  assert (select count(*) from public.profiles where id = '00000000-0000-0000-0000-00000000000b') = 0, 'coach ne voit pas l''athlète d''un autre coach';
  assert (select count(*) from public.sessions) = 0, 'coach ne voit pas les séances des autres';
  assert (select count(*) from public.programs) = 0, 'coach ne voit pas le programme des autres';
  update public.programs set name = 'Piraté' where id = '40000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  assert n = 0, 'coach ne modifie pas le programme d''un autre coach';
  insert into public.exercises (name, muscle_group) values ('Test coach 2', 'dos');
  insert into public.programs (id, name) values ('40000000-0000-0000-0000-000000000002', 'Prog athlète 2');
  insert into public.program_athletes (program_id, athlete_id) values ('40000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c');
  insert into public.workouts (program_id, name, position) values ('40000000-0000-0000-0000-000000000002', 'A', 0);
  begin
    insert into public.programs (id, name) values ('40000000-0000-0000-0000-000000000004', 'Vol');
    insert into public.program_athletes (program_id, athlete_id) values ('40000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000b');
    assert false, 'programme pour l''athlète d''un autre coach';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.profiles set is_autonomous = true where id = '00000000-0000-0000-0000-00000000000c';
    assert false, 'seul l''admin change les profils';
  exception when raise_exception then null;
  end;
end $$;

-- Athlète 2 voit le programme de son coach et son coach
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.programs) = 1, 'athlète 2 voit le programme de son coach';
  assert (select count(*) from public.workouts) = 1, 'athlète 2 voit ses séances prévues';
  assert (select full_name from public.profiles where id = public.my_coach_id()) = 'Coach 2', 'athlète 2 voit son coach';
end $$;

-- ----- Athlète autonome : sa propre programmation -----
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
insert into public.programs (id, name) values ('40000000-0000-0000-0000-000000000003', 'Mon programme');
insert into public.program_athletes (program_id, athlete_id) values ('40000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000e');
insert into public.workouts (id, program_id, name, position) values ('50000000-0000-0000-0000-000000000009', '40000000-0000-0000-0000-000000000003', 'Full body', 0);
insert into public.workout_exercises (workout_id, exercise_id, position) values ('50000000-0000-0000-0000-000000000009', '30000000-0000-0000-0000-000000000001', 0);
do $$ begin
  assert (select name from public.next_workout()) = 'Full body', 'l''autonome suit sa programmation';
  assert (select count(*) from public.programs) = 1, 'l''autonome ne voit que son programme';
  begin
    insert into public.program_athletes (program_id, athlete_id) values ('40000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b');
    assert false, 'l''autonome programme seulement pour lui';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.exercises (name, muscle_group) values ('Triche autonome', 'dos');
    assert false, 'l''autonome ne modifie pas la bibliothèque';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ----- Programmation par blocs (toujours l'autonome) -----
insert into public.program_blocks (id, program_id, name, goal, weeks, sessions_per_week, position) values
  ('70000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000003', 'Force', 'force', 1, 1, 1),
  ('70000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000003', 'Hypertrophie', 'hypertrophie', 2, 2, 0);
insert into public.workouts (id, program_id, block_id, week, position, name) values
  ('50000000-0000-0000-0000-000000000014', '40000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000001', 2, 1, 'H S2 B'),
  ('50000000-0000-0000-0000-000000000011', '40000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000001', 1, 0, 'H S1 A'),
  ('50000000-0000-0000-0000-000000000013', '40000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000001', 2, 0, 'H S2 A'),
  ('50000000-0000-0000-0000-000000000012', '40000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000001', 1, 1, 'H S1 B'),
  ('50000000-0000-0000-0000-000000000015', '40000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000002', 1, 0, 'F S1 A');
do $$ begin
  assert (select name from public.next_workout()) = 'Full body', 'les séances hors bloc passent avant les blocs';
  insert into public.sessions (workout_id, name, started_at, ended_at)
  values ('50000000-0000-0000-0000-000000000009', 'Full body', now() - interval '6 days', now() - interval '6 days' + interval '1 hour');
  assert (select name from public.next_workout()) = 'H S1 A', 'puis le premier bloc, semaine 1, séance 1';
  insert into public.sessions (workout_id, name, started_at, ended_at)
  values ('50000000-0000-0000-0000-000000000012', 'H S1 B', now() - interval '5 days', now() - interval '5 days' + interval '1 hour');
  assert (select name from public.next_workout()) = 'H S2 A', 'semaine 2 après la semaine 1';
  insert into public.sessions (workout_id, name, started_at, ended_at)
  values ('50000000-0000-0000-0000-000000000014', 'H S2 B', now() - interval '4 days', now() - interval '4 days' + interval '1 hour');
  assert (select name from public.next_workout()) = 'F S1 A', 'puis le bloc suivant';
  insert into public.sessions (workout_id, name, started_at, ended_at)
  values ('50000000-0000-0000-0000-000000000015', 'F S1 A', now() - interval '3 days', now() - interval '3 days' + interval '1 hour');
  assert (select count(*) from public.next_workout()) = 0, 'programmation par blocs terminée : pas de retour au début';
  begin
    insert into public.workouts (program_id, block_id, week, position, name)
    values ('40000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000001', null, 0, 'Sans semaine');
    assert false, 'une séance de bloc a une semaine';
  exception when check_violation then null;
  end;
  delete from public.program_blocks where id = '70000000-0000-0000-0000-000000000002';
  assert (select count(*) from public.workouts where id = '50000000-0000-0000-0000-000000000015') = 0, 'supprimer un bloc supprime ses séances';
end $$;

-- Coach 2 : ni lecture ni écriture sur les blocs des autres ; ses blocs à lui
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$ declare n int; begin
  assert (select count(*) from public.program_blocks) = 0, 'coach ne voit pas les blocs des autres';
  update public.program_blocks set name = 'Piraté' where id = '70000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  assert n = 0, 'coach ne modifie pas les blocs des autres';
  insert into public.program_blocks (id, program_id, name) values ('70000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000002', 'Bloc A2');
  begin
    -- Bloc d'un autre programme : refusé par la base
    insert into public.workouts (program_id, block_id, week, name) values ('40000000-0000-0000-0000-000000000002', '70000000-0000-0000-0000-000000000001', 1, 'Mauvais bloc');
    assert false, 'le bloc doit être du même programme';
  exception when foreign_key_violation or insufficient_privilege then null;
  end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.program_blocks) = 1, 'athlète 2 voit les blocs de son programme';
  begin
    insert into public.program_blocks (program_id, name) values ('40000000-0000-0000-0000-000000000002', 'Moi aussi');
    assert false, 'un athlète non autonome ne crée pas de bloc';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ----- Admin et coach de l'athlète 1 -----
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from public.profiles) = 5, 'admin voit tous les profils';
  assert (select count(*) from public.sessions) >= 2, 'le coach voit les séances de son athlète';
  assert (select count(*) from public.session_sets) >= 3, 'le coach voit les séries de son athlète';
  insert into public.one_rep_maxes (athlete_id, exercise_id, weight_kg, tested_on)
  values ('00000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-000000000001', 125, current_date);
  begin
    insert into public.sessions (athlete_id, name) values ('00000000-0000-0000-0000-00000000000b', 'À sa place');
    assert false, 'le coach ne fait pas les séances à la place de l''athlète';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.body_weights where athlete_id = '00000000-0000-0000-0000-00000000000b';
    assert (select count(*) from public.body_weights where athlete_id = '00000000-0000-0000-0000-00000000000b') = 1, 'le coach ne modifie pas le poids de l''athlète';
  end;
  update public.profiles set is_autonomous = true where id = '00000000-0000-0000-0000-00000000000c';
  assert (select is_autonomous from public.profiles where id = '00000000-0000-0000-0000-00000000000c'), 'l''admin change les profils';
  begin
    update public.profiles set is_admin = false where id = auth.uid();
    assert false, 'il faut garder un administrateur';
  exception when raise_exception then null;
  end;
end $$;

-- ----- Blocs Force réutilisables -----
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.force_blocks (id, name, exercise_id, loops, steps) values
  ('80000000-0000-0000-0000-000000000001', 'Squat 3 séances', '30000000-0000-0000-0000-000000000001', false,
   '[{"set_plan":[{"kind":"normal","rep_min":5}]},{"set_plan":[{"kind":"normal","rep_min":3}]},{"set_plan":[{"kind":"top","rep_min":1}],"test_1rm":true}]'),
  ('80000000-0000-0000-0000-000000000002', 'Squat qui boucle', '30000000-0000-0000-0000-000000000001', true,
   '[{"set_plan":[{"kind":"normal","rep_min":5}]},{"set_plan":[{"kind":"normal","rep_min":3}]}]');
do $$ begin
  assert (select created_by from public.force_blocks where id = '80000000-0000-0000-0000-000000000001') = '00000000-0000-0000-0000-00000000000a', 'créateur renseigné';
  begin
    insert into public.force_blocks (name, exercise_id, steps) values ('Trop long', '30000000-0000-0000-0000-000000000001',
      (select jsonb_agg('{"set_plan":[]}'::jsonb) from generate_series(1, 61)));
    assert false, '60 séances au plus';
  exception when check_violation then null;
  end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ declare n int; sid uuid; begin
  assert (select count(*) from public.force_blocks) = 2, 'l''athlète voit les blocs de son coach';
  update public.force_blocks set name = 'x';
  get diagnostics n = row_count;
  assert n = 0, 'l''athlète ne modifie pas un bloc';
  -- Séance avec la séance 3 (dernière) du bloc sans boucle et la séance 2 (dernière) du bloc qui boucle
  update public.sessions set ended_at = now() where ended_at is null;
  insert into public.sessions (name) values ('Bas') returning id into sid;
  insert into public.session_sets (session_id, exercise_id, exercise_position, set_number, reps, weight_kg, done, force_block_id, force_step) values
    (sid, '30000000-0000-0000-0000-000000000001', 0, 1, 1, 150, true, '80000000-0000-0000-0000-000000000001', 3),
    (sid, '30000000-0000-0000-0000-000000000001', 1, 1, 3, 120, true, '80000000-0000-0000-0000-000000000002', 2),
    (sid, '30000000-0000-0000-0000-000000000002', 2, 1, 8, 50, false, '80000000-0000-0000-0000-000000000002', 1);
  assert (select count(*) from public.force_block_progress) = 0, 'rien n''avance avant la fin de la séance';
  update public.sessions set ended_at = now() where id = sid;
  assert (select next_step from public.force_block_progress where block_id = '80000000-0000-0000-0000-000000000001') = 3, 'bloc sans boucle : la dernière séance se répète';
  assert (select next_step || '/' || laps from public.force_block_progress where block_id = '80000000-0000-0000-0000-000000000002') = '1/1', 'bloc qui boucle : retour à la séance 1, un tour de plus';
  update public.sessions set ended_at = now() where id = sid;
  assert (select laps from public.force_block_progress where block_id = '80000000-0000-0000-0000-000000000002') = 1, 'une séance déjà terminée ne fait pas avancer';
  update public.force_block_progress set next_step = 2 where block_id = '80000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  assert n = 1, 'l''athlète peut corriger sa progression';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ declare n int; begin
  assert (select count(*) from public.force_blocks) = 0, 'l''athlète d''un autre coach ne voit pas ces blocs';
  assert (select count(*) from public.force_block_progress) = 0, 'ni la progression des autres';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$ declare n int; begin
  assert (select count(*) from public.force_blocks) = 2, 'les blocs forment une bibliothèque partagée entre coachs';
  update public.force_blocks set name = 'Piraté';
  get diagnostics n = row_count;
  assert n = 0, 'un coach ne modifie pas les blocs d''un autre coach';
  delete from public.force_blocks;
  get diagnostics n = row_count;
  assert n = 0, 'ni ne les supprime';
  insert into public.force_blocks (id, name, exercise_id, steps) values ('80000000-0000-0000-0000-0000000000d1', 'Bloc du coach 2', '30000000-0000-0000-0000-000000000001', '[]');
  update public.force_blocks set name = 'Bloc du coach 2 modifié' where id = '80000000-0000-0000-0000-0000000000d1';
  get diagnostics n = row_count;
  assert n = 1, 'un coach modifie ses propres blocs';
  delete from public.force_blocks where id = '80000000-0000-0000-0000-0000000000d1';
  assert (select count(*) from public.force_block_progress) = 0, 'un autre coach ne voit pas la progression de l''athlète';
  update public.force_block_progress set next_step = 1;
  get diagnostics n = row_count;
  assert n = 0, 'ni ne la modifie';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  update public.force_block_progress set next_step = 1 where athlete_id = '00000000-0000-0000-0000-00000000000b' and block_id = '80000000-0000-0000-0000-000000000001';
  assert (select next_step from public.force_block_progress where block_id = '80000000-0000-0000-0000-000000000001') = 1, 'le coach corrige la progression de son athlète';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
do $$ begin
  insert into public.force_blocks (name, exercise_id, steps) values ('Mon bloc', '30000000-0000-0000-0000-000000000001', '[]');
  assert (select count(*) from public.force_blocks) = 1, 'l''athlète autonome crée et voit son propre bloc';
end $$;

-- ----- Test 1RM validé en séance -----
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ declare sid uuid; begin
  select id into sid from public.sessions where name = 'Bas' order by started_at desc limit 1;
  insert into public.one_rep_maxes (exercise_id, weight_kg, tested_on, session_id, notes)
    values ('30000000-0000-0000-0000-000000000001', 150, current_date, sid, 'Test 1RM, bloc Squat 3 séances');
  begin
    insert into public.one_rep_maxes (exercise_id, weight_kg, session_id) values ('30000000-0000-0000-0000-000000000001', 152.5, sid);
    assert false, 'un seul 1RM par exercice et par séance';
  exception when unique_violation then null;
  end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  -- Correction du coach le même jour : la saisie la plus récente fait foi
  insert into public.one_rep_maxes (athlete_id, exercise_id, weight_kg, tested_on)
    values ('00000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-000000000001', 147.5, current_date);
  assert (select weight_kg from public.one_rep_maxes where athlete_id = '00000000-0000-0000-0000-00000000000b'
    and exercise_id = '30000000-0000-0000-0000-000000000001' order by tested_on desc, created_at desc limit 1) = 147.5,
    'le 1RM corrigé par le coach passe devant le test du jour';
end $$;

-- Supprimer un exercice ne doit pas effacer les 1RM ni les objectifs des athlètes
do $$ begin
  insert into public.exercises (id, name, muscle_group, requires_equipment, material, positions, brands) values
    ('30000000-0000-0000-0000-0000000000ff', 'Test doublon', 'pectoraux', false, 'halteres', '{}', '{}');
  insert into public.one_rep_maxes (athlete_id, exercise_id, weight_kg, tested_on)
    values ('00000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-0000000000ff', 40, current_date);
  begin
    delete from public.exercises where id = '30000000-0000-0000-0000-0000000000ff';
    assert false, 'un exercice avec un 1RM ne se supprime pas';
  exception when foreign_key_violation then null;
  end;
  delete from public.one_rep_maxes where exercise_id = '30000000-0000-0000-0000-0000000000ff';
  insert into public.goals (athlete_id, exercise_id, target_1rm_kg)
    values ('00000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-0000000000ff', 50);
  begin
    delete from public.exercises where id = '30000000-0000-0000-0000-0000000000ff';
    assert false, 'un exercice avec un objectif ne se supprime pas';
  exception when foreign_key_violation then null;
  end;
end $$;

-- ----- Un programme pour plusieurs athlètes -----
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.programs (id, name) values ('40000000-0000-0000-0000-000000000005', 'Partagé');
insert into public.workouts (program_id, name, position) values ('40000000-0000-0000-0000-000000000005', 'Commun', 0);
insert into public.program_athletes (program_id, athlete_id) values
  ('40000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-00000000000b'),
  ('40000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-00000000000c');
-- Le programme partagé devient le seul actif des deux athlètes
update public.programs set is_active = false where id in ('40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert exists (select 1 from public.programs where id = '40000000-0000-0000-0000-000000000005'), 'athlète 1 voit le programme partagé';
  assert (select name from public.next_workout()) = 'Commun', 'athlète 1 suit le programme partagé';
  assert (select count(*) from public.program_athletes where program_id = '40000000-0000-0000-0000-000000000005') = 1, 'athlète 1 ne voit que sa propre attribution';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select name from public.next_workout()) = 'Commun', 'athlète 2 suit aussi le programme partagé';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$ declare n int; begin
  assert exists (select 1 from public.programs where id = '40000000-0000-0000-0000-000000000005'), 'coach 2 voit le programme partagé avec son athlète';
  assert (select count(*) from public.program_athletes where program_id = '40000000-0000-0000-0000-000000000005') = 1, 'coach 2 ne voit pas l''attribution de l''athlète d''un autre coach';
  delete from public.program_athletes where program_id = '40000000-0000-0000-0000-000000000005' and athlete_id = '00000000-0000-0000-0000-00000000000b';
  get diagnostics n = row_count;
  assert n = 0, 'coach 2 ne retire pas l''athlète d''un autre coach';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  delete from public.program_athletes where program_id = '40000000-0000-0000-0000-000000000005' and athlete_id = '00000000-0000-0000-0000-00000000000c';
  assert (select count(*) from public.program_athletes where program_id = '40000000-0000-0000-0000-000000000005') = 1, 'le coach retire un athlète du programme';
end $$;

reset role;
select 'Tous les tests RLS sont passés' as resultat;
rollback;
