/**
 * Blocs Force réutilisables : un exercice et son protocole séance par séance.
 * Le bloc s'ajoute dans une séance de programme comme un exercice ; à chaque fois
 * que l'athlète le fait, il passe à la séance suivante du bloc. Un bloc qui boucle
 * revient à la séance 1 après la dernière ; sinon la dernière séance se répète.
 */
import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from './supabase'
import { plannedSets, type PlannedSet } from './setPlan'

/** Une séance du bloc */
export interface ForceBlockStep {
  set_plan: PlannedSet[]
  notes: string | null
  /** Séance de test du 1RM : le résultat validé devient le 1RM testé de l'athlète */
  test_1rm: boolean
}

export interface ForceBlock {
  id: string
  name: string
  exercise_id: string
  loops: boolean
  rest_sec: number
  notes: string | null
  steps: ForceBlockStep[]
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface ForceBlockProgress {
  athlete_id: string
  block_id: string
  /** Prochaine séance du bloc (1 = la première) */
  next_step: number
  /** Tours terminés (bloc qui boucle) */
  laps: number
  updated_at: string
}

/** Nombre maximal de séances d'un bloc (contrainte de la base) */
export const MAX_STEPS = 60

/** Séances lues depuis la base : séries normalisées comme ailleurs dans l'app. */
export function readSteps(raw: unknown): ForceBlockStep[] {
  if (!Array.isArray(raw)) return []
  return raw.map((s: Partial<ForceBlockStep>) => ({
    set_plan: plannedSets({ target_sets: 0, rep_min: 0, rep_max: null, target_rpe: null, target_weight_kg: null, set_plan: s.set_plan ?? [] }),
    notes: s.notes ?? null,
    test_1rm: Boolean(s.test_1rm),
  }))
}

/** Séance du bloc à faire (1 à N) d'après la progression enregistrée ; bornée à la dernière. */
export function stepToDo(block: Pick<ForceBlock, 'steps'>, progress: Pick<ForceBlockProgress, 'next_step'> | null | undefined): number {
  const total = block.steps.length
  if (total === 0) return 1
  return Math.min(Math.max(progress?.next_step ?? 1, 1), total)
}

/**
 * Séance suivante après avoir fait la séance `step` (même règle que la base) :
 * retour à 1 si le bloc boucle, sinon la dernière se répète.
 */
export function stepAfter(block: Pick<ForceBlock, 'steps' | 'loops'>, step: number): { next: number; lapDone: boolean } {
  const total = block.steps.length
  if (step < total) return { next: step + 1, lapDone: false }
  return block.loops ? { next: 1, lapDone: true } : { next: Math.max(total, 1), lapDone: false }
}

/** Séance par défaut d'un nouveau bloc : 3 × 5 à 75 % du 1RM */
export function defaultStep(): ForceBlockStep {
  const set: PlannedSet = { kind: 'normal', rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: null, tempo: null, backoff_pct: null, pct_1rm: 75 }
  return { set_plan: [set, { ...set }, { ...set }], notes: null, test_1rm: false }
}

/** Séance de test du 1RM : montée puis une tentative à 100 % */
export function testStep(): ForceBlockStep {
  const base = { rep_max: null, target_rpe: null, target_weight_kg: null, tempo: null, backoff_pct: null }
  return {
    set_plan: [
      { ...base, kind: 'warmup', rep_min: 3, pct_1rm: 70 },
      { ...base, kind: 'warmup', rep_min: 1, pct_1rm: 85 },
      { ...base, kind: 'warmup', rep_min: 1, pct_1rm: 92.5 },
      { ...base, kind: 'top', rep_min: 1, pct_1rm: 100 },
    ],
    notes: 'Test 1RM : valide ta meilleure barre réussie en fin de séance.',
    test_1rm: true,
  }
}

export function useForceBlocks() {
  return useQuery({
    queryKey: ['force-blocks'],
    queryFn: async () => {
      const rows = unwrap(await supabase.from('force_blocks').select('*').order('name')) as ForceBlock[]
      return rows.map((b) => ({ ...b, steps: readSteps(b.steps) }))
    },
  })
}

export function useForceBlock(id: string | undefined) {
  return useQuery({
    queryKey: ['force-block', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const b = unwrap(await supabase.from('force_blocks').select('*').eq('id', id!).single()) as ForceBlock
      return { ...b, steps: readSteps(b.steps) }
    },
  })
}
