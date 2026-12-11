import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from './supabase'
import { sortBlocks, sortWorkouts } from './blocks'
import { isPrepKind, plannedSets } from './setPlan'
import type { Program, ProgramBlock, Workout, WorkoutExercise } from './types'

/** Séance conseillée : la suivante dans le cycle (ou le parcours des blocs) du programme actif. */
export function useNextWorkout(athleteId: string | undefined) {
  return useQuery({
    queryKey: ['next-workout', athleteId],
    enabled: Boolean(athleteId),
    queryFn: async () => (unwrap(await supabase.rpc('next_workout', { p_athlete: athleteId })) as Workout[])[0] ?? null,
  })
}

/** Un exercice d'une séance en une ligne : « Squat », « 4 × 6–8 » */
export interface ExercisePreview {
  name: string
  sets: string
  /** Enchaîné en superset avec l'exercice précédent */
  superset: boolean
}

type PreviewSource = Pick<WorkoutExercise, 'position' | 'target_sets' | 'rep_min' | 'rep_max' | 'target_rpe' | 'target_weight_kg'
  | 'set_plan' | 'specialty' | 'superset_with_previous' | 'force_block_id'> & { exercises: { name: string } | null }

/** Séries de travail d'un exercice programmé, en bref (sans échauffements ni charges). */
export function previewSets(item: Omit<PreviewSource, 'exercises' | 'position' | 'superset_with_previous'>): string {
  if (item.force_block_id) return 'Bloc Force'
  const sets = plannedSets(item)
  const work = sets.filter((s) => !isPrepKind(s.kind) && s.kind !== 'drop')
  const n = work.length || sets.length
  if (item.specialty === 'cardio') return `${n} intervalle${n > 1 ? 's' : ''}`
  const reps = (s: (typeof work)[number]) => (s.rep_max ? `${s.rep_min}–${s.rep_max}` : `${s.rep_min}`)
  const first = work[0] ?? sets[0]
  if (!first) return ''
  return work.every((s) => reps(s) === reps(first)) ? `${n} × ${reps(first)}` : `${n} séries`
}

export interface ProgramWithWorkouts extends Program {
  blocks: ProgramBlock[]
  /** Dans l'ordre du parcours : hors bloc, puis bloc, semaine et place */
  workouts: (Workout & { exerciseCount: number; preview: ExercisePreview[] })[]
}

/** Programme actif de l'athlète avec ses blocs, ses séances (dans l'ordre) et l'aperçu de leurs exercices. */
export function useMyProgram(athleteId: string | undefined) {
  return useQuery({
    queryKey: ['my-program', athleteId],
    enabled: Boolean(athleteId),
    queryFn: async (): Promise<ProgramWithWorkouts | null> => {
      const p = unwrap(
        await supabase.from('programs').select('*, program_athletes!inner(athlete_id)').eq('program_athletes.athlete_id', athleteId!).eq('is_active', true)
          .order('updated_at', { ascending: false }).limit(1).maybeSingle(),
      ) as Program | null
      if (!p) return null
      const [workouts, blocks] = await Promise.all([
        supabase.from('workouts').select(`*, workout_exercises(position, target_sets, rep_min, rep_max, target_rpe, target_weight_kg,
          set_plan, specialty, superset_with_previous, force_block_id, exercises(name))`).eq('program_id', p.id).order('position'),
        supabase.from('program_blocks').select('*').eq('program_id', p.id),
      ])
      const sortedBlocks = sortBlocks(unwrap(blocks) as ProgramBlock[])
      const list = (unwrap(workouts) as (Workout & { workout_exercises: PreviewSource[] })[])
        .map(({ workout_exercises, ...w }) => ({
          ...w,
          exerciseCount: workout_exercises.length,
          preview: [...workout_exercises].sort((a, b) => a.position - b.position).map((item) => ({
            name: item.exercises?.name ?? 'Exercice', sets: previewSets(item), superset: item.superset_with_previous,
          })),
        }))
      return { ...p, blocks: sortedBlocks, workouts: sortWorkouts(list, sortedBlocks) }
    },
  })
}

/** Où en est l'athlète dans les blocs : bloc, semaine et séance de la semaine pour une séance donnée. */
export function blockProgress(program: ProgramWithWorkouts | null | undefined, workout: Workout | null | undefined) {
  if (!program || !workout?.block_id) return null
  const block = program.blocks.find((b) => b.id === workout.block_id)
  if (!block) return null
  const week = program.workouts.filter((w) => w.block_id === block.id && w.week === workout.week && !w.is_bonus)
  return {
    block,
    week: workout.week ?? 1,
    /** Séances (hors bonus) de la même semaine, dans l'ordre */
    weekWorkouts: week,
    index: week.findIndex((w) => w.id === workout.id) + 1,
  }
}
