import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from './supabase'
import type { Program, ProgramBlock, Session, SessionSet, Workout, WorkoutExercise } from './types'
import { sessionInBlocks, usesForceBlocks, withForcePlans, type ForcePlan } from './forceBlock'
import { referenceMaxes } from './oneRepMax'
import { plannedSets } from './setPlan'
import { cardioTarget, sessionCardioColumns } from './cardio'
import { groupLastSession, prefillWeights, previousSetAt, type LastSessionRow, type PreviousSession } from './lastSession'
import { resolveMachine, type Link } from './machines'
import { supersetSlots } from './superset'
import type { Equipment } from './types'

export const ACTIVE_SESSION_KEY = ['active-session'] as const

export function useActiveSession(userId: string | undefined) {
  return useQuery({
    queryKey: [...ACTIVE_SESSION_KEY, userId],
    enabled: Boolean(userId),
    queryFn: async () =>
      unwrap(
        await supabase
          .from('sessions')
          .select('*')
          .eq('athlete_id', userId!)
          .is('ended_at', null)
          .maybeSingle(),
      ) as Session | null,
  })
}

interface StartOptions {
  athleteId: string
  gymId: string | null
  workout?: Workout | null
}

/** Démarre une séance (programmée ou libre) et prépare ses séries. */
export async function startSession({ athleteId, gymId, workout }: StartOptions): Promise<Session> {
  const session = unwrap(
    await supabase
      .from('sessions')
      .insert({
        athlete_id: athleteId,
        gym_id: gymId,
        workout_id: workout?.id ?? null,
        name: workout?.name ?? 'Séance libre',
      })
      .select()
      .single(),
  ) as Session

  if (workout) {
    const base = unwrap(
      await supabase.from('workout_exercises').select('*').eq('workout_id', workout.id).order('position'),
    ) as WorkoutExercise[]
    // Séance fixe d'un programme avec bloc Force : les exercices Force prennent le plan de la séance en cours
    const force = await currentForceWeek(workout, athleteId, base)
    const planned = force ? withForcePlans(base, force.plans, force.blockId, force.week) : base
    const ids = planned.map((p) => p.exercise_id)
    const needsMax = planned.filter((p) => plannedSets(p).some((s) => (s.target_rpe !== null || s.pct_1rm != null) && s.target_weight_kg === null))
      .map((p) => p.exercise_id)
    // Machines : seulement si l'une est programmée
    const needsMachines = planned.some((p) => p.equipment_id)
    const [last, maxes, machines] = await Promise.all([
      lastSessionSets(athleteId, ids),
      referenceMaxes(athleteId, needsMax),
      needsMachines ? loadMachines(ids) : Promise.resolve({ equipment: [] as Equipment[], links: [] as Link[] }),
    ])
    const machineFor = (p: WorkoutExercise) => needsMachines
      ? resolveMachine({ exerciseId: p.exercise_id, equipmentId: p.equipment_id }, gymId, machines.equipment, machines.links)
      : null
    const slots = supersetSlots(planned)
    const sets: Partial<SessionSet>[] = planned.flatMap((p, index) => {
      const list = plannedSets(p)
      // Charges préremplies, modifiables : voir prefillWeight (dernière fois en bodybuilding, RPE en force),
      // un back-off en % part de la charge de sa top set
      const previous = last.get(p.exercise_id)
      const weights = prefillWeights(p.specialty, list, previous, maxes.get(p.exercise_id))
      return list.map((planned, i) => ({
        session_id: session.id,
        exercise_id: p.exercise_id,
        equipment_id: machineFor(p),
        exercise_position: index,
        set_number: i + 1,
        // Bodybuilding : les reps de la dernière fois, pour chercher à battre sa perf
        // Cardio : pas de répétitions, le réalisé se saisit en temps, distance, calories ou watts
        reps: p.specialty === 'cardio' ? 0
          : p.specialty === 'bodybuilding' && planned.target_weight_kg === null ? previousSetAt(previous, i)?.reps ?? planned.rep_min : planned.rep_min,
        weight_kg: weights[i],
        rest_sec: p.rest_sec,
        specialty: p.specialty,
        target_rpe: p.specialty === 'cardio' ? null : planned.target_rpe,
        tempo: p.specialty === 'cardio' ? null : planned.tempo ?? null,
        set_kind: planned.kind,
        // Seulement s'il y en a un : la séance démarre même si la base n'a pas encore la colonne
        ...(p.specialty !== 'cardio' && planned.backoff_pct != null ? { backoff_pct: planned.backoff_pct } : {}),
        ...(p.specialty === 'cardio' ? sessionCardioColumns(cardioTarget(planned)) : {}),
        superset_group: slots[index]?.group ?? null,
      }))
    })
    if (sets.length > 0) unwrap(await supabase.from('session_sets').insert(sets))
  }
  return session
}

/**
 * Étape en cours du bloc Force pour une séance fixe : chaque séance faite qui contient
 * l'exercice Force le fait avancer d'une étape (séance 1, 2, 3…), en comptant les séances
 * terminées de cette séance fixe depuis la date de début du programme.
 * null : pas de bloc Force (programme sans blocs, ou programmation par blocs semaine par semaine).
 * Le champ `week` garde le nom de la colonne en base : c'est le numéro de séance dans le bloc.
 */
export async function currentForceWeek(workout: Workout, athleteId: string, exercises: Pick<WorkoutExercise, 'specialty'>[]) {
  if (workout.block_id !== null || !exercises.some((e) => e.specialty === 'force')) return null
  const [program, blocks, workouts] = await Promise.all([
    supabase.from('programs').select('start_date').eq('id', workout.program_id).single(),
    supabase.from('program_blocks').select('*').eq('program_id', workout.program_id),
    supabase.from('workouts').select('id, block_id').eq('program_id', workout.program_id),
  ])
  const blockList = unwrap(blocks) as ProgramBlock[]
  const workoutList = unwrap(workouts) as Pick<Workout, 'id' | 'block_id'>[]
  if (!usesForceBlocks(blockList, workoutList)) return null
  const done = await sessionsDoneByWorkout(athleteId, [workout.id], (unwrap(program) as Pick<Program, 'start_date'>).start_date)
  const at = sessionInBlocks(blockList, done.get(workout.id) ?? 0)
  if (!at) return null
  const plans = unwrap(
    await supabase.from('force_plans').select('*').eq('block_id', at.block.id).eq('week', at.week),
  ) as ForcePlan[]
  return { blockId: at.block.id, block: at.block, week: at.week, plans }
}

/** Séances terminées par l'athlète pour chaque séance du programme, depuis la date de début (toutes si aucune). */
export async function sessionsDoneByWorkout(athleteId: string, workoutIds: string[], startDate: string | null): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  if (workoutIds.length === 0) return counts
  let done = supabase.from('sessions').select('workout_id')
    .eq('athlete_id', athleteId).not('ended_at', 'is', null).in('workout_id', workoutIds)
  if (startDate) done = done.gte('started_at', startDate)
  for (const row of unwrap(await done) as { workout_id: string }[]) counts.set(row.workout_id, (counts.get(row.workout_id) ?? 0) + 1)
  return counts
}

async function loadMachines(exerciseIds: string[]) {
  const [equipment, links] = await Promise.all([
    supabase.from('equipment').select('*'),
    supabase.from('exercise_equipment').select('*').in('exercise_id', exerciseIds),
  ])
  return { equipment: unwrap(equipment) as Equipment[], links: unwrap(links) as Link[] }
}

/** Séries de la dernière séance terminée de l'athlète, pour chaque exercice. */
export async function lastSessionSets(athleteId: string, exerciseIds: string[]): Promise<Map<string, PreviousSession>> {
  if (exerciseIds.length === 0) return new Map()
  const rows = unwrap(
    await supabase
      .from('session_sets')
      .select('exercise_id, session_id, set_number, weight_kg, reps, rpe, completed_at, sessions!inner(athlete_id, ended_at)')
      .eq('sessions.athlete_id', athleteId)
      .not('sessions.ended_at', 'is', null)
      .eq('done', true)
      .in('exercise_id', exerciseIds)
      .order('completed_at', { ascending: false })
      .limit(1000),
  ) as LastSessionRow[]
  return groupLastSession(rows)
}
