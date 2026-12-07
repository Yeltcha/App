import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from './supabase'
import type { Session, SessionSet, Workout, WorkoutExercise } from './types'
import { loadBlockSteps } from './forceBlocks'
import { referenceMaxes } from './oneRepMax'
import { plannedSets } from './setPlan'
import { cardioTarget, sessionCardioColumns } from './cardio'
import { groupLastSession, prefillWeights, previousSetAt, type LastSessionRow, type PreviousSession } from './lastSession'
import { resolveMachine, type Link } from './machines'
import { supersetSlots } from './superset'
import type { Equipment } from './types'

export const ACTIVE_SESSION_KEY = ['active-session'] as const

/** Nom par défaut d'une séance libre */
export const FREE_SESSION_NAME = 'Séance libre'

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

export const sessionSetsKey = (sessionId: string) => ['session-sets', sessionId]

/** Séries d'une séance, dans l'ordre des exercices (partagé par la séance et la barre de navigation). */
export function useSessionSets(sessionId: string | undefined) {
  return useQuery({
    queryKey: sessionSetsKey(sessionId ?? ''),
    enabled: Boolean(sessionId),
    queryFn: async () =>
      unwrap(
        await supabase.from('session_sets').select('*').eq('session_id', sessionId!)
          .order('exercise_position').order('set_number'),
      ) as SessionSet[],
  })
}

interface StartOptions {
  athleteId: string
  gymId: string | null
  workout?: Workout | null
  /** Nom choisi pour une séance libre (vide = « Séance libre ») */
  name?: string
}

/** Démarre une séance (programmée ou libre) et prépare ses séries. */
export async function startSession({ athleteId, gymId, workout, name }: StartOptions): Promise<Session> {
  const session = unwrap(
    await supabase
      .from('sessions')
      .insert({
        athlete_id: athleteId,
        gym_id: gymId,
        workout_id: workout?.id ?? null,
        name: workout?.name ?? (name?.trim() || FREE_SESSION_NAME),
      })
      .select()
      .single(),
  ) as Session

  if (workout) {
    const base = unwrap(
      await supabase.from('workout_exercises').select('*').eq('workout_id', workout.id).order('position'),
    ) as WorkoutExercise[]
    // Exercices qui suivent un bloc Force : les séries de la prochaine séance du bloc de l'athlète
    const { exercises: planned, steps: blockSteps } = await loadBlockSteps(base, athleteId)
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
      // un back-off en % part de la charge de sa top set, un échauffement en % de celle de sa série de travail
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
        // Échauffement ou montée en gamme en % : sa charge suivra celle de la série de travail
        ...(p.specialty !== 'cardio' && planned.work_pct != null ? { work_pct: planned.work_pct } : {}),
        ...(p.specialty === 'cardio' ? sessionCardioColumns(cardioTarget(planned)) : {}),
        superset_group: slots[index]?.group ?? null,
        // Bloc Force : la séance du bloc faite (la progression avance à la fin de la séance)
        ...(blockSteps.has(p.id) ? { force_block_id: blockSteps.get(p.id)!.block.id, force_step: blockSteps.get(p.id)!.step } : {}),
      }))
    })
    if (sets.length > 0) unwrap(await supabase.from('session_sets').insert(sets))
  }
  return session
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
