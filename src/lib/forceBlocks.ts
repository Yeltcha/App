/**
 * Blocs Force réutilisables : un exercice et son protocole séance par séance.
 * Le bloc s'ajoute dans une séance de programme comme un exercice ; à chaque fois
 * que l'athlète le fait, il passe à la séance suivante du bloc. Un bloc qui boucle
 * revient à la séance 1 après la dernière ; sinon la dernière séance se répète.
 */
import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from './supabase'
import { formatKg, formatNumber } from './numbers'
import { formatRpe } from './rpe'
import { planSummary, plannedSets, type PlannedSet } from './setPlan'
import type { WorkoutExercise } from './types'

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

/** Séance du bloc prévue pour un exercice de séance */
export interface BlockStepInfo {
  block: ForceBlock
  /** Séance du bloc (1 à N) */
  step: number
  total: number
}

/**
 * Exercices d'une séance programmée pour un athlète : chaque exercice qui suit un bloc
 * Force prend les séries et les consignes de sa prochaine séance du bloc.
 * `steps` donne, par exercice programmé (id), le bloc et la séance du bloc.
 */
export function withBlockSteps<T extends Pick<WorkoutExercise, 'id' | 'force_block_id' | 'exercise_id' | 'specialty' | 'notes' | 'set_plan' | 'rest_sec'>>(
  exercises: T[], blocks: Map<string, ForceBlock>, progress: Map<string, Pick<ForceBlockProgress, 'next_step'>>,
): { exercises: T[]; steps: Map<string, BlockStepInfo> } {
  const steps = new Map<string, BlockStepInfo>()
  const list = exercises.map((e) => {
    const block = e.force_block_id ? blocks.get(e.force_block_id) : undefined
    if (!block || block.steps.length === 0) return e
    const step = stepToDo(block, progress.get(block.id))
    const plan = block.steps[step - 1]
    steps.set(e.id, { block, step, total: block.steps.length })
    if (plan.set_plan.length === 0) return e
    return {
      ...e, ...planSummary(plan.set_plan), exercise_id: block.exercise_id, specialty: 'force' as const, rest_sec: block.rest_sec,
      set_plan: plan.set_plan, notes: plan.notes ?? block.notes ?? e.notes,
    }
  })
  return { exercises: list, steps }
}

/** Charge les blocs Force des exercices et la progression de l'athlète, puis applique withBlockSteps. */
export async function loadBlockSteps<T extends Pick<WorkoutExercise, 'id' | 'force_block_id' | 'exercise_id' | 'specialty' | 'notes' | 'set_plan' | 'rest_sec'>>(
  exercises: T[], athleteId: string,
) {
  const ids = [...new Set(exercises.map((e) => e.force_block_id).filter((id): id is string => Boolean(id)))]
  if (ids.length === 0) return { exercises, steps: new Map<string, BlockStepInfo>() }
  const [blocks, progress] = await Promise.all([
    supabase.from('force_blocks').select('*').in('id', ids),
    supabase.from('force_block_progress').select('*').eq('athlete_id', athleteId).in('block_id', ids),
  ])
  const blockMap = new Map((unwrap(blocks) as ForceBlock[]).map((b) => [b.id, { ...b, steps: readSteps(b.steps) }]))
  const progressMap = new Map((unwrap(progress) as ForceBlockProgress[]).map((p) => [p.block_id, p]))
  return withBlockSteps(exercises, blockMap, progressMap)
}

const sameSet = (a: PlannedSet, b: PlannedSet) =>
  a.kind === b.kind && a.rep_min === b.rep_min && (a.rep_max ?? null) === (b.rep_max ?? null)
  && (a.target_rpe ?? null) === (b.target_rpe ?? null) && (a.target_weight_kg ?? null) === (b.target_weight_kg ?? null)
  && (a.pct_1rm ?? null) === (b.pct_1rm ?? null) && (a.backoff_pct ?? null) === (b.backoff_pct ?? null)

/**
 * Résumé court d'une séance du bloc : les séries identiques qui se suivent sont
 * regroupées, par exemple « 1 × 3 à 87,5 % » puis « 3 × 5 −10 % ». Les échauffements sont omis.
 */
export function forcePlanLines(plan: PlannedSet[]): string[] {
  const lines: { set: PlannedSet; count: number }[] = []
  for (const set of plan) {
    if (set.kind === 'warmup') continue
    const last = lines.at(-1)
    if (last && sameSet(last.set, set)) last.count++
    else lines.push({ set, count: 1 })
  }
  return lines.map(({ set, count }) => {
    const reps = set.rep_max ? `${set.rep_min}–${set.rep_max}` : `${set.rep_min}`
    let text = `${count} × ${reps}`
    if (set.pct_1rm != null) text += ` à ${formatNumber(set.pct_1rm)} %`
    if (set.target_weight_kg != null) text += `, ${formatKg(set.target_weight_kg)}`
    if (set.target_rpe != null) text += ` @${formatRpe(set.target_rpe)}`
    if (set.kind === 'backoff' && set.backoff_pct != null) text += ` −${formatNumber(set.backoff_pct)} %`
    return text
  })
}

/**
 * Bloc Force d'un exercice importé d'un tableur : ses séances dans l'ordre
 * (onglet Bloc Force, blocs à la suite).
 */
export function stepsFromPlans(plans: { set_plan: PlannedSet[]; notes: string | null }[]): ForceBlockStep[] {
  return plans.map((p) => ({ set_plan: p.set_plan, notes: p.notes, test_1rm: false }))
}
