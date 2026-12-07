/**
 * Séries d'un exercice en cours d'édition (champs texte), dans le programme et le bloc Force :
 * lecture, vérification et raccourcis.
 */
import { decimalText, parseDecimal } from './numbers'
import { parseTempo } from './tempo'
import { cardioMinutes, cardioTarget, emptyCardioFields, parseCardioFields, toCardioFields, type CardioFields } from './cardio'
import { backoffReference, isPrepKind, isValidBackoffPct, isValidPct1rm, isValidWorkPct, rampRpe, workReference, type PlannedSet, type SetKind } from './setPlan'

/** Une série en cours d'édition (champs texte) ; en cardio, les objectifs de l'intervalle */
export interface RowState extends CardioFields {
  kind: SetKind; repMin: string; repMax: string; rpe: string; weight: string; tempo: string
  /** Back-off : % de réduction par rapport à la top set */
  pct: string
  /** Charge en % du 1RM */
  pct1rm: string
  /** Échauffement ou montée en gamme : % de la charge de travail (facultatif, absent des anciennes lignes) */
  work?: string
}

/** Série programmée → champs ; `cardio` : objectifs de l'intervalle (les anciennes minutes deviennent un temps). */
export const toRow = (s: PlannedSet, cardio = false): RowState => ({
  ...(cardio ? toCardioFields(cardioTarget(s)) : emptyCardioFields()),
  kind: s.kind, repMin: String(s.rep_min), repMax: s.rep_max == null ? '' : String(s.rep_max),
  rpe: s.target_rpe == null ? '' : String(s.target_rpe), weight: decimalText(s.target_weight_kg), tempo: s.tempo ?? '',
  pct: decimalText(s.backoff_pct), pct1rm: decimalText(s.pct_1rm), work: decimalText(s.work_pct),
})

/** Back-off réglé en % (le champ kg est alors ignoré) */
export const usesPct = (r: RowState) => r.kind === 'backoff' && r.pct.trim() !== ''
/** Échauffement ou montée en gamme en % de la charge de travail (le champ kg est alors ignoré) */
export const usesWorkPct = (r: RowState) => isPrepKind(r.kind) && (r.work ?? '').trim() !== ''
/** Charge en % du 1RM (le champ kg est alors ignoré) */
export const usesPct1rm = (r: RowState) => !usesPct(r) && !usesWorkPct(r) && r.pct1rm.trim() !== ''

/** Lecture d'une ligne pour l'aperçu des charges, sans validation */
export const previewSet = (r: RowState): PlannedSet => ({
  kind: r.kind, rep_min: Number(r.repMin), rep_max: null,
  target_rpe: r.rpe ? Number(r.rpe) : null,
  target_weight_kg: !usesPct(r) && !usesPct1rm(r) && !usesWorkPct(r) && r.weight.trim() ? parseDecimal(r.weight) : null,
  backoff_pct: usesPct(r) ? parseDecimal(r.pct) : null,
  pct_1rm: usesPct1rm(r) ? parseDecimal(r.pct1rm) : null,
  work_pct: usesWorkPct(r) ? parseDecimal(r.work!) : null,
})

/** Lit et vérifie une série ; renvoie le message d'erreur si elle est invalide. */
export function parseRow(r: RowState, index: number, cardio: boolean): PlannedSet | string {
  if (cardio) return parseCardioRow(r, index)
  const min = Number(r.repMin)
  if (!Number.isInteger(min) || min < 1 || min > 100) return `Série ${index + 1} : nombre de ${cardio ? 'minutes' : 'répétitions'} invalide.`
  const maxReps = !cardio && r.repMax ? Number(r.repMax) : null
  if (maxReps !== null && !(maxReps >= min && maxReps <= 100)) return `Série ${index + 1} : le maximum de répétitions doit être supérieur au minimum.`
  const pct = !cardio && usesPct(r) ? parseDecimal(r.pct) : null
  if (!cardio && usesPct(r) && !isValidBackoffPct(pct)) return `Série ${index + 1} : réduction invalide (un pourcentage entre 0 et 100, par exemple 10).`
  const pct1rm = !cardio && usesPct1rm(r) ? parseDecimal(r.pct1rm) : null
  if (!cardio && usesPct1rm(r) && !isValidPct1rm(pct1rm)) return `Série ${index + 1} : % du 1RM invalide (entre 20 et 110, par exemple 80).`
  const workPct = !cardio && usesWorkPct(r) ? parseDecimal(r.work!) : null
  if (!cardio && usesWorkPct(r) && !isValidWorkPct(workPct)) return `Série ${index + 1} : % de la charge de travail invalide (entre 5 et 100, par exemple 60).`
  // Back-off en %, % du 1RM ou % de la charge de travail : la charge se calcule (depuis la top set, le 1RM ou la série de travail)
  const fixedLoad = !cardio && pct === null && pct1rm === null && workPct === null
  const weight = fixedLoad && r.weight.trim() ? parseDecimal(r.weight) : null
  if (fixedLoad && r.weight.trim() && weight === null) return `Série ${index + 1} : charge invalide.`
  const tempo = cardio ? null : parseTempo(r.tempo)
  if (tempo === undefined) return `Série ${index + 1} : tempo invalide (4 temps séparés par des tirets, par exemple 3-1-X-0).`
  return {
    kind: r.kind, rep_min: min, rep_max: maxReps, target_rpe: !cardio && r.rpe ? Number(r.rpe) : null,
    target_weight_kg: weight, tempo, backoff_pct: pct, pct_1rm: pct1rm, work_pct: workPct,
  }
}

/** Intervalle cardio : objectifs seulement (ni charge, ni RPE, ni tempo). */
function parseCardioRow(r: RowState, index: number): PlannedSet | string {
  const t = parseCardioFields(r)
  if (typeof t === 'string') return `Intervalle ${index + 1} : ${t}.`
  return {
    kind: r.kind === 'warmup' ? 'warmup' : 'normal', rep_min: cardioMinutes(t), rep_max: null, target_rpe: null,
    target_weight_kg: null, tempo: null, backoff_pct: null, pct_1rm: null, work_pct: null, ...t,
  }
}

/** Lit toutes les séries et vérifie les back-off ; renvoie le plan ou le message d'erreur. */
export function parseRows(rows: RowState[], cardio: boolean): PlannedSet[] | string {
  const parsed = rows.map((r, i) => parseRow(r, i, cardio))
  const invalid = parsed.find((p): p is string => typeof p === 'string')
  if (invalid) return invalid
  const plan = parsed as PlannedSet[]
  const kinds = plan.map((p) => p.kind)
  const orphan = plan.findIndex((p, i) => p.backoff_pct != null && backoffReference(kinds, i) === null)
  if (orphan >= 0) return `Série ${orphan + 1} : un back-off en % doit venir après une top set (ou une série de travail) qui sert de référence.`
  const lonely = plan.findIndex((p, i) => p.work_pct != null && workReference(kinds, i) === null)
  if (lonely >= 0) return `Série ${lonely + 1} : un échauffement ou une montée en gamme en % doit venir avant une série de travail, dont il prend un pourcentage de la charge.`
  return plan
}

/** Ajuste le nombre de séries : les nouvelles reprennent la dernière (une top set devient back-off, un échauffement une série). */
export function resizeRows(list: RowState[], count: number, model: RowState): RowState[] {
  if (!(count >= 1 && count <= 20)) return list
  if (list.length >= count) return list.slice(0, count)
  const last = list.at(-1) ?? model
  const next: RowState = isPrepKind(last.kind)
    ? { ...model, kind: isPrepKind(model.kind) ? 'normal' : model.kind, work: '' }
    : { ...last, kind: last.kind === 'top' ? 'backoff' : last.kind }
  return [...list, ...Array.from({ length: count - list.length }, () => ({ ...next }))]
}

/** Échauffement et montée en gamme proposés d'office : 50 % × 8, 70 % × 5, 85 % × 3 de la charge de travail */
export const DEFAULT_PREP: { kind: SetKind; reps: number; pct: number }[] = [
  { kind: 'warmup', reps: 8, pct: 50 },
  { kind: 'ramp', reps: 5, pct: 70 },
  { kind: 'ramp', reps: 3, pct: 85 },
]

/** Ligne d'échauffement ou de montée en gamme (reps et % de la charge de travail) */
export function prepRow(kind: SetKind, reps: number, pct: number | null): RowState {
  return {
    ...emptyCardioFields(), kind, repMin: String(reps), repMax: '', rpe: '', weight: '', tempo: '', pct: '', pct1rm: '',
    work: pct === null ? '' : decimalText(pct),
  }
}

/**
 * Sépare les échauffements et montées en gamme du début (préparation) des séries de travail.
 * Sert à rouvrir en réglage simple un exercice « échauffements + N séries identiques ».
 */
export function splitPrep<T extends { kind: SetKind }>(list: T[]): { prep: T[]; work: T[] } {
  let n = 0
  while (n < list.length && isPrepKind(list[n].kind)) n++
  return { prep: list.slice(0, n), work: list.slice(n) }
}

/** Raccourcis de l'éditeur série par série */
export const rowActions = {
  ramp(rows: RowState[]): RowState[] {
    const ramped = rampRpe(rows.map((r) => ({ ...r, target_rpe: r.rpe ? Number(r.rpe) : null })))
    return ramped.map(({ target_rpe, ...r }) => ({ ...r, rpe: target_rpe === null ? '' : String(target_rpe) }))
  },
  sameTempo: (rows: RowState[]): RowState[] => rows.map((r) => ({ ...r, tempo: rows[0]?.tempo ?? '' })),
  /** La première série de travail devient top set, les suivantes back-off (échauffements inchangés) */
  topAndBackoff(rows: RowState[]): RowState[] {
    const first = rows.findIndex((r) => !isPrepKind(r.kind))
    return rows.map((r, i) => (isPrepKind(r.kind) ? r : { ...r, kind: i === first ? 'top' : 'backoff' }))
  },
  /** Ajoute en tête l'échauffement et la montée en gamme type (sans dépasser 20 séries) */
  addPrep(rows: RowState[]): RowState[] {
    const prep = DEFAULT_PREP.map((p) => prepRow(p.kind, p.reps, p.pct)).slice(0, Math.max(0, 20 - rows.length))
    return [...prep, ...rows]
  },
}

const sameWorkSet = (a: PlannedSet, b: PlannedSet) =>
  a.kind === 'normal' && b.kind === 'normal' && a.rep_min === b.rep_min && (a.rep_max ?? null) === (b.rep_max ?? null)
  && (a.target_rpe ?? null) === (b.target_rpe ?? null) && (a.target_weight_kg ?? null) === (b.target_weight_kg ?? null)
  && (a.tempo ?? null) === (b.tempo ?? null) && a.pct_1rm == null && b.pct_1rm == null

/**
 * Plan « échauffements et montées en gamme, puis séries de travail identiques » : il se règle
 * et s'affiche comme des séries identiques, avec leur préparation. null : autre plan.
 */
export function simplePlan(sets: PlannedSet[]): { prep: PlannedSet[]; work: PlannedSet[] } | null {
  const { prep, work } = splitPrep(sets)
  if (prep.length === 0 || work.length === 0 || !work.every((w) => sameWorkSet(w, work[0]))) return null
  return { prep, work }
}
