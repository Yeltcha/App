import { roundLoad } from './rpe'
import { isPrepKind } from './setPlan'

interface DropSetSource {
  id: string
  set_number: number
  set_kind: string
  weight_kg: number | string
  reps: number
  rest_sec: number
  drop_pct?: number | string | null
  drop_kg?: number | string | null
}

/** Part de la charge retirée à chaque drop set. */
export const DROP_RATIO = 0.8

/** Charge proposée pour un drop set : −20 %, arrondie à 2,5 kg (0,5 kg pour les petites charges). */
export function dropWeight(weightKg: number): number {
  const step = weightKg >= 10 ? 2.5 : 0.5
  return Math.max(0, roundLoad(weightKg * DROP_RATIO, step))
}

/** Repère affiché d'une série */
export interface SetLabel {
  /** Numéro de la série de travail, ou de l'échauffement / montée en gamme parmi ceux de l'exercice */
  number: number
  /** Drop set : son rang dans la chaîne de sa série ; null sinon */
  drop: number | null
  /** Échauffement ou montée en gamme */
  prep: boolean
  /** Rang parmi toutes les séries hors drops (pour retrouver la même série la dernière fois) */
  seq: number
}

/**
 * Numéro affiché de chaque série : les séries de travail sont numérotées à partir de 1,
 * les échauffements et montées en gamme à part, les drops suivent leur série.
 */
export function setLabels<T extends { id: string; set_kind: string }>(group: T[]): Map<string, SetLabel> {
  const labels = new Map<string, SetLabel>()
  let number = 0
  let prep = 0
  let seq = 0
  let drop = 0
  for (const s of group) {
    if (s.set_kind === 'drop' && number > 0) {
      drop += 1
      labels.set(s.id, { number, drop, prep: false, seq })
    } else if (isPrepKind(s.set_kind)) {
      prep += 1
      seq += 1
      labels.set(s.id, { number: prep, drop: null, prep: true, seq })
    } else {
      number += 1
      seq += 1
      drop = 0
      labels.set(s.id, { number, drop: null, prep: false, seq })
    }
  }
  return labels
}

export interface DropSetChange<T> {
  /** Séries à décaler d'un cran pour faire de la place */
  renumber: { id: string; set_number: number }[]
  /** Dernière série de la chaîne actuelle : plus de repos après elle */
  chainEnd: T
  /** Valeurs du nouveau drop set */
  drop: { set_number: number; weight_kg: number; reps: number; rest_sec: number; drop_pct?: number; drop_kg?: number }
}

/** Ajoute un drop set à la fin de la chaîne de la série `anchor` (série mère + drops déjà ajoutés). */
export function planDropSet<T extends DropSetSource>(group: T[], anchor: T): DropSetChange<T> {
  let end = group.indexOf(anchor)
  while (end + 1 < group.length && group[end + 1].set_kind === 'drop') end += 1
  const chainEnd = group[end]
  // Drop programmé par le coach : le suivant reprend la même baisse
  const pct = chainEnd.set_kind === 'drop' && chainEnd.drop_pct != null ? Number(chainEnd.drop_pct) : null
  const kg = chainEnd.set_kind === 'drop' && pct === null && chainEnd.drop_kg != null ? Number(chainEnd.drop_kg) : null
  return {
    renumber: group.slice(end + 1).map((s) => ({ id: s.id, set_number: s.set_number + 1 })),
    chainEnd,
    drop: {
      set_number: chainEnd.set_number + 1,
      weight_kg: dropStepWeight(Number(chainEnd.weight_kg), pct, kg),
      ...(pct !== null ? { drop_pct: pct } : kg !== null ? { drop_kg: kg } : {}),
      reps: chainEnd.reps,
      // Le repos se prend après le dernier drop, pas entre les séries de la chaîne
      rest_sec: chainEnd.rest_sec,
    },
  }
}

/* ------------------------------------------------------------------ */
/* Drop sets programmés par le coach                                   */
/* ------------------------------------------------------------------ */

/** Drops au plus après une série programmée */
export const MAX_DROPS = 5

/** Drop sets programmés après une série de travail */
export interface DropPlan {
  /** Nombre de drops enchaînés (1 à MAX_DROPS) */
  count: number
  /** Baisse de charge à chaque drop : en % de la charge précédente… */
  pct: number | null
  /** … ou en kg (l'un ou l'autre ; aucun des deux : −20 %) */
  kg: number | null
  /** Répétitions de chaque drop ; null = jusqu'à l'échec */
  reps: number | null
}

/** Champs des drops dans une série programmée (set_plan, en JSON) */
export interface DropFields {
  drop_count?: number | null
  drop_pct?: number | null
  drop_kg?: number | null
  drop_reps?: number | null
}

/** Une série de ce type peut être suivie de drops (pas l'échauffement ni la montée en gamme) */
export const canDrop = (kind: string): boolean => kind === 'normal' || kind === 'top' || kind === 'backoff'

/** Baisse en % acceptée pour un drop */
export function isValidDropPct(pct: number | null): pct is number {
  return pct !== null && Number.isFinite(pct) && pct > 0 && pct < 100
}

/** Baisse en kg acceptée pour un drop */
export function isValidDropKg(kg: number | null): kg is number {
  return kg !== null && Number.isFinite(kg) && kg > 0 && kg <= 500
}

/** Drops d'une série programmée ; null s'il n'y en a pas. */
export function dropsOf(set: { kind?: string } & DropFields): DropPlan | null {
  const count = Number(set.drop_count ?? 0)
  if (!(count >= 1) || (set.kind !== undefined && !canDrop(set.kind))) return null
  return {
    count: Math.min(MAX_DROPS, Math.round(count)),
    pct: set.drop_pct != null ? Number(set.drop_pct) : null,
    kg: set.drop_pct == null && set.drop_kg != null ? Number(set.drop_kg) : null,
    reps: set.drop_reps != null ? Number(set.drop_reps) : null,
  }
}

/** Champs à enregistrer dans le plan pour ces drops (tous à null sans drop) */
export function dropFields(plan: DropPlan | null): Required<DropFields> {
  return plan
    ? { drop_count: plan.count, drop_pct: plan.pct, drop_kg: plan.pct === null ? plan.kg : null, drop_reps: plan.reps }
    : { drop_count: null, drop_pct: null, drop_kg: null, drop_reps: null }
}

export const sameDrops = (a: DropPlan | null, b: DropPlan | null): boolean =>
  a === b || (a !== null && b !== null && a.count === b.count && a.pct === b.pct && a.kg === b.kg && a.reps === b.reps)

/**
 * Charge d'un drop à partir de la charge précédente de la chaîne :
 * moins `pct` % (arrondi à 2,5 kg, 0,5 kg pour les petites charges), ou moins `kg`, sinon −20 %.
 */
export function dropStepWeight(previousKg: number, pct: number | null | undefined, kg: number | null | undefined): number {
  if (pct != null) {
    const step = previousKg >= 10 ? 2.5 : 0.5
    return Math.max(0, roundLoad(previousKg * (1 - Number(pct) / 100), step))
  }
  if (kg != null) return Math.max(0, Math.round((previousKg - Number(kg)) * 100) / 100)
  return dropWeight(previousKg)
}

/** Charges des drops d'une série dont la charge est `parentKg`, de proche en proche. */
export function dropWeights(parentKg: number, plan: DropPlan): number[] {
  const out: number[] = []
  let kg = parentKg
  for (let i = 0; i < plan.count; i++) {
    kg = dropStepWeight(kg, plan.pct, plan.kg)
    out.push(kg)
  }
  return out
}

const decimal = (n: number) => String(n).replace('.', ',')

/** Baisse d'un drop en clair : « −20 % », « −10 kg » */
export function dropStepLabel(pct: number | null | undefined, kg: number | null | undefined): string {
  if (pct != null) return `−${decimal(Number(pct))} %`
  if (kg != null) return `−${decimal(Number(kg))} kg`
  return '−20 %'
}

/** « 2 drops à −20 %, 10 reps » ; « 1 drop à −10 kg, jusqu'à l'échec » */
export function describeDrops(plan: DropPlan): string {
  return `${plan.count} drop${plan.count > 1 ? 's' : ''} à ${dropStepLabel(plan.pct, plan.kg)}${plan.pct === null && plan.kg === null ? '' : ' chacun'}, ${plan.reps === null ? 'jusqu’à l’échec' : `${plan.reps} reps`}`
}

interface DropChainSet {
  id: string
  set_kind: string
  done: boolean
  weight_kg: number | string
  drop_pct?: number | string | null
  drop_kg?: number | string | null
}

/**
 * Pendant la séance : la charge de la série `changedId` passe à `weightKg`.
 * Les drops programmés qui la suivent (pas encore faits) suivent de proche en proche.
 * On s'arrête au premier drop fait ou sans baisse programmée (ajouté à la main).
 */
export function dropChainUpdates<T extends DropChainSet>(group: T[], changedId: string, weightKg: number): { id: string; weight_kg: number }[] {
  const start = group.findIndex((s) => s.id === changedId)
  if (start < 0) return []
  const out: { id: string; weight_kg: number }[] = []
  let kg = weightKg
  for (let j = start + 1; j < group.length && group[j].set_kind === 'drop'; j++) {
    const s = group[j]
    if (s.done || (s.drop_pct == null && s.drop_kg == null)) break
    kg = dropStepWeight(kg, s.drop_pct == null ? null : Number(s.drop_pct), s.drop_kg == null ? null : Number(s.drop_kg))
    out.push({ id: s.id, weight_kg: kg })
  }
  return out
}

/** Séries d'une séance préparées depuis une série programmée et ses drops */
export interface ExpandedSet {
  /** null : la série programmée elle-même ; sinon le rang du drop (1, 2…) */
  drop: number | null
  weight_kg: number
  /** Répétitions du drop (null : celles de la série, l'athlète note ce qu'il a fait) */
  reps: number | null
  drop_pct: number | null
  drop_kg: number | null
  /** Repos après cette ligne : aucun avant un drop, le repos normal après le dernier */
  rest_sec: number
}

/** La série et ses drops, prêts à devenir des lignes de séance. */
export function expandDrops(parentKg: number, plan: DropPlan | null, restSec: number): ExpandedSet[] {
  if (!plan) return [{ drop: null, weight_kg: parentKg, reps: null, drop_pct: null, drop_kg: null, rest_sec: restSec }]
  const weights = dropWeights(parentKg, plan)
  return [
    { drop: null, weight_kg: parentKg, reps: null, drop_pct: null, drop_kg: null, rest_sec: 0 },
    ...weights.map((kg, i) => ({
      drop: i + 1, weight_kg: kg, reps: plan.reps, drop_pct: plan.pct, drop_kg: plan.kg,
      rest_sec: i === weights.length - 1 ? restSec : 0,
    })),
  ]
}

/**
 * Ajoute aux changements de charge `updates` ceux des drops programmés qui suivent chaque série changée
 * (voir dropChainUpdates). Les changements donnés restent en tête, dans le même ordre.
 */
export function withDropChains<T extends DropChainSet>(group: T[], updates: { id: string; weight_kg: number }[]): { id: string; weight_kg: number }[] {
  const out = [...updates]
  const seen = new Set(updates.map((u) => u.id))
  for (const u of updates) {
    for (const d of dropChainUpdates(group, u.id, u.weight_kg)) {
      if (!seen.has(d.id)) {
        seen.add(d.id)
        out.push(d)
      }
    }
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Drop sets dans le volume et les statistiques                        */
/* ------------------------------------------------------------------ */

interface CountedSet {
  set_kind: string
  done: boolean
  weight_kg: number | string
  reps: number
}

/** Séries faites d'une séance, les drops à part */
export interface SetTotals {
  /** Séries faites hors drops : une série et ses drops comptent pour une */
  sets: number
  /** Drops faits */
  drops: number
  /** Volume total (charge × reps), drops compris */
  volumeKg: number
  /** Part du volume faite en drops */
  dropVolumeKg: number
}

/** Comptes d'une séance, comme la vue session_summaries. */
export function setTotals(sets: CountedSet[]): SetTotals {
  const out: SetTotals = { sets: 0, drops: 0, volumeKg: 0, dropVolumeKg: 0 }
  for (const s of sets) {
    if (!s.done) continue
    const volume = Number(s.weight_kg) * s.reps
    out.volumeKg += volume
    if (s.set_kind === 'drop') {
      out.drops += 1
      out.dropVolumeKg += volume
    } else {
      out.sets += 1
    }
  }
  return out
}

/** Part des drops dans le volume, en % arrondi ; null sans drops ni volume. */
export function dropShare(volumeKg: number | string, dropVolumeKg: number | string): number | null {
  const total = Number(volumeKg)
  const drop = Number(dropVolumeKg)
  if (!(total > 0) || !(drop > 0)) return null
  return Math.max(1, Math.round((drop / total) * 100))
}

/** « 1 drop », « 3 drops » */
export const dropsLabel = (count: number): string => `${count} drop${count > 1 ? 's' : ''}`
