import { roundLoad } from './rpe'
import { isPrepKind } from './setPlan'

interface DropSetSource {
  id: string
  set_number: number
  set_kind: string
  weight_kg: number | string
  reps: number
  rest_sec: number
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
  drop: { set_number: number; weight_kg: number; reps: number; rest_sec: number }
}

/** Ajoute un drop set à la fin de la chaîne de la série `anchor` (série mère + drops déjà ajoutés). */
export function planDropSet<T extends DropSetSource>(group: T[], anchor: T): DropSetChange<T> {
  let end = group.indexOf(anchor)
  while (end + 1 < group.length && group[end + 1].set_kind === 'drop') end += 1
  const chainEnd = group[end]
  return {
    renumber: group.slice(end + 1).map((s) => ({ id: s.id, set_number: s.set_number + 1 })),
    chainEnd,
    drop: {
      set_number: chainEnd.set_number + 1,
      weight_kg: dropWeight(Number(chainEnd.weight_kg)),
      reps: chainEnd.reps,
      // Le repos se prend après le dernier drop, pas entre les séries de la chaîne
      rest_sec: chainEnd.rest_sec,
    },
  }
}
