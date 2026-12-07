import { describe, expect, it } from 'vitest'
import { exerciseChoices, groupByMuscle, gymCatalog, machinesFor, resolveMachine } from './machines'
import { MUSCLE_LABELS, MUSCLE_ZONES, type Equipment, type Exercise } from './types'

const eq = (id: string, gym_id: string, brand: string | null): Equipment =>
  ({ id, gym_id, name: id, brand_id: brand ? `${gym_id}-${brand}` : null, brand, kind: 'machine', notes: null })

const equipment = [
  eq('peck-centre', 'centre', 'Technogym'),
  eq('peck-nord', 'nord', 'technogym'),
  eq('peck-nord-hs', 'nord', 'Hammer Strength'),
  eq('viking-nord', 'nord', 'GYM80'),
]
const links = [
  { exercise_id: 'peck', equipment_id: 'peck-centre' },
  { exercise_id: 'peck', equipment_id: 'peck-nord' },
  { exercise_id: 'peck', equipment_id: 'peck-nord-hs' },
  { exercise_id: 'viking', equipment_id: 'viking-nord' },
]

describe('machinesFor', () => {
  it('filtre par salle et par marque, sans tenir compte de la casse', () => {
    expect(machinesFor('peck', equipment, links).map((e) => e.id)).toEqual(['peck-centre', 'peck-nord', 'peck-nord-hs'])
    expect(machinesFor('peck', equipment, links, { gymId: 'nord' }).map((e) => e.id)).toEqual(['peck-nord', 'peck-nord-hs'])
    expect(machinesFor('peck', equipment, links, { brand: 'TECHNOGYM' }).map((e) => e.id)).toEqual(['peck-centre', 'peck-nord'])
  })
})

describe('resolveMachine', () => {
  it('garde la machine programmée si elle est dans la salle', () => {
    expect(resolveMachine({ exerciseId: 'peck', equipmentId: 'peck-centre' }, 'centre', equipment, links)).toBe('peck-centre')
  })
  it('dans une autre salle, prend la machine de la même marque', () => {
    expect(resolveMachine({ exerciseId: 'peck', equipmentId: 'peck-centre' }, 'nord', equipment, links)).toBe('peck-nord')
  })
  it('sans machine de la même marque dans la salle, aucune', () => {
    expect(resolveMachine({ exerciseId: 'viking', equipmentId: 'viking-nord' }, 'centre', equipment, links)).toBeNull()
    expect(resolveMachine({ exerciseId: 'viking', equipmentId: null }, 'nord', equipment, links)).toBeNull()
  })
})

describe('exerciseChoices', () => {
  const ex = (id: string, requires_equipment: boolean): Exercise =>
    ({ id, name: id, muscle_group: 'pectoraux', secondary_muscles: [], requires_equipment, description: null })
  const exercises = [ex('peck', true), ex('viking', true), ex('squat', false)]
  const unbranded = { ...eq('peck-nord-sans', 'nord', null) }

  it('sans salle : seulement les exercices sans machine', () => {
    const choices = exerciseChoices(exercises, equipment, links, null)
    expect(choices.free.map((e) => e.id)).toEqual(['squat'])
    expect(choices.brands).toEqual([])
  })
  it('avec une salle : exercices sans machine + machines de la salle par marque', () => {
    const choices = exerciseChoices(exercises, [...equipment, unbranded],
      [...links, { exercise_id: 'peck', equipment_id: 'peck-nord-sans' }], 'nord')
    expect(choices.brands.map((g) => g.brand)).toEqual(['GYM80', 'Hammer Strength', 'technogym', 'Sans marque'])
    expect(choices.brands[0].items.map((i) => `${i.exercise.id}/${i.machine.id}`)).toEqual(['viking/viking-nord'])
    expect(choices.brands.flatMap((g) => g.items).some((i) => i.machine.gym_id !== 'nord')).toBe(false)
  })
})

describe('gymCatalog', () => {
  const ex = (id: string, name: string): Exercise =>
    ({ id, name, muscle_group: 'pectoraux', secondary_muscles: [], requires_equipment: true, description: null })
  const exercises = [ex('peck', 'Pec deck'), ex('viking', 'Développé militaire')]
  const idle = { ...eq('presse-nord', 'nord', 'GYM80'), name: 'Presse' }

  it('sans salle : aucun catalogue', () => {
    expect(gymCatalog(exercises, equipment, links, null)).toEqual([])
  })
  it('machines de la salle par marque, avec leurs exercices', () => {
    const catalog = gymCatalog(exercises, [...equipment, idle], links, 'nord')
    expect(catalog.map((g) => g.brand)).toEqual(['GYM80', 'Hammer Strength', 'technogym'])
    expect(catalog[0].machines.map((m) => `${m.machine.id}:${m.exercises.map((e) => e.id).join(',')}`))
      .toEqual(['presse-nord:', 'viking-nord:viking'])
    expect(catalog.flatMap((g) => g.machines).some((m) => m.machine.gym_id !== 'nord')).toBe(false)
  })
  it('filtre par exercice, machine ou marque', () => {
    expect(gymCatalog(exercises, [...equipment, idle], links, 'nord', 'militaire').flatMap((g) => g.machines.map((m) => m.machine.id)))
      .toEqual(['viking-nord'])
    expect(gymCatalog(exercises, [...equipment, idle], links, 'nord', 'hammer').flatMap((g) => g.machines.map((m) => m.machine.id)))
      .toEqual(['peck-nord-hs'])
  })
})

describe('MUSCLE_ZONES', () => {
  it('range chaque groupe musculaire dans une seule zone', () => {
    const all = MUSCLE_ZONES.flatMap((z) => z.muscles)
    expect(new Set(all).size).toBe(all.length)
    expect([...all].sort()).toEqual(Object.keys(MUSCLE_LABELS).sort())
  })
})

describe('groupByMuscle', () => {
  it('range par zone du corps puis par nom', () => {
    const groups = groupByMuscle([
      { name: 'Squat', muscle_group: 'quadriceps' as const },
      { name: 'Développé couché', muscle_group: 'pectoraux' as const },
      { name: 'Crunch', muscle_group: 'abdominaux' as const },
      { name: 'Écarté', muscle_group: 'pectoraux' as const },
      { name: 'Butterfly', muscle_group: 'pectoraux' as const },
    ])
    expect(groups.map((g) => g.muscle)).toEqual(['pectoraux', 'quadriceps', 'abdominaux'])
    expect(groups[0].exercises.map((e) => e.name)).toEqual(['Butterfly', 'Développé couché', 'Écarté'])
  })
})
