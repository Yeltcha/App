import { backoffReference, backoffWeight, plannedSetLoad, resolvePrepLoads, workPctWeight, type PlannedSet } from './setPlan'
import type { ReferenceMax } from './oneRepMax'
import type { Exercise, Specialty } from './types'
import { gripKey, type GripChoice } from './grips'

/**
 * Clé de l'historique d'un exercice : l'exercice, la marque de la machine et la prise.
 * Une chest press Matrix et une chest press Technogym ont chacune leur dernière performance,
 * comme un tirage vertical en pronation large et le même en supination serrée.
 * Sans marque ni prise précisées : l'exercice seul.
 */
export function historyKey(exerciseId: string, brand: string | null | undefined, grip?: GripChoice | null): string {
  const g = gripKey(grip)
  return `${brand ? `${exerciseId}|${brand}` : exerciseId}${g ? `#${g}` : ''}`
}

/**
 * Marque qui range une série dans l'historique : celle choisie (coach ou séance),
 * sinon la seule marque de la fiche ; null si la machine en a plusieurs et qu'aucune n'est choisie.
 */
export function historyBrand(exercise: Partial<Pick<Exercise, 'requires_equipment' | 'brands'>> | undefined, chosen?: string | null): string | null {
  if (!exercise?.requires_equipment) return null
  return chosen || (exercise.brands?.length === 1 ? exercise.brands[0] : null)
}

/**
 * 1RM de référence pour un exercice fait sur une marque de machine :
 * le 1RM testé de l'exercice s'il y en a un, sinon l'estimation sur cette marque seulement
 * (une chest press Matrix ne donne pas la charge d'une Technogym).
 * Sans marque : la référence de l'exercice.
 */
export function maxFor(maxes: Map<string, ReferenceMax> | undefined, exerciseId: string, brand: string | null | undefined): ReferenceMax | undefined {
  const any = maxes?.get(exerciseId)
  if (!brand || any?.source === 'test') return any
  return maxes?.get(historyKey(exerciseId, brand))
}

/** Une série faite lors de la dernière séance sur l'exercice */
export interface PreviousSet {
  set_number: number
  weight_kg: number
  reps: number
  rpe: number | null
}

export interface PreviousSession {
  session_id: string
  date: string
  sets: PreviousSet[]
}

export interface LastSessionRow {
  exercise_id: string
  session_id: string
  set_number: number
  /** Type de série : les drop sets ne comptent pas comme « la même série la dernière fois » */
  set_kind?: string
  weight_kg: number
  reps: number
  rpe: number | null
  completed_at: string | null
  machine_brand?: string | null
  grip?: GripChoice['grip']
  grip_width?: GripChoice['grip_width']
}

/**
 * Garde, pour chaque exercice, chaque marque et chaque prise (voir historyKey), les séries de la séance
 * la plus récente (rangées du plus récent au plus ancien). Les drop sets sont laissés de côté : la
 * dernière performance se lit série par série (charges préremplies, « la dernière fois »), et une
 * série allégée enchaînée sans repos la fausserait.
 */
export function groupLastSession(rows: LastSessionRow[]): Map<string, PreviousSession> {
  const result = new Map<string, PreviousSession>()
  for (const row of rows) {
    if (row.set_kind === 'drop') continue
    const key = historyKey(row.exercise_id, row.machine_brand, row)
    let entry = result.get(key)
    if (!entry) {
      entry = { session_id: row.session_id, date: (row.completed_at ?? '').slice(0, 10), sets: [] }
      result.set(key, entry)
    }
    if (entry.session_id !== row.session_id) continue
    entry.sets.push({ set_number: row.set_number, weight_kg: Number(row.weight_kg), reps: row.reps, rpe: row.rpe === null ? null : Number(row.rpe) })
  }
  for (const entry of result.values()) entry.sets.sort((a, b) => a.set_number - b.set_number)
  return result
}

/**
 * Changement de marque ou de prise en séance : charges et répétitions des séries pas encore faites
 * (hors drop sets), reprises de la dernière fois avec cette marque et cette prise. Rien sans historique.
 */
export function refillUpdates(
  group: { id: string; set_number: number; done: boolean; set_kind: string }[],
  previous: PreviousSet[] | undefined,
): { id: string; weight_kg: number; reps: number }[] {
  if (!previous?.length) return []
  const last = previous.at(-1)!
  return group.filter((s) => !s.done && s.set_kind !== 'drop').map((s) => {
    const p = previous[s.set_number - 1] ?? last
    return { id: s.id, weight_kg: p.weight_kg, reps: p.reps }
  })
}

/** Série de la dernière fois qui correspond à la série n° index (la dernière faite s'il y en avait moins). */
export function previousSetAt(previous: PreviousSession | undefined, index: number): PreviousSet | undefined {
  return previous?.sets[index] ?? previous?.sets.at(-1)
}

/**
 * Charge préremplie d'une série :
 * - fixée par le coach : toujours prioritaire ;
 * - bodybuilding : la charge de la même série la dernière fois, sinon le calcul au RPE ;
 * - force : le calcul au RPE depuis le 1RM, sinon la dernière charge.
 */
export function prefillWeight(
  specialty: Specialty, planned: PlannedSet, index: number,
  previous: PreviousSession | undefined, max: ReferenceMax | undefined,
): number {
  if (planned.target_weight_kg !== null) return planned.target_weight_kg
  const last = previousSetAt(previous, index)?.weight_kg ?? null
  const fromRpe = plannedSetLoad(planned, specialty, max)
  if (specialty === 'bodybuilding') return last ?? fromRpe ?? 0
  return fromRpe ?? last ?? 0
}

/**
 * Charges préremplies de toutes les séries d'un exercice : prefillWeight pour chacune,
 * sauf un back-off en % qui part de la charge préremplie de sa série de référence,
 * et un échauffement ou une montée en gamme en % qui part de celle de sa série de travail.
 */
export function prefillWeights(
  specialty: Specialty, sets: PlannedSet[],
  previous: PreviousSession | undefined, max: ReferenceMax | undefined,
): number[] {
  const kinds = sets.map((s) => s.kind)
  const own = (i: number, weights: number[]) => {
    const set = sets[i]
    const pct = specialty !== 'cardio' && set.kind === 'backoff' ? set.backoff_pct ?? null : null
    const ref = pct !== null ? backoffReference(kinds, i) : null
    return ref !== null && pct !== null ? backoffWeight(weights[ref], pct) : prefillWeight(specialty, set, i, previous, max)
  }
  if (specialty === 'cardio') return sets.map((_, i) => own(i, []))
  return resolvePrepLoads<number>(sets, own, workPctWeight)
}
