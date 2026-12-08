import { describe, expect, it } from 'vitest'
import {
  availableIn, brandIn, exerciseChoices, exerciseMuscles, groupByMuscle, matchesExercise, musclesLabel, searchLibrary, sessionLibrary, setupLabel,
} from './machines'
import { MUSCLE_LABELS, MUSCLE_ZONES, type Exercise, type MuscleGroup } from './types'

const ex = (id: string, name: string, extra: Partial<Exercise> = {}, muscle: MuscleGroup = 'pectoraux'): Exercise => ({
  id, name, muscle_group: muscle, secondary_muscles: [], requires_equipment: false, description: null, ...extra,
})

const peck = ex('peck', 'Pec deck', { requires_equipment: true, machine_position: 'assis', brands: ['Technogym'] })
const presse = ex('presse', 'Presse à cuisses', { requires_equipment: true, machine_position: 'allonge', brands: ['Hammer Strength'] }, 'quadriceps')
const curl = ex('curl', 'Leg curl', { requires_equipment: true }, 'ischios')
const pompes = ex('pompes', 'Pompes', { material: 'poids_du_corps' })
const militaire = ex('militaire', 'Développé militaire', { material: 'barre_olympique' }, 'epaules')
const exercises = [peck, presse, curl, pompes, militaire]
const links = [
  { exercise_id: 'peck', gym_id: 'centre' },
  { exercise_id: 'peck', gym_id: 'nord' },
  { exercise_id: 'presse', gym_id: 'nord' },
  { exercise_id: 'curl', gym_id: 'centre' },
]

describe('setupLabel', () => {
  it('machine : marque et position ; sinon le matériel', () => {
    expect(setupLabel(peck)).toBe('Technogym · assis')
    expect(setupLabel(curl)).toBe('Machine')
    expect(setupLabel({ requires_equipment: true, machine_position: 'debout' })).toBe('Machine · debout')
    expect(setupLabel(pompes)).toBe('Poids du corps')
    expect(setupLabel({ requires_equipment: false })).toBe('Sans machine')
  })
})

describe('plusieurs marques', () => {
  const adducteurs = ex('add', 'Adducteurs', { requires_equipment: true, machine_position: 'assis', brands: ['Matrix', 'Technogym'] }, 'adducteurs')
  const addLinks = [{ exercise_id: 'add', gym_id: 'basic', brand: 'Matrix' }, { exercise_id: 'add', gym_id: 'fp', brand: 'Technogym' }]
  it('la marque de la salle, sinon toutes les marques', () => {
    expect(brandIn(adducteurs, addLinks, 'basic')).toBe('Matrix')
    expect(setupLabel(adducteurs, brandIn(adducteurs, addLinks, 'fp'))).toBe('Technogym · assis')
    expect(setupLabel(adducteurs)).toBe('Matrix, Technogym · assis')
    expect(brandIn(adducteurs, addLinks, null)).toBe(null)
    expect(brandIn(peck, [], 'centre')).toBe('Technogym')
    expect(brandIn(pompes, addLinks, 'basic')).toBe(null)
  })
  it('programmation : rangée sous la marque de la salle', () => {
    expect(exerciseChoices([adducteurs], addLinks, 'basic').brands.map((g) => g.brand)).toEqual(['Matrix'])
    expect(exerciseChoices([adducteurs], addLinks, 'fp').brands.map((g) => g.brand)).toEqual(['Technogym'])
  })
  it('recherche par l’une ou l’autre marque', () => {
    expect(searchLibrary([adducteurs], 'matrix').map((e) => e.id)).toEqual(['add'])
    expect(searchLibrary([adducteurs], 'technogym').map((e) => e.id)).toEqual(['add'])
  })
})

describe('availableIn', () => {
  it('sans machine partout ; une machine seulement dans ses salles', () => {
    expect(availableIn(pompes, links, null)).toBe(true)
    expect(availableIn(pompes, links, 'centre')).toBe(true)
    expect(availableIn(peck, links, 'centre')).toBe(true)
    expect(availableIn(presse, links, 'centre')).toBe(false)
    expect(availableIn(peck, links, null)).toBe(false)
  })
})

describe('exerciseChoices', () => {
  it('sans salle : seulement les exercices sans machine', () => {
    const { free, brands } = exerciseChoices(exercises, links, null)
    expect(free.map((e) => e.id)).toEqual(['militaire', 'pompes'])
    expect(brands).toEqual([])
  })
  it('avec une salle : sans machine, puis les machines de la salle par marque (sans marque en dernier)', () => {
    const { free, brands } = exerciseChoices(exercises, links, 'centre')
    expect(free.map((e) => e.id)).toEqual(['militaire', 'pompes'])
    expect(brands.map((g) => `${g.brand}:${g.items.map((e) => e.id)}`)).toEqual(['Technogym:peck', 'Sans marque:curl'])
  })
})

describe('sessionLibrary', () => {
  it('sans salle : seulement les exercices sans machine', () => {
    expect(sessionLibrary(exercises, links, null).map((e) => e.id)).toEqual(['militaire', 'pompes'])
  })
  it('avec une salle : sans machine + les machines rattachées à la salle', () => {
    expect(sessionLibrary(exercises, links, 'nord').map((e) => e.id)).toEqual(['militaire', 'peck', 'pompes', 'presse'])
  })
  it('recherche sans accents, par nom, muscle, marque, position ou matériel, plusieurs mots', () => {
    const library = sessionLibrary(exercises, links, 'nord')
    const ids = (q: string) => searchLibrary(library, q).map((e) => e.id)
    expect(ids('developpe')).toEqual(['militaire'])
    expect(ids('ÉPAULES')).toEqual(['militaire'])
    expect(ids('technogym')).toEqual(['peck'])
    expect(ids('pec techno')).toEqual(['peck'])
    expect(ids('allonge')).toEqual(['presse'])
    expect(ids('barre olympique')).toEqual(['militaire'])
    expect(ids('sans machine').sort()).toEqual(['militaire', 'pompes'])
    expect(ids('machine assis')).toEqual(['peck'])
    expect(ids('zzz')).toEqual([])
    expect(searchLibrary(library, '  ')).toBe(library)
  })
  it('les noms qui commencent par la recherche passent en premier', () => {
    const library = sessionLibrary([ex('a', 'Curl pupitre'), ex('b', 'Leg curl'), ex('c', 'Hip thrust')], [], null)
    expect(searchLibrary(library, 'curl').map((e) => e.name)).toEqual(['Curl pupitre', 'Leg curl'])
  })
  it('trouve aussi par muscle secondaire, après les exercices dont c’est le muscle principal', () => {
    const library = sessionLibrary([
      ex('a', 'Développé couché', { secondary_muscles: ['triceps', 'epaules'] }),
      ex('b', 'Extension poulie', {}, 'triceps'),
      ex('c', 'Écarté'),
    ], [], null)
    expect(searchLibrary(library, 'triceps').map((e) => e.id)).toEqual(['b', 'a'])
    expect(searchLibrary(library, 'pectoraux').map((e) => e.id).sort()).toEqual(['a', 'c'])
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
