import { useQuery } from '@tanstack/react-query'
import { athleteIdsOf } from './programAthletes'
import { supabase, unwrap } from './supabase'
import { copiedExercises, NO_PROGRESSION, sortBlocks, sortWorkouts, type Progression } from './blocks'
import { referenceMaxes } from './oneRepMax'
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
}

/** Programme complet : réglages, blocs, séances et exercices. */
export function useProgramData(id: string | undefined) {
  return useQuery({
    queryKey: ['program', id],
    enabled: Boolean(id),
    queryFn: async (): Promise<ProgramData> => {
      const [program, blocks, workouts] = await Promise.all([
        supabase.from('programs').select('*, program_athletes(athlete_id)').eq('id', id!).single(),
        supabase.from('program_blocks').select('*').eq('program_id', id!),
        supabase.from('workouts').select('*, exercises:workout_exercises(*)').eq('program_id', id!).order('position'),
      ])
      const sortedBlocks = sortBlocks(unwrap(blocks) as ProgramBlock[])
      const list = unwrap(workouts) as WorkoutWithExercises[]
      for (const w of list) w.exercises.sort((a, b) => a.position - b.position)
      return { program: unwrap(program) as Program, blocks: sortedBlocks, workouts: sortWorkouts(list, sortedBlocks) }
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
    ...slot, name: w.name, notes: w.notes, is_bonus: w.is_bonus,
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

/** Recopie tout le contenu d'un programme (blocs et séances) dans un autre. */
export async function copyProgramContent(toId: string, blocks: ProgramBlock[], workouts: WorkoutWithExercises[]): Promise<string | null> {
  for (const w of workouts.filter((x) => !x.block_id)) {
    const err = await copyWorkout(w, { program_id: toId, block_id: null, week: null, position: w.position })
    if (err) return err
  }
  for (const b of blocks) {
    const err = await copyBlock(b, workouts, toId, b.position)
    if (err) return err
  }
  return null
}
/** Décale d'un cran les blocs à partir d'une position, pour en insérer un. */
export async function shiftBlocks(blocks: ProgramBlock[], from: number): Promise<string | null> {
  const results = await Promise.all(blocks.filter((b) => b.position >= from)
    .map((b) => supabase.from('program_blocks').update({ position: b.position + 1 }).eq('id', b.id)))
  return results.find((r) => r.error)?.error?.message ?? null
}

/**
 * Importe une séance d'un autre programme : copie la séance et tous ses exercices (séries, supersets,
 * back-off, échauffement, blocs Force, cardio, marque et position) à la fin des séances hors bloc.
 * Le programme d'origine n'est pas touché. Renvoie l'erreur éventuelle.
 */
export function importWorkout(source: WorkoutWithExercises, programId: string, current: Workout[], isBonus: boolean): Promise<string | null> {
  const loose = current.filter((w) => !w.block_id)
  const position = loose.length ? Math.max(...loose.map((w) => w.position)) + 1 : 0
  return copyWorkout({ ...source, is_bonus: isBonus }, { program_id: programId, block_id: null, week: null, position })
}

export interface ProgramGroup {
  label: string
  programs: Program[]
}

/** Programmes où piocher une séance à importer, sans le programme courant : les modèles, puis un groupe par athlète. */
export function importSources(programs: Program[], currentId: string, athleteName: (id: string) => string): ProgramGroup[] {
  const others = programs.filter((p) => p.id !== currentId)
  const models = others.filter((p) => athleteIdsOf(p).length === 0)
  // Un programme partagé apparaît sous chacun de ses athlètes
  const byAthlete = new Map<string, Program[]>()
  for (const p of others) for (const a of athleteIdsOf(p)) byAthlete.set(a, [...(byAthlete.get(a) ?? []), p])
  const groups = [...byAthlete].map(([id, list]) => ({ label: athleteName(id), programs: list }))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr'))
  return [...(models.length ? [{ label: 'Modèles', programs: models }] : []), ...groups]
    .map((g) => ({ ...g, programs: [...g.programs].sort((a, b) => a.name.localeCompare(b.name, 'fr')) }))
}
