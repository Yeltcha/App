-- =====================================================================
-- Échauffement et montée en gamme : dans le programme, des séries
-- facultatives avant les séries de travail, de type « warmup » (échauffement)
-- ou « ramp » (montée en gamme), avec une charge en kg ou en % de la charge
-- de travail (champ « work_pct » des objets de set_plan, sans changement
-- de schéma côté programme). En séance, ce pourcentage est recopié sur la
-- série pour suivre la charge réelle de la première série de travail.
-- =====================================================================
alter table public.session_sets drop constraint if exists session_sets_set_kind_check;
alter table public.session_sets
  add constraint session_sets_set_kind_check
    check (set_kind in ('normal', 'warmup', 'ramp', 'top', 'backoff', 'drop'));

alter table public.session_sets add column if not exists work_pct numeric(4, 1);

alter table public.session_sets drop constraint if exists session_sets_work_pct_check;
alter table public.session_sets add constraint session_sets_work_pct_check
  check (work_pct is null or (work_pct >= 5 and work_pct <= 100));
