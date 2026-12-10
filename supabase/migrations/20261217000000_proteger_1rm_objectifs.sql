-- =====================================================================
-- Protéger les 1RM et les objectifs à la suppression d'un exercice
--
-- Jusqu'ici, supprimer un exercice de la bibliothèque effaçait en cascade
-- les 1RM et les objectifs de tous les athlètes sur cet exercice, sans
-- prévenir. Les séries de séance et les programmes bloquaient déjà la
-- suppression ; les 1RM et les objectifs la bloquent désormais aussi.
-- Les favoris restent supprimés avec l'exercice.
-- Sans danger si le script est lancé deux fois.
-- =====================================================================

alter table public.one_rep_maxes drop constraint if exists one_rep_maxes_exercise_id_fkey;
alter table public.one_rep_maxes add constraint one_rep_maxes_exercise_id_fkey
  foreign key (exercise_id) references public.exercises(id) on delete restrict;

alter table public.goals drop constraint if exists goals_exercise_id_fkey;
alter table public.goals add constraint goals_exercise_id_fkey
  foreign key (exercise_id) references public.exercises(id) on delete restrict;
