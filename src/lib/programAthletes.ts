import { supabase } from './supabase'
import type { Program } from './types'

/** Athlètes à qui le programme est attribué (aucun = modèle) */
export function athleteIdsOf(program: Pick<Program, 'program_athletes'>): string[] {
  return (program.program_athletes ?? []).map((a) => a.athlete_id)
}

/** Ajoute et retire des attributions pour passer de `before` à `after`. Renvoie le message d'erreur éventuel. */
export async function saveProgramAthletes(programId: string, before: string[], after: string[]): Promise<string | null> {
  const added = after.filter((id) => !before.includes(id))
  const removed = before.filter((id) => !after.includes(id))
  if (added.length) {
    const { error } = await supabase.from('program_athletes').insert(added.map((athlete_id) => ({ program_id: programId, athlete_id })))
    if (error) return error.message
  }
  if (removed.length) {
    const { error } = await supabase.from('program_athletes').delete().eq('program_id', programId).in('athlete_id', removed)
    if (error) return error.message
  }
  return null
}

/** Noms des athlètes, dans l'ordre alphabétique : « Alex, Sam » */
export function athleteNames(ids: string[], nameOf: (id: string) => string | undefined): string[] {
  return ids.map((id) => nameOf(id) || 'Sans nom').sort((a, b) => a.localeCompare(b, 'fr'))
}
