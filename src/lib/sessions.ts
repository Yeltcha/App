import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from './supabase'
import type { Exercise, Session, SessionSet, Workout, WorkoutExercise } from './types'
import { loadBlockSteps } from './forceBlocks'
import { maxFor, referenceMaxes } from './oneRepMax'
import { plannedSets } from './setPlan'
import { cardioTarget, sessionCardioColumns } from './cardio'
import { groupLastSession, historyBrand, historyKey, prefillWeights, previousSetAt, type LastSessionRow, type PreviousSession } from './lastSession'
import { supersetSlots } from './superset'
import { dropsOf, expandDrops } from './dropSet'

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
  workout?: Workout | null
  /** Nom choisi pour une séance libre (vide = « Séance libre ») */
  name?: string
}

/** Démarre une séance (programmée ou libre) et prépare ses séries. */
export async function startSession({ athleteId, workout, name }: StartOptions): Promise<Session> {
  const session = unwrap(
    await supabase
      .from('sessions')
      .insert({
        athlete_id: athleteId,
        workout_id: workout?.id ?? null,
        name: workout?.name ?? (name?.trim() || FREE_SESSION_NAME),
      })
      .select()
      .single(),
  ) as Session

  if (workout) {
    // Si la préparation des séries échoue (réseau coupé en salle), on retire la séance vide :
    // sinon elle resterait « en cours » et bloquerait toute nouvelle tentative.
    try {
      await prepareSets(session, workout, athleteId)
    } catch (err) {
      await supabase.from('sessions').delete().eq('id', session.id)
      throw err
    }
  }
  return session
}

/** Séries d'une séance programmée : exercices, bloc Force, charges préremplies. */
async function prepareSets(session: Session, workout: Workout, athleteId: string) {
  const base = unwrap(
    await supabase.from('workout_exercises').select('*').eq('workout_id', workout.id).order('position'),
  ) as WorkoutExercise[]
  // Exercices qui suivent un bloc Force : les séries de la prochaine séance du bloc de l'athlète
  const { exercises: planned, steps: blockSteps } = await loadBlockSteps(base, athleteId)
  const ids = planned.map((p) => p.exercise_id)
  const needsMax = planned.filter((p) => plannedSets(p).some((s) => (s.target_rpe !== null || s.pct_1rm != null) && s.target_weight_kg === null))
    .map((p) => p.exercise_id)
  const [last, maxes, fiches] = await Promise.all([
    lastSessionSets(athleteId, ids),
    referenceMaxes(athleteId, needsMax),
    ids.length ? supabase.from('exercises').select('id, requires_equipment, brands').in('id', ids) : Promise.resolve({ data: [], error: null }),
  ])
  const exercises = new Map((unwrap(fiches) as Pick<Exercise, 'id' | 'requires_equipment' | 'brands'>[]).map((e) => [e.id, e]))
  const slots = supersetSlots(planned)
  const sets: Partial<SessionSet>[] = planned.flatMap((p, index) => {
    const list = plannedSets(p)
    // Charges préremplies, modifiables : voir prefillWeight (dernière fois en bodybuilding, RPE en force),
    // un back-off en % part de la charge de sa top set, un échauffement en % de celle de sa série de travail
    // Dernière performance sur la même machine et avec la même prise : même exercice, même marque, même prise
    const brand = historyBrand(exercises.get(p.exercise_id), p.machine_brand)
    const previous = last.get(historyKey(p.exercise_id, brand, p))
    // 1RM de référence : estimé sur la même marque de machine (un 1RM testé vaut pour toutes)
    const weights = prefillWeights(p.specialty, list, previous, maxFor(maxes, p.exercise_id, brand))
    const common = {
      session_id: session.id,
      exercise_id: p.exercise_id,
      exercise_position: index,
      specialty: p.specialty,
      superset_group: slots[index]?.group ?? null,
      // Machine : position et marque par défaut du coach, présélectionnées (modifiables par le menu Options)
      machine_position: p.machine_position ?? null,
      machine_brand: p.machine_brand ?? null,
      // Prise programmée (triset sur un même exercice avec trois prises, par exemple)
      grip: p.grip ?? null,
      grip_width: p.grip_width ?? null,
      // Bloc Force : la séance du bloc faite (la progression avance à la fin de la séance)
      ...(blockSteps.has(p.id) ? { force_block_id: blockSteps.get(p.id)!.block.id, force_step: blockSteps.get(p.id)!.step } : {}),
    }
    const rows: Partial<SessionSet>[] = []
    list.forEach((planned, i) => {
      // Bodybuilding : les reps de la dernière fois, pour chercher à battre sa perf
      // Cardio : pas de répétitions, le réalisé se saisit en temps, distance, calories ou watts
      const reps = p.specialty === 'cardio' ? 0
        : p.specialty === 'bodybuilding' && planned.target_weight_kg === null ? previousSetAt(previous, i)?.reps ?? planned.rep_min : planned.rep_min
      // Drops programmés : enchaînés juste après la série, sans repos, charge en baisse de proche en proche
      const chain = expandDrops(weights[i], p.specialty === 'cardio' ? null : dropsOf(planned), p.rest_sec)
      for (const line of chain) {
        rows.push({
          ...common,
          set_number: rows.length + 1,
          reps: line.drop === null ? reps : line.reps ?? reps,
          weight_kg: line.weight_kg,
          rest_sec: line.rest_sec,
          // Drop « jusqu'à l'échec » : RPE 10 visé ; drop avec des reps : pas de RPE
          target_rpe: p.specialty === 'cardio' ? null : line.drop === null ? planned.target_rpe : line.reps === null ? 10 : null,
          tempo: p.specialty === 'cardio' ? null : planned.tempo ?? null,
          set_kind: line.drop === null ? planned.kind : 'drop',
          ...(line.drop !== null ? { drop_pct: line.drop_pct, drop_kg: line.drop_kg } : {}),
          // Back-off en % : sa charge suivra celle de sa top set
          ...(line.drop === null && p.specialty !== 'cardio' && planned.backoff_pct != null ? { backoff_pct: planned.backoff_pct } : {}),
          // Échauffement ou montée en gamme en % : sa charge suivra celle de la série de travail
          ...(line.drop === null && p.specialty !== 'cardio' && planned.work_pct != null ? { work_pct: planned.work_pct } : {}),
          ...(p.specialty === 'cardio' ? sessionCardioColumns(cardioTarget(planned)) : {}),
        })
      }
    })
    return rows
  })
  if (sets.length > 0) unwrap(await supabase.from('session_sets').insert(sets))
}

/** Séries de la dernière séance terminée de l'athlète (hors drop sets), pour chaque exercice, chaque marque et chaque prise (clé : historyKey). */
export async function lastSessionSets(athleteId: string, exerciseIds: string[]): Promise<Map<string, PreviousSession>> {
  if (exerciseIds.length === 0) return new Map()
  const rows = unwrap(
    await supabase
      .from('session_sets')
      .select('exercise_id, session_id, set_number, set_kind, weight_kg, reps, rpe, completed_at, machine_brand, grip, grip_width, sessions!inner(athlete_id, ended_at)')
      .eq('sessions.athlete_id', athleteId)
      .not('sessions.ended_at', 'is', null)
      .eq('done', true)
      .in('exercise_id', exerciseIds)
      .order('completed_at', { ascending: false })
      .limit(1000),
  ) as LastSessionRow[]
  return groupLastSession(rows)
}
