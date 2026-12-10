/**
 * Séries d'un exercice en cours d'édition (champs texte), dans le programme et le bloc Force :
 * lecture, vérification et raccourcis.
 */
import { decimalText, parseDecimal } from './numbers'
import { parseTempo } from './tempo'
import { cardioMinutes, cardioTarget, emptyCardioFields, parseCardioFields, toCardioFields, type CardioFields } from './cardio'
import { backoffReference, isPrepKind, isValidBackoffPct, isValidPct1rm, isValidWorkPct, rampRpe, workReference, type PlannedSet, type SetKind } from './setPlan'
import { canDrop, dropFields, dropsOf, isValidDropKg, isValidDropPct, MAX_DROPS, sameDrops, type DropPlan } from './dropSet'

/** Drops d'une série en cours d'édition (champs texte) */
export interface DropRow {
  /** Nombre de drops ('' ou '0' : aucun) */
  drops: string
  /** Baisse à chaque drop, dans l'unité choisie */
  dropBy: string
  dropUnit: 'pct' | 'kg'
  /** Répétitions de chaque drop ('' : jusqu'à l'échec) */
  dropReps: string
}

/** Aucun drop ; si on en ajoute : −20 % */
export const emptyDropRow = (): DropRow => ({ drops: '', dropBy: '20', dropUnit: 'pct', dropReps: '' })

/** Drops programmés → champs */
export function toDropRow(plan: DropPlan | null): DropRow {
  if (!plan) return emptyDropRow()
  return {
    drops: String(plan.count),
    dropBy: decimalText(plan.pct ?? plan.kg ?? 20),
    dropUnit: plan.pct === null && plan.kg !== null ? 'kg' : 'pct',
    dropReps: plan.reps === null ? '' : String(plan.reps),
  }
}

/** La ligne a des drops (nombre au moins 1) */
export const hasDrops = (r: Partial<DropRow>) => Number(r.drops || 0) >= 1

/** Lit et vérifie les drops ; null sans drop, sinon le message d'erreur (sans le numéro de série). */
export function parseDrops(r: Partial<DropRow>): DropPlan | null | string {
  if (!(r.drops ?? '').trim() || Number(r.drops) === 0) return null
  const count = Number(r.drops)
  if (!Number.isInteger(count) || count < 1 || count > MAX_DROPS) return `nombre de drops invalide (1 à ${MAX_DROPS}).`
  const by = parseDecimal(r.dropBy ?? '')
  const unit = r.dropUnit ?? 'pct'
  if (unit === 'pct' && !isValidDropPct(by)) return 'baisse des drops invalide (un pourcentage entre 0 et 100, par exemple 20).'
  if (unit === 'kg' && !isValidDropKg(by)) return 'baisse des drops invalide (en kg, par exemple 10).'
  const reps = (r.dropReps ?? '').trim() ? Number(r.dropReps) : null
  if (reps !== null && !(Number.isInteger(reps) && reps >= 1 && reps <= 100)) return 'répétitions des drops invalides (vide : jusqu’à l’échec).'
  return { count, pct: unit === 'pct' ? by : null, kg: unit === 'kg' ? by : null, reps }
}

/** Une série en cours d'édition (champs texte) ; en cardio, les objectifs de l'intervalle */
export interface RowState extends CardioFields, Partial<DropRow> {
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
  ...(cardio ? {} : toDropRow(dropsOf(s))),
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
  if (!Number.isInteger(min) || min < 1 || min > 100) return `Série ${index + 1} : nombre de répétitions invalide.`
  const maxReps = r.repMax ? Number(r.repMax) : null
  if (maxReps !== null && !(maxReps >= min && maxReps <= 100)) return `Série ${index + 1} : le maximum de répétitions doit être supérieur au minimum.`
  const pct = usesPct(r) ? parseDecimal(r.pct) : null
  if (usesPct(r) && !isValidBackoffPct(pct)) return `Série ${index + 1} : réduction invalide (un pourcentage entre 0 et 100, par exemple 10).`
  const pct1rm = usesPct1rm(r) ? parseDecimal(r.pct1rm) : null
  if (usesPct1rm(r) && !isValidPct1rm(pct1rm)) return `Série ${index + 1} : % du 1RM invalide (entre 20 et 110, par exemple 80).`
  const workPct = usesWorkPct(r) ? parseDecimal(r.work!) : null
  if (usesWorkPct(r) && !isValidWorkPct(workPct)) return `Série ${index + 1} : % de la charge de travail invalide (entre 5 et 100, par exemple 60).`
  // Back-off en %, % du 1RM ou % de la charge de travail : la charge se calcule (depuis la top set, le 1RM ou la série de travail)
  const fixedLoad = pct === null && pct1rm === null && workPct === null
  const weight = fixedLoad && r.weight.trim() ? parseDecimal(r.weight) : null
  if (fixedLoad && r.weight.trim() && weight === null) return `Série ${index + 1} : charge invalide.`
  const tempo = parseTempo(r.tempo)
  if (tempo === undefined) return `Série ${index + 1} : tempo invalide (4 temps séparés par des tirets, par exemple 3-1-X-0).`
  // Drops : seulement après une série de travail
  const drops = canDrop(r.kind) ? parseDrops(r) : null
  if (typeof drops === 'string') return `Série ${index + 1} : ${drops}`
  return {
    kind: r.kind, rep_min: min, rep_max: maxReps, target_rpe: r.rpe ? Number(r.rpe) : null,
    target_weight_kg: weight, tempo, backoff_pct: pct, pct_1rm: pct1rm, work_pct: workPct,
    ...(drops ? dropFields(drops) : {}),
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
  /** Drop set sur la dernière série de travail : 1 drop à −20 %, jusqu'à l'échec (s'il n'y en a pas déjà) */
  dropLast(rows: RowState[]): RowState[] {
    const last = rows.findLastIndex((r) => canDrop(r.kind))
    if (last < 0 || hasDrops(rows[last])) return rows
    return rows.map((r, i) => (i === last ? { ...r, ...emptyDropRow(), drops: '1' } : r))
  },
  /** Ajoute en tête l'échauffement et la montée en gamme type (sans dépasser 20 séries) */
  addPrep(rows: RowState[]): RowState[] {
    const prep = DEFAULT_PREP.map((p) => prepRow(p.kind, p.reps, p.pct)).slice(0, Math.max(0, 20 - rows.length))
    return [...prep, ...rows]
  },
}

/** Séries de travail identiques, drops mis à part */
const sameWorkSet = (a: PlannedSet, b: PlannedSet) =>
  a.kind === 'normal' && b.kind === 'normal' && a.rep_min === b.rep_min && (a.rep_max ?? null) === (b.rep_max ?? null)
  && (a.target_rpe ?? null) === (b.target_rpe ?? null) && (a.target_weight_kg ?? null) === (b.target_weight_kg ?? null)
  && (a.tempo ?? null) === (b.tempo ?? null) && a.pct_1rm == null && b.pct_1rm == null

/** Drops du réglage simple : après la dernière série seulement, ou après chaque série */
export type DropScope = 'last' | 'all'

/**
 * Plan « échauffements et montées en gamme, puis séries de travail identiques », avec des drops
 * éventuels après la dernière série ou après chacune : il se règle et s'affiche comme des séries
 * identiques, avec leur préparation et leurs drops. null : autre plan.
 */
export function simplePlan(sets: PlannedSet[]): { prep: PlannedSet[]; work: PlannedSet[]; drops: DropPlan | null; dropScope: DropScope } | null {
  const { prep, work } = splitPrep(sets)
  if (work.length === 0 || !work.every((w) => sameWorkSet(w, work[0]))) return null
  const all = work.map(dropsOf)
  if (all.every((d) => d === null)) return prep.length === 0 ? null : { prep, work, drops: null, dropScope: 'last' }
  if (work.length > 1 && all.every((d) => sameDrops(d, all[0]))) return { prep, work, drops: all[0], dropScope: 'all' }
  if (all.slice(0, -1).every((d) => d === null)) return { prep, work, drops: all.at(-1)!, dropScope: 'last' }
  return null
}

/** Séries de travail identiques avec leurs drops (après la dernière, ou après chacune) */
export function withDrops(work: PlannedSet[], drops: DropPlan | null, scope: DropScope): PlannedSet[] {
  return work.map((w, i) => (drops && (scope === 'all' || i === work.length - 1) ? { ...w, ...dropFields(drops) } : w))
}
