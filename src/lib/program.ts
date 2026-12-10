import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from './supabase'
import { sortBlocks, sortWorkouts } from './blocks'
import type { Program, ProgramBlock, Workout } from './types'

/** Séance conseillée : la suivante dans le cycle (ou le parcours des blocs) du programme actif. */
export function useNextWorkout(athleteId: string | undefined) {
  return useQuery({
    queryKey: ['next-workout', athleteId],
    enabled: Boolean(athleteId),
    queryFn: async () => (unwrap(await supabase.rpc('next_workout', { p_athlete: athleteId })) as Workout[])[0] ?? null,
  })
}

export interface ProgramWithWorkouts extends Program {
  blocks: ProgramBlock[]
  /** Dans l'ordre du parcours : hors bloc, puis bloc, semaine et place */
  workouts: (Workout & { exerciseCount: number })[]
}

/** Programme actif de l'athlète avec ses blocs, ses séances (dans l'ordre) et le nombre d'exercices de chacune. */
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
        supabase.from('workouts').select('*, workout_exercises(count)').eq('program_id', p.id).order('position'),
        supabase.from('program_blocks').select('*').eq('program_id', p.id),
      ])
      const sortedBlocks = sortBlocks(unwrap(blocks) as ProgramBlock[])
      const list = (unwrap(workouts) as (Workout & { workout_exercises: { count: number }[] })[])
        .map(({ workout_exercises, ...w }) => ({ ...w, exerciseCount: workout_exercises[0]?.count ?? 0 }))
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
