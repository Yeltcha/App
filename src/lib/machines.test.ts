import { describe, expect, it } from 'vitest'
import {
  entryTag, exerciseChoices, exerciseMuscles, groupByMuscle, machineMatchesRule, machinesFor, matchesExercise, musclesLabel, resolveMachine, searchLibrary, sessionLibrary,
} from './machines'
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

describe('sessionLibrary', () => {
  const ex = (id: string, name: string, requires_equipment = true, muscle_group: Exercise['muscle_group'] = 'pectoraux'): Exercise =>
    ({ id, name, muscle_group, secondary_muscles: [], requires_equipment, description: null })
  const exercises = [
    ex('peck', 'Pec deck'), ex('viking', 'Développé militaire', true, 'epaules'),
    ex('pompes', 'Pompes', false), ex('presse', 'Presse à cuisses', true, 'quadriceps'),
  ]
  const brands = [{ gym_id: 'centre', name: 'Technogym' }, { gym_id: 'centre', name: 'GYM80' }, { gym_id: 'nord', name: 'Hammer Strength' }]
  const presseCentre = { ...eq('presse-centre', 'centre', null), name: 'Presse maison' }
  const allLinks = [...links, { exercise_id: 'presse', equipment_id: 'presse-centre' }]
  const all = [...equipment, presseCentre]
  const summary = (gymId: string | null) =>
    sessionLibrary(exercises, all, allLinks, brands, gymId).map((e) => `${e.exercise.id}/${entryTag(e)}/${e.machine?.id ?? '-'}`)

  it('sans salle : seulement les exercices sans machine', () => {
    expect(summary(null)).toEqual(['pompes/Sans machine/-'])
  })
  it('avec une salle : sans machine + exercices des marques de la salle, même enregistrés ailleurs', () => {
    expect(summary('centre')).toEqual([
      // Développé militaire : seulement sur une GYM80 de la salle Nord, mais GYM80 est une marque du Centre
      'viking/GYM80/viking-nord',
      // Une fois par marque, avec la machine de la salle d'abord ; Hammer Strength n'est pas au Centre
      'peck/Technogym/peck-centre',
      'pompes/Sans machine/-',
      // Machine sans marque de la salle
      'presse/Presse maison/presse-centre',
    ])
  })
  it('les marques des machines de la salle comptent aussi, écrites comme dans la salle', () => {
    expect(summary('nord')).toEqual([
      'viking/GYM80/viking-nord',
      'peck/Hammer Strength/peck-nord-hs',
      'peck/technogym/peck-nord',
      'pompes/Sans machine/-',
    ])
  })
  it('recherche sans accents, par nom, muscle, marque ou machine, plusieurs mots', () => {
    const library = sessionLibrary(exercises, all, allLinks, brands, 'centre')
    const ids = (q: string) => searchLibrary(library, q).map((e) => `${e.exercise.id}/${entryTag(e)}`)
    expect(ids('developpe')).toEqual(['viking/GYM80'])
    expect(ids('ÉPAULES')).toEqual(['viking/GYM80'])
    expect(ids('technogym')).toEqual(['peck/Technogym'])
    expect(ids('maison')).toEqual(['presse/Presse maison'])
    expect(ids('pec techno')).toEqual(['peck/Technogym'])
    expect(ids('sans machine')).toEqual(['pompes/Sans machine'])
    expect(ids('zzz')).toEqual([])
    expect(searchLibrary(library, '  ')).toBe(library)
  })
  it('les noms qui commencent par la recherche passent en premier', () => {
    const library = sessionLibrary([ex('a', 'Curl pupitre', false), ex('b', 'Leg curl', false), ex('c', 'Hip thrust', false)], [], [], [], null)
    expect(searchLibrary(library, 'curl').map((e) => e.exercise.name)).toEqual(['Curl pupitre', 'Leg curl'])
  })
  it('trouve aussi par muscle secondaire, après les exercices dont c’est le muscle principal', () => {
    const library = sessionLibrary([
      { ...ex('a', 'Développé couché', false), secondary_muscles: ['triceps', 'epaules'] },
      ex('b', 'Extension poulie', false, 'triceps'),
      ex('c', 'Écarté', false),
    ], [], [], [], null)
    expect(searchLibrary(library, 'triceps').map((e) => e.exercise.id)).toEqual(['b', 'a'])
    expect(searchLibrary(library, 'pectoraux').map((e) => e.exercise.id).sort()).toEqual(['a', 'c'])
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
  it('avec les muscles secondaires, range aussi l’exercice sous chacun d’eux', () => {
    const groups = groupByMuscle([
      { name: 'Développé couché', muscle_group: 'pectoraux' as const, secondary_muscles: ['triceps' as const, 'epaules' as const] },
      { name: 'Dips', muscle_group: 'triceps' as const, secondary_muscles: ['pectoraux' as const] },
    ], { withSecondary: true })
    expect(groups.map((g) => `${g.muscle}:${g.exercises.map((e) => e.name)}|${g.also.map((e) => e.name)}`)).toEqual([
      'pectoraux:Développé couché|Dips', 'epaules:|Développé couché', 'triceps:Dips|Développé couché',
    ])
    // Sans l'option : seulement le muscle principal
    expect(groupByMuscle([{ name: 'Dips', muscle_group: 'triceps' as const, secondary_muscles: ['pectoraux' as const] }]).map((g) => g.muscle)).toEqual(['triceps'])
  })
})

describe('muscles d’un exercice', () => {
  const bench = { name: 'Développé couché', muscle_group: 'pectoraux' as const, secondary_muscles: ['triceps' as const, 'pectoraux' as const, 'avant_bras' as const] }
  it('liste le principal puis les secondaires, sans doublon', () => {
    expect(exerciseMuscles(bench)).toEqual(['pectoraux', 'triceps', 'avant_bras'])
    expect(exerciseMuscles({ muscle_group: 'dos' })).toEqual(['dos'])
  })
  it('les affiche en une ligne', () => {
    expect(musclesLabel(bench)).toBe('Pectoraux + triceps, avant-bras')
    expect(musclesLabel({ muscle_group: 'dos', secondary_muscles: [] })).toBe('Dos')
  })
  it('la recherche de la bibliothèque passe par tous les muscles', () => {
    expect(matchesExercise(bench, 'triceps')).toBe(true)
    expect(matchesExercise(bench, 'dos')).toBe(false)
  })
})

describe('machineMatchesRule', () => {
  const poulie: Equipment = { ...eq('poulie-nord', 'nord', 'Technogym'), kind: 'poulie' }
  it('une salle seule ne coche aucune machine', () => {
    expect(machineMatchesRule({ gym_ids: ['nord'] }, poulie)).toBe(false)
    expect(machineMatchesRule({}, poulie)).toBe(false)
  })
  it('croise salles, marques (sans la casse) et types ; un critère vide accepte tout', () => {
    expect(machineMatchesRule({ equipment_kinds: ['poulie'] }, poulie)).toBe(true)
    expect(machineMatchesRule({ equipment_brands: ['TECHNOGYM'] }, poulie)).toBe(true)
    expect(machineMatchesRule({ gym_ids: ['nord'], equipment_brands: ['technogym'], equipment_kinds: ['poulie'] }, poulie)).toBe(true)
    expect(machineMatchesRule({ gym_ids: ['centre'], equipment_kinds: ['poulie'] }, poulie)).toBe(false)
    expect(machineMatchesRule({ equipment_brands: ['GYM80'] }, poulie)).toBe(false)
    expect(machineMatchesRule({ equipment_kinds: ['machine_assise'] }, poulie)).toBe(false)
  })
})
