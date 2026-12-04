/**
 * Séries d'un exercice en cours d'édition (champs texte), dans le programme et le bloc Force :
 * lecture, vérification et raccourcis.
 */
import { decimalText, parseDecimal } from './numbers'
import { parseTempo } from './tempo'
import { cardioMinutes, cardioTarget, emptyCardioFields, parseCardioFields, toCardioFields, type CardioFields } from './cardio'
import { backoffReference, isValidBackoffPct, isValidPct1rm, rampRpe, type PlannedSet, type SetKind } from './setPlan'

/** Une série en cours d'édition (champs texte) ; en cardio, les objectifs de l'intervalle */
export interface RowState extends CardioFields {
  kind: SetKind; repMin: string; repMax: string; rpe: string; weight: string; tempo: string
  /** Back-off : % de réduction par rapport à la top set */
  pct: string
  /** Charge en % du 1RM */
  pct1rm: string
}

/** Série programmée → champs ; `cardio` : objectifs de l'intervalle (les anciennes minutes deviennent un temps). */
export const toRow = (s: PlannedSet, cardio = false): RowState => ({
  ...(cardio ? toCardioFields(cardioTarget(s)) : emptyCardioFields()),
  kind: s.kind, repMin: String(s.rep_min), repMax: s.rep_max == null ? '' : String(s.rep_max),
  rpe: s.target_rpe == null ? '' : String(s.target_rpe), weight: decimalText(s.target_weight_kg), tempo: s.tempo ?? '',
  pct: decimalText(s.backoff_pct), pct1rm: decimalText(s.pct_1rm),
})

/** Back-off réglé en % (le champ kg est alors ignoré) */
export const usesPct = (r: RowState) => r.kind === 'backoff' && r.pct.trim() !== ''
/** Charge en % du 1RM (le champ kg est alors ignoré) */
export const usesPct1rm = (r: RowState) => !usesPct(r) && r.pct1rm.trim() !== ''

/** Lecture d'une ligne pour l'aperçu des charges, sans validation */
export const previewSet = (r: RowState): PlannedSet => ({
  kind: r.kind, rep_min: Number(r.repMin), rep_max: null,
  target_rpe: r.rpe ? Number(r.rpe) : null,
  target_weight_kg: !usesPct(r) && !usesPct1rm(r) && r.weight.trim() ? parseDecimal(r.weight) : null,
  backoff_pct: usesPct(r) ? parseDecimal(r.pct) : null,
  pct_1rm: usesPct1rm(r) ? parseDecimal(r.pct1rm) : null,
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
  // Back-off en % ou % du 1RM : la charge se calcule (depuis la top set ou le 1RM)
  const fixedLoad = !cardio && pct === null && pct1rm === null
  const weight = fixedLoad && r.weight.trim() ? parseDecimal(r.weight) : null
  if (fixedLoad && r.weight.trim() && weight === null) return `Série ${index + 1} : charge invalide.`
  const tempo = cardio ? null : parseTempo(r.tempo)
  if (tempo === undefined) return `Série ${index + 1} : tempo invalide (4 temps séparés par des tirets, par exemple 3-1-X-0).`
  return {
    kind: r.kind, rep_min: min, rep_max: maxReps, target_rpe: !cardio && r.rpe ? Number(r.rpe) : null,
    target_weight_kg: weight, tempo, backoff_pct: pct, pct_1rm: pct1rm,
  }
}

/** Intervalle cardio : objectifs seulement (ni charge, ni RPE, ni tempo). */
function parseCardioRow(r: RowState, index: number): PlannedSet | string {
  const t = parseCardioFields(r)
  if (typeof t === 'string') return `Intervalle ${index + 1} : ${t}.`
  return {
    kind: r.kind === 'warmup' ? 'warmup' : 'normal', rep_min: cardioMinutes(t), rep_max: null, target_rpe: null,
    target_weight_kg: null, tempo: null, backoff_pct: null, pct_1rm: null, ...t,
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
  return plan
}

/** Ajuste le nombre de séries : les nouvelles reprennent la dernière (une top set devient back-off). */
export function resizeRows(list: RowState[], count: number, model: RowState): RowState[] {
  if (!(count >= 1 && count <= 20)) return list
  if (list.length >= count) return list.slice(0, count)
  const last = list.at(-1) ?? model
  return [...list, ...Array.from({ length: count - list.length }, () => ({ ...last, kind: last.kind === 'top' ? 'backoff' as const : last.kind }))]
}

/** Raccourcis de l'éditeur série par série */
export const rowActions = {
  ramp(rows: RowState[]): RowState[] {
    const ramped = rampRpe(rows.map((r) => ({ ...r, target_rpe: r.rpe ? Number(r.rpe) : null })))
    return ramped.map(({ target_rpe, ...r }) => ({ ...r, rpe: target_rpe === null ? '' : String(target_rpe) }))
  },
  sameTempo: (rows: RowState[]): RowState[] => rows.map((r) => ({ ...r, tempo: rows[0]?.tempo ?? '' })),
  topAndBackoff: (rows: RowState[]): RowState[] => rows.map((r, i) => ({ ...r, kind: i === 0 ? 'top' : 'backoff' })),
}
