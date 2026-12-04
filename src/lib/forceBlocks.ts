/**
 * Blocs Force réutilisables : un exercice et son protocole séance par séance.
 * Le bloc s'ajoute dans une séance de programme comme un exercice ; à chaque fois
 * que l'athlète le fait, il passe à la séance suivante du bloc. Un bloc qui boucle
 * revient à la séance 1 après la dernière ; sinon la dernière séance se répète.
 */
import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from './supabase'
import { readSteps, withBlockSteps, type BlockStepInfo, type ForceBlock, type ForceBlockProgress } from './forceBlockSteps'
import type { WorkoutExercise } from './types'

export * from './forceBlockSteps'

export function useForceBlocks() {
  return useQuery({
    queryKey: ['force-blocks'],
    queryFn: async () => {
      const rows = unwrap(await supabase.from('force_blocks').select('*').order('name')) as ForceBlock[]
      return rows.map((b) => ({ ...b, steps: readSteps(b.steps) }))
    },
  })
}

export function useForceBlock(id: string | undefined) {
  return useQuery({
    queryKey: ['force-block', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const b = unwrap(await supabase.from('force_blocks').select('*').eq('id', id!).single()) as ForceBlock
      return { ...b, steps: readSteps(b.steps) }
    },
  })
}

/** Charge les blocs Force des exercices et la progression de l'athlète, puis applique withBlockSteps. */
export async function loadBlockSteps<T extends Pick<WorkoutExercise, 'id' | 'force_block_id' | 'exercise_id' | 'specialty' | 'notes' | 'set_plan' | 'rest_sec'>>(
  exercises: T[], athleteId: string,
) {
  const ids = [...new Set(exercises.map((e) => e.force_block_id).filter((id): id is string => Boolean(id)))]
  if (ids.length === 0) return { exercises, steps: new Map<string, BlockStepInfo>() }
  const [blocks, progress] = await Promise.all([
    supabase.from('force_blocks').select('*').in('id', ids),
    supabase.from('force_block_progress').select('*').eq('athlete_id', athleteId).in('block_id', ids),
  ])
  const blockMap = new Map((unwrap(blocks) as ForceBlock[]).map((b) => [b.id, { ...b, steps: readSteps(b.steps) }]))
  const progressMap = new Map((unwrap(progress) as ForceBlockProgress[]).map((p) => [p.block_id, p]))
  return withBlockSteps(exercises, blockMap, progressMap)
}
