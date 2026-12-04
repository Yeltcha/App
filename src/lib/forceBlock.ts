/**
 * Bloc Force sur des séances fixes : les séances hors bloc se répètent en cycle,
 * et les exercices étiquetés « Force » suivent, semaine après semaine, le plan
 * des blocs du programme. Un tour complet des séances fixes = une semaine.
 */
import { sortBlocks } from './blocks'
import { planSummary, type PlannedSet } from './setPlan'
import type { ProgramBlock, Workout, WorkoutExercise } from './types'

export interface ForcePlan {
  id: string
  program_id: string
  block_id: string
  workout_exercise_id: string
  /** Semaine dans le bloc (1 à N) */
  week: number
  set_plan: PlannedSet[]
  notes: string | null
}

/**
 * Programme à séances fixes avec bloc Force : des blocs, mais aucune séance rangée
 * dans un bloc (sinon c'est une programmation par blocs semaine par semaine).
 */
export function usesForceBlocks(blocks: unknown[], workouts: Pick<Workout, 'block_id'>[]): boolean {
  return blocks.length > 0 && workouts.every((w) => w.block_id === null)
}

/** Semaine du programme (0 = la première) d'après le nombre de séances fixes terminées. */
export function cycleWeekIndex(completedSessions: number, fixedWorkouts: number): number {
  return fixedWorkouts > 0 ? Math.floor(completedSessions / fixedWorkouts) : 0
}

/** Bloc et semaine (1 à N) de la semaine `index` du programme ; null après le dernier bloc. */
export function weekInBlocks<B extends Pick<ProgramBlock, 'id' | 'weeks' | 'position' | 'created_at'>>(
  blocks: B[], index: number,
): { block: B; week: number } | null {
  let start = 0
  for (const block of sortBlocks(blocks)) {
    if (index < start + block.weeks) return { block, week: index - start + 1 }
    start += block.weeks
  }
  return null
}

/**
 * Exercices d'une séance fixe pour une semaine de bloc : chaque exercice Force qui a
 * un plan cette semaine-là le prend (séries et consignes) ; les autres ne changent pas.
 */
export function withForcePlans<T extends WorkoutExercise>(exercises: T[], plans: ForcePlan[], blockId: string | null, week: number | null): T[] {
  if (!blockId || week === null) return exercises
  const byExercise = new Map(plans.filter((p) => p.block_id === blockId && p.week === week).map((p) => [p.workout_exercise_id, p]))
  return exercises.map((e) => {
    const plan = e.specialty === 'force' ? byExercise.get(e.id) : undefined
    if (!plan || plan.set_plan.length === 0) return e
    return { ...e, ...planSummary(plan.set_plan), set_plan: plan.set_plan, notes: plan.notes ?? e.notes }
  })
}
