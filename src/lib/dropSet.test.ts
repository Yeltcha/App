import { describe, expect, it } from 'vitest'
import { dropShare, dropWeight, dropsLabel, planDropSet, setLabels, setTotals } from './dropSet'

const set = (id: string, set_number: number, extra: Partial<{ set_kind: string; done: boolean; completed_at: string | null; weight_kg: number; reps: number; rest_sec: number }> = {}) => ({
  id, set_number, set_kind: 'normal', weight_kg: 100, reps: 8, rest_sec: 120, done: false, completed_at: null, ...extra,
})

describe('dropWeight', () => {
  it('retire 20 % arrondi à 2,5 kg', () => {
    expect(dropWeight(100)).toBe(80)
    expect(dropWeight(62.5)).toBe(50)
  })
  it('arrondit à 0,5 kg pour les petites charges', () => {
    expect(dropWeight(8)).toBe(6.5)
  })
})

describe('setLabels', () => {
  it('numérote les séries et rattache les drops à leur série', () => {
    const labels = setLabels([set('a', 1), set('b', 2), set('c', 3, { set_kind: 'drop' }), set('d', 4, { set_kind: 'drop' }), set('e', 5)])
    expect(labels.get('b')).toEqual({ number: 2, drop: null, prep: false, seq: 2 })
    expect(labels.get('c')).toEqual({ number: 2, drop: 1, prep: false, seq: 2 })
    expect(labels.get('d')).toEqual({ number: 2, drop: 2, prep: false, seq: 2 })
    expect(labels.get('e')).toEqual({ number: 3, drop: null, prep: false, seq: 3 })
  })
  it('numérote à part l’échauffement et la montée en gamme', () => {
    const labels = setLabels([set('w', 1, { set_kind: 'warmup' }), set('r', 2, { set_kind: 'ramp' }), set('a', 3), set('b', 4)])
    expect(labels.get('w')).toEqual({ number: 1, drop: null, prep: true, seq: 1 })
    expect(labels.get('r')).toEqual({ number: 2, drop: null, prep: true, seq: 2 })
    expect(labels.get('a')).toEqual({ number: 1, drop: null, prep: false, seq: 3 })
    expect(labels.get('b')).toEqual({ number: 2, drop: null, prep: false, seq: 4 })
  })
})

describe('planDropSet', () => {
  it('ajoute un drop à une série sans drop', () => {
    const group = [set('a', 1, { weight_kg: 60, reps: 10 }), set('b', 2)]
    const plan = planDropSet(group, group[0])
    expect(plan.chainEnd.id).toBe('a')
    expect(plan.drop).toEqual({ set_number: 2, weight_kg: 47.5, reps: 10, rest_sec: 120 })
    expect(plan.renumber).toEqual([{ id: 'b', set_number: 3 }])
  })
  it('insère après la chaîne, décale la suite et garde le repos pour la fin', () => {
    const group = [set('a', 1), set('b', 2, { set_kind: 'drop', weight_kg: 80 }), set('c', 3)]
    const plan = planDropSet(group, group[0])
    expect(plan.chainEnd.id).toBe('b')
    expect(plan.drop).toEqual({ set_number: 3, weight_kg: 65, reps: 8, rest_sec: 120 })
    expect(plan.renumber).toEqual([{ id: 'c', set_number: 4 }])
  })
})

describe('drop sets programmés', () => {
  it('lit les drops d’une série de travail, jamais d’un échauffement', async () => {
    const { dropsOf } = await import('./dropSet')
    expect(dropsOf({ kind: 'normal', drop_count: 2, drop_pct: 20, drop_reps: null })).toEqual({ count: 2, pct: 20, kg: null, reps: null })
    expect(dropsOf({ kind: 'top', drop_count: 1, drop_kg: 10, drop_reps: 8 })).toEqual({ count: 1, pct: null, kg: 10, reps: 8 })
    expect(dropsOf({ kind: 'warmup', drop_count: 2, drop_pct: 20 })).toBeNull()
    expect(dropsOf({ kind: 'normal', drop_count: 0 })).toBeNull()
  })

  it('baisse la charge de proche en proche, en % ou en kg', async () => {
    const { dropWeights } = await import('./dropSet')
    expect(dropWeights(100, { count: 3, pct: 20, kg: null, reps: null })).toEqual([80, 65, 52.5])
    expect(dropWeights(50, { count: 2, pct: null, kg: 10, reps: 10 })).toEqual([40, 30])
    expect(dropWeights(15, { count: 3, pct: null, kg: 10, reps: 10 })).toEqual([5, 0, 0])
  })

  it('prépare la série et ses drops : repos seulement après le dernier', async () => {
    const { expandDrops } = await import('./dropSet')
    const lines = expandDrops(100, { count: 2, pct: 20, kg: null, reps: 10 }, 90)
    expect(lines.map((l) => [l.drop, l.weight_kg, l.reps, l.rest_sec])).toEqual([[null, 100, null, 0], [1, 80, 10, 0], [2, 65, 10, 90]])
    expect(expandDrops(100, null, 90)).toEqual([{ drop: null, weight_kg: 100, reps: null, drop_pct: null, drop_kg: null, rest_sec: 90 }])
  })

  it('les drops programmés suivent la charge réelle de leur série, jusqu’au premier drop fait', async () => {
    const { dropChainUpdates, withDropChains } = await import('./dropSet')
    const group = [
      { ...set('a', 1), weight_kg: 100 },
      { ...set('b', 2, { set_kind: 'drop', weight_kg: 80 }), drop_pct: 20 },
      { ...set('c', 3, { set_kind: 'drop', weight_kg: 65 }), drop_pct: 20 },
      { ...set('d', 4), weight_kg: 100 },
    ]
    expect(dropChainUpdates(group, 'a', 110)).toEqual([{ id: 'b', weight_kg: 87.5 }, { id: 'c', weight_kg: 70 }])
    const doneFirst = group.map((s) => (s.id === 'b' ? { ...s, done: true } : s))
    expect(dropChainUpdates(doneFirst, 'a', 110)).toEqual([])
    expect(dropChainUpdates(group, 'd', 110)).toEqual([])
    expect(withDropChains(group, [{ id: 'a', weight_kg: 110 }])).toHaveLength(3)
  })

  it('un drop ajouté en séance après un drop programmé reprend sa baisse', () => {
    const group = [set('a', 1), { ...set('b', 2, { set_kind: 'drop', weight_kg: 90 }), drop_kg: 10 }]
    const plan = planDropSet(group, group[0])
    expect(plan.drop).toMatchObject({ set_number: 3, weight_kg: 80, drop_kg: 10 })
  })
})

describe('setTotals', () => {
  it('compte une série et ses drops pour une série, et met le volume des drops à part', () => {
    const totals = setTotals([
      set('a', 1, { done: true, weight_kg: 40, reps: 10 }),
      set('b', 2, { done: true, weight_kg: 40, reps: 10 }),
      set('c', 3, { set_kind: 'drop', done: true, weight_kg: 32.5, reps: 8 }),
      set('d', 4, { set_kind: 'drop', done: true, weight_kg: 25, reps: 8 }),
      set('e', 5, { done: false, weight_kg: 40, reps: 10 }),
    ])
    expect(totals).toEqual({ sets: 2, drops: 2, volumeKg: 1260, dropVolumeKg: 460 })
  })
  it('ignore les séries non faites', () => {
    expect(setTotals([set('a', 1, { set_kind: 'drop' })])).toEqual({ sets: 0, drops: 0, volumeKg: 0, dropVolumeKg: 0 })
  })
})

describe('dropShare', () => {
  it('donne la part des drops en % arrondi', () => {
    expect(dropShare(1260, 460)).toBe(37)
    expect(dropShare('1000.00', '2.00')).toBe(1)
  })
  it('renvoie null sans drops ni volume', () => {
    expect(dropShare(1000, 0)).toBeNull()
    expect(dropShare(0, 0)).toBeNull()
  })
  it('accorde « drop »', () => {
    expect(dropsLabel(1)).toBe('1 drop')
    expect(dropsLabel(3)).toBe('3 drops')
  })
})
