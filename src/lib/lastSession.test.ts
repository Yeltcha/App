import { describe, expect, it } from 'vitest'
import { groupLastSession, historyBrand, historyKey, prefillWeight, prefillWeights, previousSetAt, refillUpdates, maxFor } from './lastSession'
import type { ReferenceMax } from './oneRepMax'
import type { PlannedSet } from './setPlan'

const row = (exercise_id: string, session_id: string, set_number: number, weight_kg: number, completed_at: string) =>
  ({ exercise_id, session_id, set_number, weight_kg, reps: 10, rpe: null, completed_at })

// Du plus récent au plus ancien, comme la requête
const rows = [
  row('curl', 's2', 3, 16, '2026-11-20T10:12:00Z'),
  row('curl', 's2', 1, 14, '2026-11-20T10:05:00Z'),
  row('curl', 's2', 2, 15, '2026-11-20T10:08:00Z'),
  row('curl', 's1', 1, 12, '2026-11-13T10:05:00Z'),
  row('presse', 's1', 1, 140, '2026-11-13T10:00:00Z'),
]

describe('groupLastSession', () => {
  it('garde seulement la séance la plus récente, séries dans l’ordre', () => {
    const last = groupLastSession(rows)
    expect(last.get('curl')?.session_id).toBe('s2')
    expect(last.get('curl')?.sets.map((s) => s.weight_kg)).toEqual([14, 15, 16])
    expect(last.get('curl')?.date).toBe('2026-11-20')
    expect(last.get('presse')?.sets).toHaveLength(1)
  })
})

describe('historique par marque', () => {
  const brandRow = (session_id: string, brand: string | null, weight_kg: number, completed_at: string) =>
    ({ ...row('chest', session_id, 1, weight_kg, completed_at), machine_brand: brand })
  const last = groupLastSession([
    brandRow('s3', 'Technogym', 50, '2026-11-27T10:00:00Z'),
    brandRow('s2', 'Matrix', 70, '2026-11-20T10:00:00Z'),
    brandRow('s1', null, 60, '2026-11-13T10:00:00Z'),
  ])

  it('une chest press Matrix et une chest press Technogym ont chacune leur dernière séance', () => {
    expect(last.get(historyKey('chest', 'Matrix'))?.sets[0].weight_kg).toBe(70)
    expect(last.get(historyKey('chest', 'Technogym'))?.sets[0].weight_kg).toBe(50)
    // Marque non précisée : son propre historique
    expect(last.get(historyKey('chest', null))?.sets[0].weight_kg).toBe(60)
  })

  it('marque retenue : celle choisie, sinon la seule de la fiche', () => {
    const two = { requires_equipment: true, brands: ['Matrix', 'Technogym'] }
    expect(historyBrand(two, 'Technogym')).toBe('Technogym')
    expect(historyBrand(two, null)).toBeNull()
    expect(historyBrand({ requires_equipment: true, brands: ['Matrix'] })).toBe('Matrix')
    expect(historyBrand({ requires_equipment: false, brands: [] }, 'Matrix')).toBeNull()
  })

  it('changement de marque : les séries à faire reprennent la dernière fois sur cette marque', () => {
    const group = [
      { id: 'a', set_number: 1, done: true, set_kind: 'normal' },
      { id: 'b', set_number: 2, done: false, set_kind: 'normal' },
      { id: 'c', set_number: 3, done: false, set_kind: 'drop' },
      { id: 'd', set_number: 4, done: false, set_kind: 'normal' },
    ]
    const previous = [{ set_number: 1, weight_kg: 40, reps: 12, rpe: null }, { set_number: 2, weight_kg: 45, reps: 10, rpe: null }]
    expect(refillUpdates(group, previous)).toEqual([
      { id: 'b', weight_kg: 45, reps: 10 },
      { id: 'd', weight_kg: 45, reps: 10 },
    ])
    expect(refillUpdates(group, undefined)).toEqual([])
  })
})

describe('prefillWeight', () => {
  const previous = groupLastSession(rows).get('curl')
  const set: PlannedSet = { kind: 'normal', rep_min: 10, rep_max: 12, target_rpe: null, target_weight_kg: null }
  const max = { kg: 100, source: 'test' as const, date: '2026-11-01' }

  it('bodybuilding : reprend la charge de la même série la dernière fois', () => {
    expect([0, 1, 2].map((i) => prefillWeight('bodybuilding', set, i, previous, undefined))).toEqual([14, 15, 16])
    // Une série de plus qu'avant : on reprend la dernière faite
    expect(prefillWeight('bodybuilding', set, 3, previous, undefined)).toBe(16)
    expect(previousSetAt(previous, 5)?.weight_kg).toBe(16)
  })
  it('bodybuilding : la dernière performance passe avant le calcul au RPE', () => {
    expect(prefillWeight('bodybuilding', { ...set, target_rpe: 8 }, 0, previous, max)).toBe(14)
    expect(prefillWeight('bodybuilding', { ...set, target_rpe: 8 }, 0, undefined, max)).toBe(67.5)
  })
  it('force : le calcul au RPE passe avant la dernière performance', () => {
    expect(prefillWeight('force', { ...set, rep_min: 5, target_rpe: 8 }, 0, previous, max)).toBe(80)
    expect(prefillWeight('force', set, 1, previous, max)).toBe(15)
  })
  it('une charge fixée par le coach reste prioritaire', () => {
    expect(prefillWeight('bodybuilding', { ...set, target_weight_kg: 20 }, 0, previous, max)).toBe(20)
  })
  it('première fois : 0', () => {
    expect(prefillWeight('bodybuilding', set, 0, undefined, undefined)).toBe(0)
  })
})

describe('prefillWeights', () => {
  it('un back-off en % part de la charge préremplie de la top set', () => {
    const previous = { session_id: 's', date: '2026-11-20', sets: [{ set_number: 1, weight_kg: 100, reps: 3, rpe: null }] }
    const sets: PlannedSet[] = [
      { kind: 'warmup', rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: 60 },
      { kind: 'top', rep_min: 3, rep_max: null, target_rpe: null, target_weight_kg: null },
      { kind: 'backoff', rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: null, backoff_pct: 10 },
      { kind: 'backoff', rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: null },
    ]
    // Top set : dernière charge connue (100 kg) ; back-off sans % : dernière charge aussi
    expect(prefillWeights('force', sets, previous, undefined)).toEqual([60, 100, 90, 100])
  })
})

describe('historique par prise', () => {
  const gripRow = (session_id: string, set_number: number, grip: 'pronation' | 'supination' | null, grip_width: 'serree' | 'epaules' | 'large' | null, weight_kg: number) =>
    ({ ...row('tirage', session_id, set_number, weight_kg, '2026-12-01T10:00:00Z'), grip, grip_width })

  it('un triset sur un même exercice garde une dernière performance par prise', () => {
    // Même séance : pronation largeur d'épaules, supination serrée, pronation large
    const last = groupLastSession([
      gripRow('s1', 1, 'pronation', 'epaules', 60),
      gripRow('s1', 1, 'supination', 'serree', 55),
      gripRow('s1', 1, 'pronation', 'large', 50),
      gripRow('s1', 2, 'pronation', 'large', 47.5),
    ])
    expect(last.get(historyKey('tirage', null, { grip: 'pronation', grip_width: 'epaules' }))?.sets.map((s) => s.weight_kg)).toEqual([60])
    expect(last.get(historyKey('tirage', null, { grip: 'supination', grip_width: 'serree' }))?.sets.map((s) => s.weight_kg)).toEqual([55])
    expect(last.get(historyKey('tirage', null, { grip: 'pronation', grip_width: 'large' }))?.sets.map((s) => s.weight_kg)).toEqual([50, 47.5])
    // Prise non précisée : l'exercice seul, comme avant
    expect(last.get('tirage')).toBeUndefined()
  })

  it('la clé sans prise ne change pas (historique existant)', () => {
    expect(historyKey('tirage', null, null)).toBe('tirage')
    expect(historyKey('tirage', 'Matrix', { grip: null, grip_width: null })).toBe('tirage|Matrix')
    expect(historyKey('tirage', 'Matrix', { grip: 'neutre' })).toBe('tirage|Matrix#neutre/')
  })
})

describe('dernière performance sans les drop sets', () => {
  it('laisse les drops de côté pour garder la même série alignée', async () => {
    const { groupLastSession } = await import('./lastSession')
    const row = (set_number: number, weight_kg: number, set_kind = 'normal') => ({
      exercise_id: 'e', session_id: 's', set_number, set_kind, weight_kg, reps: 10, rpe: null, completed_at: '2026-12-01T10:00:00Z',
    })
    const last = groupLastSession([row(1, 100), row(2, 80, 'drop'), row(3, 100), row(4, 80, 'drop')]).get('e')!
    expect(last.sets.map((s) => s.weight_kg)).toEqual([100, 100])
  })
})

const estimate = (kg: number): ReferenceMax => ({ kg, source: 'estimé', date: '2026-12-01' })

describe('maxFor', () => {
  const maxes = new Map<string, ReferenceMax>([
    ['chest', estimate(80)],
    [historyKey('chest', 'Matrix'), estimate(80)],
    [historyKey('chest', 'Technogym'), estimate(60)],
  ])

  it('1RM estimé sur la marque de la machine, sans mélanger les marques', () => {
    expect(maxFor(maxes, 'chest', 'Technogym')?.kg).toBe(60)
    expect(maxFor(maxes, 'chest', 'Matrix')?.kg).toBe(80)
    expect(maxFor(maxes, 'chest', 'Hammer Strength')).toBeUndefined()
  })

  it('sans marque : la référence de l’exercice ; un 1RM testé vaut pour toutes les marques', () => {
    expect(maxFor(maxes, 'chest', null)?.kg).toBe(80)
    const tested = new Map<string, ReferenceMax>([['chest', { kg: 90, source: 'test', date: '2026-12-01' }]])
    expect(maxFor(tested, 'chest', 'Technogym')?.kg).toBe(90)
  })
})
