import { describe, expect, it } from 'vitest'
import { dropWeight, planDropSet, setLabels } from './dropSet'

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
