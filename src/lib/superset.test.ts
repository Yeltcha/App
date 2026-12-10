import { describe, expect, it } from 'vitest'
import { groupKind, groupLabel, joinSuperset, restsAfter, sessionSupersets, slotLabel, splitSuperset, supersetSlots } from './superset'

const list = (...flags: boolean[]) => flags.map((superset_with_previous) => ({ superset_with_previous }))

describe('supersetSlots', () => {
  it('exercices seuls', () => {
    expect(supersetSlots(list(false, false))).toEqual([null, null])
  })
  it('le premier exercice ne peut pas être lié', () => {
    expect(supersetSlots(list(true, false))).toEqual([null, null])
  })
  it('A1/A2 puis B1/B2/B3, exercice seul entre les deux', () => {
    const slots = supersetSlots(list(false, true, false, false, true, true))
    expect(slots.map((s) => (s ? slotLabel(s) : '-'))).toEqual(['A1', 'A2', '-', 'B1', 'B2', 'B3'])
    expect(slots[4]).toEqual({ group: 3, letter: 'B', order: 2, size: 3 })
  })
})

describe('sessionSupersets', () => {
  it('regroupe par numéro et ignore un groupe d’un seul exercice', () => {
    const map = sessionSupersets([
      { position: 0, group: 0 }, { position: 1, group: 0 }, { position: 2, group: null }, { position: 3, group: 3 },
    ])
    expect([...map.entries()].map(([p, s]) => `${p}:${slotLabel(s)}`)).toEqual(['0:A1', '1:A2'])
  })
})

describe('restsAfter', () => {
  it('repos seulement après le dernier exercice du superset', () => {
    const [a1, a2] = supersetSlots(list(false, true))
    expect(restsAfter(a1)).toBe(false)
    expect(restsAfter(a2)).toBe(true)
    expect(restsAfter(null)).toBe(true)
  })
})

describe('splitSuperset', () => {
  const ex = [
    { position: 0, group: 0 },
    { position: 1, group: 0 },
    { position: 2, group: 0 },
    { position: 3, group: null },
  ]
  it('détache la fin du superset dans un nouveau groupe', () => {
    expect(splitSuperset(ex, 0)).toEqual({ positions: [1, 2], group: 1 })
    expect(splitSuperset(ex, 1)).toEqual({ positions: [2], group: 1 })
  })
  it('ne fait rien sans lien avec l’exercice suivant', () => {
    expect(splitSuperset(ex, 2)).toBeNull()
    expect(splitSuperset(ex, 3)).toBeNull()
  })
  it('après le découpage, les morceaux d’un seul exercice redeviennent seuls', () => {
    const split = splitSuperset(ex, 1)!
    const after = ex.map((e) => (split.positions.includes(e.position) ? { ...e, group: split.group } : e))
    const slots = sessionSupersets(after)
    expect(slots.get(0)?.size).toBe(2)
    expect(slots.get(2)).toBeUndefined()
  })
})

describe('groupKind', () => {
  it('biset, triset, puis série géante', () => {
    expect(groupKind(2)).toBe('Biset')
    expect(groupKind(3)).toBe('Triset')
    expect(groupKind(4)).toBe('Série géante')
    const slots = supersetSlots(list(false, true, true))
    expect(groupLabel(slots[0]!)).toBe('Triset A')
  })
})

describe('joinSuperset', () => {
  it('deux exercices seuls forment un biset', () => {
    expect(joinSuperset([{ position: 0, group: null }, { position: 1, group: null }], 0)).toEqual({ positions: [0, 1], group: 0 })
  })
  it('un biset suivi d’un exercice seul devient un triset', () => {
    const exercises = [{ position: 0, group: 4 }, { position: 1, group: 4 }, { position: 2, group: null }]
    expect(joinSuperset(exercises, 1)).toEqual({ positions: [2], group: 4 })
    const map = sessionSupersets(exercises.map((e) => (e.position === 2 ? { ...e, group: 4 } : e)))
    expect([...map.values()].map(slotLabel)).toEqual(['A1', 'A2', 'A3'])
  })
  it('l’exercice suivant entraîne son propre groupe', () => {
    const exercises = [{ position: 0, group: null }, { position: 1, group: 1 }, { position: 2, group: 1 }, { position: 3, group: null }]
    expect(joinSuperset(exercises, 0)).toEqual({ positions: [0, 1, 2], group: 2 })
  })
  it('déjà enchaînés, ou dernier exercice : rien à faire', () => {
    expect(joinSuperset([{ position: 0, group: 0 }, { position: 1, group: 0 }], 0)).toBeNull()
    expect(joinSuperset([{ position: 0, group: null }], 0)).toBeNull()
  })
})
