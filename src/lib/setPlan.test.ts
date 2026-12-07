import { describe, expect, it } from 'vitest'
import { backoffReference, backoffUpdates, backoffWeight, describeSet, followingLoadUpdates, planSummary, plannedSetLoad, plannedSetLoads, plannedSets, rampRpe, workPctWeight, workReference, type PlannedSet } from './setPlan'

const base = { target_sets: 3, rep_min: 5, rep_max: null, target_rpe: 8, target_weight_kg: null, set_plan: null }
const max = { kg: 140, source: 'test' as const, date: '2026-11-01' }

describe('plannedSets', () => {
  it('sans plan, répète la même série', () => {
    const sets = plannedSets(base)
    expect(sets).toHaveLength(3)
    expect(sets[2]).toEqual({ kind: 'normal', rep_min: 5, rep_max: null, target_rpe: 8, target_weight_kg: null, tempo: null, backoff_pct: null, pct_1rm: null, work_pct: null })
  })
  it('avec un plan, reprend chaque série', () => {
    const sets = plannedSets({ ...base, set_plan: [
      { kind: 'top', rep_min: 1, rep_max: null, target_rpe: 9, target_weight_kg: null },
      { kind: 'backoff', rep_min: 5, rep_max: 6, target_rpe: 7, target_weight_kg: null },
    ] })
    expect(sets.map((s) => s.kind)).toEqual(['top', 'backoff'])
    expect(sets[1].rep_max).toBe(6)
  })
  it('garde le tempo de chaque série, sinon celui de l’exercice (anciens plans)', () => {
    const sets = plannedSets({ ...base, tempo: '3-1-X-0', set_plan: [
      { kind: 'top', rep_min: 1, rep_max: null, target_rpe: 9, target_weight_kg: null, tempo: '4-1-1-0' },
      { kind: 'backoff', rep_min: 5, rep_max: null, target_rpe: 7, target_weight_kg: null, tempo: null },
      { kind: 'backoff', rep_min: 5, rep_max: null, target_rpe: 7, target_weight_kg: null },
    ] })
    expect(sets.map((s) => s.tempo)).toEqual(['4-1-1-0', null, '3-1-X-0'])
    expect(plannedSets({ ...base, tempo: '2-0-2-0' })[0].tempo).toBe('2-0-2-0')
  })
})

describe('plannedSetLoad', () => {
  const set: PlannedSet = { kind: 'top', rep_min: 1, rep_max: null, target_rpe: 9, target_weight_kg: null }
  it('calcule la charge de chaque série au RPE', () => {
    // 1 rep à RPE 9 = 95,5 % de 140 = 133,7 → 132,5
    expect(plannedSetLoad(set, 'force', max)).toBe(132.5)
    expect(plannedSetLoad({ ...set, rep_min: 5, target_rpe: 7 }, 'force', max)).toBe(110)
  })
  it('une charge fixée reste prioritaire, pas de charge en cardio', () => {
    expect(plannedSetLoad({ ...set, target_weight_kg: 120 }, 'force', max)).toBe(120)
    expect(plannedSetLoad(set, 'cardio', max)).toBeNull()
    expect(plannedSetLoad(set, 'force', undefined)).toBeNull()
  })
})

describe('rampRpe', () => {
  it('monte de 0,5 par série depuis la première, échauffements exclus', () => {
    const sets = [
      { kind: 'warmup' as const, target_rpe: null },
      { kind: 'normal' as const, target_rpe: 7 },
      { kind: 'normal' as const, target_rpe: null },
      { kind: 'normal' as const, target_rpe: null },
    ]
    expect(rampRpe(sets).map((s) => s.target_rpe)).toEqual([null, 7, 7.5, 8])
  })
  it('plafonne à 10', () => {
    const sets = Array.from({ length: 4 }, () => ({ kind: 'normal' as const, target_rpe: 9 }))
    expect(rampRpe(sets).map((s) => s.target_rpe)).toEqual([9, 9.5, 10, 10])
  })
})

describe('describeSet', () => {
  it('résume une série', () => {
    expect(describeSet({ kind: 'normal', rep_min: 8, rep_max: 10, target_rpe: 8.5, target_weight_kg: null }, 'bodybuilding', 60))
      .toMatch(/^8–10 @ RPE 8,5, ≈ 60\skg$/)
    expect(describeSet({ kind: 'normal', rep_min: 10, rep_max: null, target_rpe: null, target_weight_kg: null }, 'cardio', null)).toBe('10 min')
  })
})

describe('back-off en % de la top set', () => {
  const top: PlannedSet = { kind: 'top', rep_min: 3, rep_max: null, target_rpe: null, target_weight_kg: 140 }
  const backoff = (pct: number | null): PlannedSet => ({ kind: 'backoff', rep_min: 5, rep_max: null, target_rpe: 7, target_weight_kg: null, backoff_pct: pct })

  it('reprend le pourcentage du plan, seulement sur un back-off', () => {
    const sets = plannedSets({ ...base, set_plan: [top, backoff(10), { ...backoff(null), kind: 'normal', backoff_pct: 15 }] })
    expect(sets.map((s) => s.backoff_pct)).toEqual([null, 10, null])
  })
  it('la référence est la top set qui précède, sinon la dernière série de travail', () => {
    expect(backoffReference(['warmup', 'top', 'backoff', 'backoff'], 3)).toBe(1)
    expect(backoffReference(['top', 'normal', 'backoff'], 2)).toBe(0)
    expect(backoffReference(['warmup', 'normal', 'backoff', 'drop', 'backoff'], 4)).toBe(1)
    expect(backoffReference(['warmup', 'backoff'], 1)).toBeNull()
  })
  it('retire le pourcentage, arrondi à 2,5 kg', () => {
    expect(backoffWeight(140, 10)).toBe(125)
    expect(backoffWeight(142.5, 15)).toBe(120)
    expect(backoffWeight(8, 20)).toBe(6.5)
  })
  it('calcule la charge du back-off depuis celle de la top set, même calculée au RPE', () => {
    expect(plannedSetLoads([top, backoff(10), backoff(20)], 'force', max)).toEqual([140, 125, 112.5])
    // Top set au RPE : 1 rep à RPE 9 sur 140 kg = 132,5 kg, − 10 % = 119,25 → 120
    const rpeTop: PlannedSet = { ...top, rep_min: 1, target_rpe: 9, target_weight_kg: null }
    expect(plannedSetLoads([rpeTop, backoff(10)], 'force', max)).toEqual([132.5, 120])
    // Sans charge connue pour la top set : le back-off garde son calcul au RPE
    expect(plannedSetLoads([{ ...rpeTop, target_rpe: null }, backoff(10)], 'force', max)).toEqual([null, 110])
  })
  it('s’affiche dans le résumé', () => {
    expect(describeSet(backoff(10), 'force', 125)).toMatch(/^5 @ RPE 7, −10 %, ≈ 125\skg$/)
  })
  it('en séance, suit la nouvelle charge de la top set sur les back-off pas encore faits', () => {
    const group = [
      { id: 'a', set_kind: 'top' as const, backoff_pct: null, done: true },
      { id: 'b', set_kind: 'backoff' as const, backoff_pct: '10.0', done: true },
      { id: 'c', set_kind: 'backoff' as const, backoff_pct: 10, done: false },
      { id: 'd', set_kind: 'backoff' as const, backoff_pct: null, done: false },
      { id: 'e', set_kind: 'drop' as const, backoff_pct: null, done: false },
    ]
    expect(backoffUpdates(group, 'a', 150)).toEqual([{ id: 'c', weight_kg: 135 }])
    expect(backoffUpdates(group, 'c', 150)).toEqual([])
  })
})

describe('échauffement et montée en gamme en % de la charge de travail', () => {
  const set = (kind: PlannedSet['kind'], extra: Partial<PlannedSet> = {}): PlannedSet =>
    ({ kind, rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: null, ...extra })

  it('la référence est la première série de travail qui suit', () => {
    expect(workReference(['warmup', 'ramp', 'top', 'backoff'], 0)).toBe(2)
    expect(workReference(['warmup', 'ramp', 'normal'], 1)).toBe(2)
    expect(workReference(['normal', 'ramp'], 1)).toBeNull()
  })
  it('arrondit à 2,5 kg, 0,5 kg pour les petites charges', () => {
    expect(workPctWeight(100, 50)).toBe(50)
    expect(workPctWeight(142.5, 70)).toBe(100)
    expect(workPctWeight(12, 60)).toBe(7)
  })
  it('calcule la charge depuis la série de travail, qu’elle soit fixée, en % du 1RM ou au RPE', () => {
    const plan = [set('warmup', { work_pct: 50 }), set('ramp', { work_pct: 80 }), set('normal', { target_weight_kg: 100 })]
    expect(plannedSetLoads(plan, 'bodybuilding', undefined)).toEqual([50, 80, 100])
    const force = [set('ramp', { work_pct: 70 }), set('top', { pct_1rm: 80 }), set('backoff', { backoff_pct: 10 })]
    // 80 % de 140 = 112 → 112,5 ; 70 % de 112,5 = 78,75 → 80 ; back-off 112,5 − 10 % = 101,25 → 102,5
    expect(plannedSetLoads(force, 'force', max)).toEqual([80, 112.5, 102.5])
    // Sans charge de travail connue : pas de calcul
    expect(plannedSetLoads([set('warmup', { work_pct: 50 }), set('normal')], 'bodybuilding', undefined)).toEqual([null, null])
  })
  it('les séries de préparation ne servent pas de résumé ni de référence de back-off', () => {
    const plan = [set('warmup', { target_weight_kg: 20 }), set('ramp', { rep_min: 3, target_weight_kg: 60 }), set('normal', { rep_min: 8, target_weight_kg: 80 })]
    expect(planSummary(plan)).toMatchObject({ target_sets: 3, rep_min: 8, target_weight_kg: 80 })
    expect(backoffReference(['ramp', 'backoff'], 1)).toBeNull()
  })
  it('décrit la série', () => {
    expect(describeSet(set('ramp', { rep_min: 3, work_pct: 85 }), 'force', 85)).toMatch(/^3 à 85 % de la charge de travail, ≈ 85\s?kg$/u)
  })
  it('garde le % à la lecture du plan, seulement pour la préparation', () => {
    const sets = plannedSets({ ...base, set_plan: [set('warmup', { work_pct: 50 }), set('normal', { work_pct: 40 })] })
    expect(sets.map((s) => s.work_pct)).toEqual([50, null])
  })
  it('en séance, la charge de la série de travail entraîne l’échauffement pas encore fait et le back-off', () => {
    const group = [
      { id: 'w', set_kind: 'warmup' as const, backoff_pct: null, work_pct: 50, done: true },
      { id: 'r', set_kind: 'ramp' as const, backoff_pct: null, work_pct: '80', done: false },
      { id: 'r2', set_kind: 'ramp' as const, backoff_pct: null, work_pct: null, done: false },
      { id: 't', set_kind: 'top' as const, backoff_pct: null, work_pct: null, done: false },
      { id: 'b', set_kind: 'backoff' as const, backoff_pct: 10, work_pct: null, done: false },
    ]
    expect(followingLoadUpdates(group, 't', 120)).toEqual([{ id: 'r', weight_kg: 95 }, { id: 'b', weight_kg: 107.5 }])
    expect(followingLoadUpdates(group, 'r', 100)).toEqual([])
  })
})
