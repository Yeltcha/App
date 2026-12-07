import type { BlockGoal, ProgramBlock, Workout, WorkoutExercise } from './types'
import { isPrepKind, type PlannedSet } from './setPlan'

export const BLOCK_GOALS: BlockGoal[] = [
  'hypertrophie', 'force', 'puissance', 'endurance', 'affutage', 'decharge', 'preparation', 'technique', 'autre',
]

export const BLOCK_GOAL_LABELS: Record<BlockGoal, string> = {
  hypertrophie: 'Hypertrophie',
  force: 'Force',
  puissance: 'Puissance',
  endurance: 'Endurance musculaire',
  affutage: 'Affûtage',
  decharge: 'Décharge',
  preparation: 'Préparation générale',
  technique: 'Technique',
  autre: 'Autre',
}

/** Repères usuels, affichés comme aide à la création du bloc */
export const BLOCK_GOAL_HINTS: Record<BlockGoal, string> = {
  hypertrophie: 'Souvent 6 à 12 répétitions, RPE 7 à 9, volume élevé.',
  force: 'Souvent 3 à 6 répétitions, RPE 7 à 9, repos longs.',
  puissance: 'Charges légères à moyennes déplacées vite, 1 à 5 répétitions.',
  endurance: 'Souvent 12 à 20 répétitions et plus, repos courts.',
  affutage: 'Volume en baisse, intensité haute, avant un test ou une compétition.',
  decharge: 'Une semaine plus légère pour récupérer : moins de séries, RPE plus bas.',
  preparation: 'Bases, mobilité et volume modéré pour reprendre.',
  technique: 'Charges maîtrisées, travail du geste.',
  autre: '',
}

/** Nom proposé pour un nouveau bloc */
export function defaultBlockName(goal: BlockGoal, index: number): string {
  return goal === 'autre' ? `Bloc ${index + 1}` : BLOCK_GOAL_LABELS[goal]
}

/** Blocs dans l'ordre du programme */
export function sortBlocks<T extends Pick<ProgramBlock, 'position' | 'created_at'>>(blocks: T[]): T[] {
  return [...blocks].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
}

/** Semaine de départ (0 = première semaine du programme) de chaque bloc */
export function blockOffsets(blocks: Pick<ProgramBlock, 'id' | 'weeks' | 'position' | 'created_at'>[]): Map<string, number> {
  const offsets = new Map<string, number>()
  let total = 0
  for (const b of sortBlocks(blocks)) {
    offsets.set(b.id, total)
    total += b.weeks
  }
  return offsets
}

/** Lundi (ou jour de début) de la semaine N du programme, si une date de début est donnée. */
export function weekStartDate(startDate: string | null, weekOffset: number): string | null {
  if (!startDate) return null
  return Temporal.PlainDate.from(startDate).add({ days: 7 * weekOffset }).toString()
}

type Ordered = Pick<Workout, 'id' | 'block_id' | 'week' | 'position' | 'created_at'>

/**
 * Parcours de l'athlète, comme la base (next_workout) : les séances hors bloc,
 * puis bloc par bloc, semaine par semaine, place par place.
 */
export function sortWorkouts<T extends Ordered>(workouts: T[], blocks: Pick<ProgramBlock, 'id' | 'position' | 'created_at'>[]): T[] {
  const rank = new Map(sortBlocks(blocks).map((b, i) => [b.id, i]))
  const key = (w: T) => (w.block_id ? (rank.get(w.block_id) ?? 0) + 1 : 0)
  return [...workouts].sort((a, b) =>
    key(a) - key(b) || (a.week ?? 0) - (b.week ?? 0) || a.position - b.position || a.created_at.localeCompare(b.created_at))
}

/** Nombre de colonnes de la grille d'un bloc : séances prévues, ou plus si une semaine en a davantage. */
export function blockColumns(block: Pick<ProgramBlock, 'sessions_per_week'>, workouts: Pick<Workout, 'position'>[]): number {
  return Math.max(block.sessions_per_week, ...workouts.map((w) => w.position + 1))
}

/** Progression appliquée en dupliquant une semaine */
export interface Progression {
  /** kg ajoutés aux charges cibles (négatif pour alléger) */
  kg: number
  /** Points de RPE ajoutés aux RPE cibles (par demi-points) */
  rpe: number
}

export const NO_PROGRESSION: Progression = { kg: 0, rpe: 0 }

const round2 = (n: number) => Math.round(n * 100) / 100

function stepKg(value: number | null, kg: number): number | null {
  if (value === null || kg === 0) return value
  return Math.max(0, round2(Number(value) + kg))
}

function stepRpe(value: number | null, rpe: number): number | null {
  if (value === null || rpe === 0) return value
  return Math.min(10, Math.max(6, Math.round((Number(value) + rpe) * 2) / 2))
}

type ExercisePlan = Pick<WorkoutExercise, 'target_weight_kg' | 'target_rpe' | 'set_plan'>

/** Charges et RPE cibles d'un exercice après « times » pas de progression. Les valeurs vides restent vides. */
export function progressExercise<T extends ExercisePlan>(item: T, step: Progression, times = 1): T {
  const kg = step.kg * times
  const rpe = step.rpe * times
  if (kg === 0 && rpe === 0) return item
  return {
    ...item,
    target_weight_kg: stepKg(item.target_weight_kg, kg),
    target_rpe: stepRpe(item.target_rpe, rpe),
    set_plan: item.set_plan
      ? item.set_plan.map((s: PlannedSet) => isPrepKind(s.kind)
        ? s
        : { ...s, target_weight_kg: stepKg(s.target_weight_kg, kg), target_rpe: stepRpe(s.target_rpe, rpe) })
      : null,
  }
}

/** Lignes à insérer pour recopier les exercices d'une séance dans une autre. */
export function copiedExercises(exercises: WorkoutExercise[], workoutId: string, step: Progression = NO_PROGRESSION, times = 1) {
  return exercises.map(({ id: _id, workout_id: _w, ...rest }) => ({ ...progressExercise(rest, step, times), workout_id: workoutId }))
}
