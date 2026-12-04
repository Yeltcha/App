/**
 * Bloc Force sur des séances fixes : les séances hors bloc se répètent en cycle,
 * et les exercices étiquetés « Force » suivent, semaine après semaine, le plan
 * des blocs du programme. Un tour complet des séances fixes = une semaine.
 */
import { sortBlocks } from './blocks'
import { formatKg, formatNumber } from './numbers'
import { formatRpe } from './rpe'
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

/** Semaines de tous les blocs à la suite : la semaine `index` du programme y est la n° index. */
export function blockWeeks<B extends Pick<ProgramBlock, 'id' | 'weeks' | 'position' | 'created_at'>>(blocks: B[]): { block: B; week: number }[] {
  return sortBlocks(blocks).flatMap((block) => Array.from({ length: block.weeks }, (_, i) => ({ block, week: i + 1 })))
}

/**
 * Plan à reprendre pour une semaine sans plan : celui de la semaine précédente la plus
 * proche (dans ce bloc ou un bloc d'avant) pour le même exercice ; null s'il n'y en a pas.
 */
export function previousForcePlan<B extends Pick<ProgramBlock, 'id' | 'weeks' | 'position' | 'created_at'>>(
  blocks: B[], plans: ForcePlan[], exerciseId: string, blockId: string, week: number,
): ForcePlan | null {
  const all = blockWeeks(blocks)
  const at = all.findIndex((w) => w.block.id === blockId && w.week === week)
  for (let i = at - 1; i >= 0; i--) {
    const found = plans.find((p) => p.workout_exercise_id === exerciseId && p.block_id === all[i].block.id && p.week === all[i].week)
    if (found) return found
  }
  return null
}

const sameSet = (a: PlannedSet, b: PlannedSet) =>
  a.kind === b.kind && a.rep_min === b.rep_min && (a.rep_max ?? null) === (b.rep_max ?? null)
  && (a.target_rpe ?? null) === (b.target_rpe ?? null) && (a.target_weight_kg ?? null) === (b.target_weight_kg ?? null)
  && (a.pct_1rm ?? null) === (b.pct_1rm ?? null) && (a.backoff_pct ?? null) === (b.backoff_pct ?? null)

/**
 * Résumé court d'un plan pour la grille : les séries identiques qui se suivent sont
 * regroupées, par exemple « 1 × 3 à 87,5 % » puis « 3 × 5 −10 % ». Les échauffements sont omis.
 */
export function forcePlanLines(plan: PlannedSet[]): string[] {
  const lines: { set: PlannedSet; count: number }[] = []
  for (const set of plan) {
    if (set.kind === 'warmup') continue
    const last = lines.at(-1)
    if (last && sameSet(last.set, set)) last.count++
    else lines.push({ set, count: 1 })
  }
  return lines.map(({ set, count }) => {
    const reps = set.rep_max ? `${set.rep_min}–${set.rep_max}` : `${set.rep_min}`
    let text = `${count} × ${reps}`
    if (set.pct_1rm != null) text += ` à ${formatNumber(set.pct_1rm)} %`
    if (set.target_weight_kg != null) text += `, ${formatKg(set.target_weight_kg)}`
    if (set.target_rpe != null) text += ` @${formatRpe(set.target_rpe)}`
    if (set.kind === 'backoff' && set.backoff_pct != null) text += ` −${formatNumber(set.backoff_pct)} %`
    return text
  })
}
