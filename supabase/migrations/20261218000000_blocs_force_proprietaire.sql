-- =====================================================================
-- Blocs Force : chaque coach ne modifie que ses propres blocs
--
-- Les blocs restent une bibliothèque partagée en lecture entre coachs,
-- mais seul leur créateur (ou un administrateur) peut les modifier ou
-- les supprimer. Un athlète autonome garde la main sur ses blocs.
-- Sans danger si le script est lancé deux fois.
-- =====================================================================

drop policy if exists force_blocks_write on public.force_blocks;
create policy force_blocks_write on public.force_blocks for all to authenticated
  using (public.is_admin() or ((public.is_coach() or public.is_autonomous()) and created_by = auth.uid()))
  with check (public.is_admin() or ((public.is_coach() or public.is_autonomous()) and created_by = auth.uid()));
