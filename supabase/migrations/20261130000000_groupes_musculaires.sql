-- =====================================================================
-- Groupes musculaires manquants à la création d'un exercice
-- =====================================================================
alter type public.muscle_group add value if not exists 'trapezes' after 'dos';
alter type public.muscle_group add value if not exists 'lombaires' after 'trapezes';
alter type public.muscle_group add value if not exists 'adducteurs' after 'fessiers';
alter type public.muscle_group add value if not exists 'abducteurs' after 'adducteurs';
alter type public.muscle_group add value if not exists 'obliques' after 'abdominaux';
