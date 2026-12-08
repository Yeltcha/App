-- Options d'un exercice pendant la séance
--
--   session_sets.machine_position  position choisie en séance (assis | debout | allonge) ; null = celle de la fiche
--   session_sets.machine_brand     marque choisie en séance ; null = celle(s) de la fiche
--   replace_session_exercise()     remplace l'exercice d'une place de la séance par un autre

alter table public.session_sets
  add column if not exists machine_position text,
  add column if not exists machine_brand text;

alter table public.session_sets drop constraint if exists session_sets_machine_position_check;
alter table public.session_sets add constraint session_sets_machine_position_check
  check (machine_position is null or machine_position in ('assis', 'debout', 'allonge'));
alter table public.session_sets drop constraint if exists session_sets_machine_brand_check;
alter table public.session_sets add constraint session_sets_machine_brand_check
  check (machine_brand is null or length(trim(machine_brand)) between 1 and 60);

-- Remplace l'exercice à la place p_position par p_exercise.
-- Aucune série faite : toutes les séries passent au nouvel exercice, à la même place.
-- Des séries déjà faites : elles restent à l'ancien exercice (l'historique reste juste) ;
-- les séries restantes passent au nouvel exercice, juste après (les exercices suivants
-- et leurs commentaires reculent d'une place).
-- Les séries remplacées perdent la position, la marque et le bloc Force de l'ancien exercice.
-- Renvoie la place du nouvel exercice.
create or replace function public.replace_session_exercise(p_session uuid, p_position integer, p_exercise uuid)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  target integer := p_position;
begin
  if not exists (select 1 from public.session_sets where session_id = p_session and exercise_position = p_position) then
    raise exception 'Exercice introuvable dans la séance';
  end if;

  if exists (select 1 from public.session_sets where session_id = p_session and exercise_position = p_position and done) then
    target := p_position + 1;
    update public.session_sets set exercise_position = exercise_position + 1
    where session_id = p_session and exercise_position > p_position;
    -- Commentaires : par des places négatives pour respecter la clé primaire
    update public.session_exercise_notes set exercise_position = -1 - exercise_position
    where session_id = p_session and exercise_position > p_position;
    update public.session_exercise_notes set exercise_position = -exercise_position
    where session_id = p_session and exercise_position < 0;
  end if;

  update public.session_sets
  set exercise_id = p_exercise,
      exercise_position = target,
      machine_position = null,
      machine_brand = null,
      force_block_id = null,
      force_step = null
  where session_id = p_session and exercise_position = p_position and not done;

  return target;
end;
$$;

revoke execute on function public.replace_session_exercise(uuid, integer, uuid) from public, anon;
grant execute on function public.replace_session_exercise(uuid, integer, uuid) to authenticated;
