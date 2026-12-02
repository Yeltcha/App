import { formatKg, formatNumber } from './numbers'
import { formatRpe, loadFromRpe, roundLoad, RPE_VALUES } from './rpe'
import type { ReferenceMax } from './oneRepMax'
import type { Specialty, WorkoutExercise } from './types'

export type SetKind = 'normal' | 'warmup' | 'top' | 'backoff' | 'drop'

/** Types proposés dans le programme (le drop set s'ajoute pendant la séance) */
export const SET_KINDS: SetKind[] = ['normal', 'warmup', 'top', 'backoff']

export const SET_KIND_LABELS: Record<SetKind, string> = {
  normal: 'Série',
  warmup: 'Échauffement',
  top: 'Top set',
  backoff: 'Back-off',
  drop: 'Drop set',
}

/** Une série programmée */
export interface PlannedSet {
  kind: SetKind
  rep_min: number
  rep_max: number | null
  target_rpe: number | null
  target_weight_kg: number | null
  /** Tempo de la série, « 3-1-X-0 » ; absent des anciens plans */
  tempo?: string | null
  /** Back-off : % de charge retiré par rapport à la série de référence (voir backoffReference) */
  backoff_pct?: number | null
}

type PlanSource = Pick<WorkoutExercise,
  'target_sets' | 'rep_min' | 'rep_max' | 'target_rpe' | 'target_weight_kg' | 'set_plan'> & Partial<Pick<WorkoutExercise, 'tempo'>>

/** Les séries d'un exercice programmé : le plan série par série, sinon des séries identiques. */
export function plannedSets(item: PlanSource): PlannedSet[] {
  if (item.set_plan && item.set_plan.length > 0) {
    return item.set_plan.map((s) => ({
      kind: s.kind ?? 'normal',
      rep_min: Number(s.rep_min),
      rep_max: s.rep_max == null ? null : Number(s.rep_max),
      target_rpe: s.target_rpe == null ? null : Number(s.target_rpe),
      target_weight_kg: s.target_weight_kg == null ? null : Number(s.target_weight_kg),
      // Plans enregistrés avant le tempo par série : on reprend celui de l'exercice
      tempo: s.tempo !== undefined ? s.tempo : item.tempo ?? null,
      backoff_pct: s.kind === 'backoff' && s.backoff_pct != null ? Number(s.backoff_pct) : null,
    }))
  }
  return Array.from({ length: item.target_sets }, () => ({
    kind: 'normal' as const,
    rep_min: item.rep_min,
    rep_max: item.rep_max,
    target_rpe: item.target_rpe == null ? null : Number(item.target_rpe),
    target_weight_kg: item.target_weight_kg == null ? null : Number(item.target_weight_kg),
    tempo: item.tempo ?? null,
    backoff_pct: null,
  }))
}

/**
 * Série de référence d'un back-off (son index) : la top set la plus proche avant lui,
 * sinon la dernière série de travail « normale ». null : aucune.
 * Les échauffements, les autres back-off et les drop sets ne servent jamais de référence.
 */
export function backoffReference(kinds: readonly SetKind[], index: number): number | null {
  let fallback: number | null = null
  for (let i = index - 1; i >= 0; i--) {
    if (kinds[i] === 'top') return i
    if (fallback === null && kinds[i] === 'normal') fallback = i
  }
  return fallback
}

/** Charge d'un back-off : la référence moins `pct` %, arrondie à 2,5 kg (0,5 kg pour les petites charges). */
export function backoffWeight(referenceKg: number, pct: number): number {
  const step = referenceKg >= 10 ? 2.5 : 0.5
  return Math.max(0, roundLoad(referenceKg * (1 - pct / 100), step))
}

/** Pourcentage de réduction accepté pour un back-off */
export function isValidBackoffPct(pct: number | null): pct is number {
  return pct !== null && Number.isFinite(pct) && pct > 0 && pct < 100
}

/**
 * Charge de chaque série du plan : comme plannedSetLoad, et pour un back-off en %
 * la charge de sa série de référence moins ce pourcentage (si elle est connue).
 */
export function plannedSetLoads(sets: PlannedSet[], specialty: Specialty, max: ReferenceMax | undefined): (number | null)[] {
  const kinds = sets.map((s) => s.kind)
  const loads: (number | null)[] = []
  sets.forEach((set, i) => {
    const pct = set.kind === 'backoff' ? set.backoff_pct ?? null : null
    const ref = pct !== null && specialty !== 'cardio' ? backoffReference(kinds, i) : null
    const refLoad = ref !== null ? loads[ref] : null
    loads.push(refLoad != null && pct !== null ? backoffWeight(refLoad, pct) : plannedSetLoad(set, specialty, max))
  })
  return loads
}

/** Charge d'une série : fixée par le coach, sinon calculée au RPE depuis le 1RM. */
export function plannedSetLoad(set: PlannedSet, specialty: Specialty, max: ReferenceMax | undefined): number | null {
  if (specialty === 'cardio') return null
  if (set.target_weight_kg !== null) return set.target_weight_kg
  if (set.target_rpe === null || !max) return null
  return loadFromRpe(max.kg, set.rep_min, set.target_rpe)?.kg ?? null
}

/** Montée en RPE : +0,5 par série à partir de la première (7 par défaut), plafonnée à 10. */
export function rampRpe<T extends { target_rpe: number | null; kind: SetKind }>(sets: T[], step = 0.5): T[] {
  const start = sets.find((s) => s.kind !== 'warmup')?.target_rpe ?? 7
  let i = 0
  return sets.map((s) => {
    if (s.kind === 'warmup') return s
    const rpe = Math.min(10, start + step * i++)
    return { ...s, target_rpe: RPE_VALUES.includes(rpe as (typeof RPE_VALUES)[number]) ? rpe : 10 }
  })
}

/** « 5 @ RPE 8, ≈ 112,5 kg » ou « 10 min » pour le cardio. */
export function describeSet(set: PlannedSet, specialty: Specialty, loadKg: number | null): string {
  const reps = set.rep_max ? `${set.rep_min}–${set.rep_max}` : `${set.rep_min}`
  if (specialty === 'cardio') return `${reps} min`
  let text = reps
  if (set.target_rpe !== null) text += ` @ RPE ${formatRpe(set.target_rpe)}`
  if (set.kind === 'backoff' && set.backoff_pct != null) text += `, −${formatNumber(set.backoff_pct)} %`
  if (set.target_weight_kg !== null) text += `, ${formatKg(set.target_weight_kg)}`
  else if (loadKg !== null) text += `, ≈ ${formatKg(loadKg)}`
  return text
}

interface SessionBackoffSource {
  id: string
  set_kind: SetKind
  backoff_pct: number | string | null
  done: boolean
}

/**
 * Pendant la séance : quand la charge de la série `changedId` passe à `weightKg`,
 * nouvelles charges des back-off en % pas encore faits qui la prennent pour référence.
 */
export function backoffUpdates<T extends SessionBackoffSource>(group: T[], changedId: string, weightKg: number): { id: string; weight_kg: number }[] {
  const kinds = group.map((s) => s.set_kind)
  const changed = group.findIndex((s) => s.id === changedId)
  if (changed < 0) return []
  return group.flatMap((s, i) =>
    i > changed && !s.done && s.set_kind === 'backoff' && s.backoff_pct !== null && backoffReference(kinds, i) === changed
      ? [{ id: s.id, weight_kg: backoffWeight(weightKg, Number(s.backoff_pct)) }]
      : [])
}
