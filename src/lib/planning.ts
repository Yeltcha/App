import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from './supabase'
import { copiedExercises, NO_PROGRESSION, sortBlocks, sortWorkouts, type Progression } from './blocks'
import { referenceMaxes } from './oneRepMax'
import type { ForcePlan } from './forceBlock'
import type { Program, ProgramBlock, Workout, WorkoutExercise } from './types'

export type WorkoutWithExercises = Workout & { exercises: WorkoutExercise[] }

/** 1RM de l'athlète à qui le programme est attribué, pour calculer les charges au RPE */
export function useReferenceMaxes(athleteId: string | null) {
  return useQuery({
    queryKey: ['reference-max', athleteId],
    enabled: Boolean(athleteId),
    queryFn: () => referenceMaxes(athleteId!),
  })
}

/**
 * Monte (-1) ou descend (+1) un élément d'une liste ordonnée, puis enregistre
 * les nouvelles positions (0, 1, 2…) qui ont changé. Renvoie l'erreur éventuelle.
 */
export async function reorder(table: 'workouts' | 'workout_exercises' | 'program_blocks',
  list: { id: string; position: number }[], index: number, delta: -1 | 1): Promise<string | null> {
  const order = [...list]
  const [moved] = order.splice(index, 1)
  order.splice(index + delta, 0, moved)
  const results = await Promise.all(order.map((item, i) =>
    item.position === i ? null : supabase.from(table).update({ position: i }).eq('id', item.id)))
  return results.find((r) => r?.error)?.error?.message ?? null
}

interface ProgramData {
  program: Program
  /** Blocs dans l'ordre */
  blocks: ProgramBlock[]
  /** Séances dans l'ordre du parcours, exercices triés */
  workouts: WorkoutWithExercises[]
  /** Plans semaine par semaine des exercices Force (bloc Force sur séances fixes) */
  forcePlans: ForcePlan[]
}

/** Programme complet : réglages, blocs, séances et exercices. */
export function useProgramData(id: string | undefined) {
  return useQuery({
    queryKey: ['program', id],
    enabled: Boolean(id),
    queryFn: async (): Promise<ProgramData> => {
      const [program, blocks, workouts, forcePlans] = await Promise.all([
        supabase.from('programs').select('*').eq('id', id!).single(),
        supabase.from('program_blocks').select('*').eq('program_id', id!),
        supabase.from('workouts').select('*, exercises:workout_exercises(*)').eq('program_id', id!).order('position'),
        supabase.from('force_plans').select('*').eq('program_id', id!).order('week'),
      ])
      const sortedBlocks = sortBlocks(unwrap(blocks) as ProgramBlock[])
      const list = unwrap(workouts) as WorkoutWithExercises[]
      for (const w of list) w.exercises.sort((a, b) => a.position - b.position)
      // Base pas encore mise à jour (table absente) : pas de bloc Force plutôt qu'une page en erreur
      const plans = forcePlans.error ? [] : (forcePlans.data as ForcePlan[])
      return { program: unwrap(program) as Program, blocks: sortedBlocks, workouts: sortWorkouts(list, sortedBlocks), forcePlans: plans }
    },
  })
}

/** Où placer une séance : programme, bloc, semaine et place (null = hors bloc) */
export interface Slot {
  program_id: string
  block_id: string | null
  week: number | null
  position: number
}

/**
 * Copie une séance et ses exercices à une autre place, avec une progression éventuelle. Renvoie l'erreur éventuelle.
 * `exerciseIds` reçoit, si on le donne, l'id de chaque exercice copié (ancien → nouveau).
 */
export async function copyWorkout(w: WorkoutWithExercises, slot: Slot, step: Progression = NO_PROGRESSION, times = 1,
  exerciseIds?: Map<string, string>): Promise<string | null> {
  const { data, error } = await supabase.from('workouts').insert({
    ...slot, name: w.name, gym_id: w.gym_id, notes: w.notes, is_bonus: w.is_bonus,
  }).select('id').single()
  if (error) return error.message
  if (w.exercises.length) {
    const { data: rows, error: ee } = await supabase.from('workout_exercises')
      .insert(copiedExercises(w.exercises, (data as { id: string }).id, step, times)).select('id, position')
    if (ee) return ee.message
    for (const row of rows as { id: string; position: number }[]) {
      const source = w.exercises.find((e) => e.position === row.position)
      if (source) exerciseIds?.set(source.id, row.id)
    }
  }
  return null
}

/** Copie un bloc (réglages et séances) dans un programme, à la position donnée. `blockIds` reçoit l'id du bloc copié. */
export async function copyBlock(block: ProgramBlock, workouts: WorkoutWithExercises[], programId: string, position: number, name = block.name,
  blockIds?: Map<string, string>): Promise<string | null> {
  const { data, error } = await supabase.from('program_blocks').insert({
    program_id: programId, name, goal: block.goal, weeks: block.weeks, sessions_per_week: block.sessions_per_week,
    notes: block.notes, position,
  }).select('id').single()
  if (error) return error.message
  const id = (data as { id: string }).id
  blockIds?.set(block.id, id)
  for (const w of workouts.filter((x) => x.block_id === block.id)) {
    const err = await copyWorkout(w, { program_id: programId, block_id: id, week: w.week, position: w.position })
    if (err) return err
  }
  return null
}

/** Recopie tout le contenu d'un programme (blocs, séances et plans du bloc Force) dans un autre. */
export async function copyProgramContent(toId: string, blocks: ProgramBlock[], workouts: WorkoutWithExercises[], forcePlans: ForcePlan[] = []): Promise<string | null> {
  const exerciseIds = new Map<string, string>()
  const blockIds = new Map<string, string>()
  for (const w of workouts.filter((x) => !x.block_id)) {
    const err = await copyWorkout(w, { program_id: toId, block_id: null, week: null, position: w.position }, NO_PROGRESSION, 1, exerciseIds)
    if (err) return err
  }
  for (const b of blocks) {
    const err = await copyBlock(b, workouts, toId, b.position, b.name, blockIds)
    if (err) return err
  }
  const plans = forcePlans.flatMap((p) => {
    const exercise = exerciseIds.get(p.workout_exercise_id)
    const block = blockIds.get(p.block_id)
    return exercise && block
      ? [{ program_id: toId, block_id: block, workout_exercise_id: exercise, week: p.week, set_plan: p.set_plan, notes: p.notes }]
      : []
  })
  if (plans.length) {
    const { error } = await supabase.from('force_plans').insert(plans)
    if (error) return error.message
  }
  return null
}

/** Décale d'un cran les blocs à partir d'une position, pour en insérer un. */
export async function shiftBlocks(blocks: ProgramBlock[], from: number): Promise<string | null> {
  const results = await Promise.all(blocks.filter((b) => b.position >= from)
    .map((b) => supabase.from('program_blocks').update({ position: b.position + 1 }).eq('id', b.id)))
  return results.find((r) => r.error)?.error?.message ?? null
}
