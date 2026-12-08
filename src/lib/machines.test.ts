import { describe, expect, it } from 'vitest'
import {
  exerciseChoices, exerciseMuscles, groupByMuscle, matchesExercise, musclesLabel, positionsLabel, searchLibrary, sessionLibrary, setupLabel,
} from './machines'
import { MUSCLE_LABELS, MUSCLE_ZONES, type Exercise, type MuscleGroup } from './types'

const ex = (id: string, name: string, extra: Partial<Exercise> = {}, muscle: MuscleGroup = 'pectoraux'): Exercise => ({
  id, name, muscle_group: muscle, secondary_muscles: [], requires_equipment: false, description: null, ...extra,
})

const peck = ex('peck', 'Pec deck', { requires_equipment: true, positions: ['assis'], brands: ['Technogym'] })
const presse = ex('presse', 'Presse à cuisses', { requires_equipment: true, positions: ['allonge'], brands: ['Hammer Strength'] }, 'quadriceps')
const curl = ex('curl', 'Leg curl', { requires_equipment: true }, 'ischios')
const pompes = ex('pompes', 'Pompes', { material: 'poids_du_corps' })
const militaire = ex('militaire', 'Développé militaire', { material: 'barre_olympique' }, 'epaules')
const exercises = [peck, presse, curl, pompes, militaire]

describe('setupLabel', () => {
  it('machine : marques et positions ; sinon le matériel', () => {
    expect(setupLabel(peck)).toBe('Technogym · assis')
    expect(setupLabel(curl)).toBe('Machine')
    expect(setupLabel({ requires_equipment: true, positions: ['debout'] })).toBe('Machine · debout')
    expect(setupLabel(pompes)).toBe('Poids du corps')
    expect(setupLabel({ requires_equipment: false })).toBe('Sans machine')
  })
})

describe('plusieurs positions', () => {
  it('dans l’ordre assis, debout, allongé, quel que soit l’ordre choisi', () => {
    expect(positionsLabel(['allonge', 'assis'])).toBe('assis ou allongé')
    expect(positionsLabel(['allonge', 'debout', 'assis'])).toBe('assis, debout ou allongé')
    expect(positionsLabel([])).toBe('')
    expect(positionsLabel(undefined)).toBe('')
  })
  it('en séance, la position et la marque choisies remplacent celles de la fiche', () => {
    const legCurl = ex('lc', 'Leg curl', { requires_equipment: true, positions: ['assis', 'allonge'], brands: ['Matrix', 'Technogym'] }, 'ischios')
    expect(setupLabel(legCurl, { position: 'allonge', brand: 'Technogym' })).toBe('Technogym · allongé')
    expect(setupLabel(legCurl, { position: 'assis' })).toBe('Matrix, Technogym · assis')
    expect(setupLabel(legCurl, { brand: 'Matrix' })).toBe('Matrix · assis ou allongé')
    expect(setupLabel(legCurl, { position: null, brand: null })).toBe('Matrix, Technogym · assis ou allongé')
    expect(setupLabel(pompes, { position: 'assis', brand: 'Matrix' })).toBe('Poids du corps')
  })
  it('leg curl Technogym assis et allongé', () => {
    const legCurl = ex('lc', 'Leg curl', { requires_equipment: true, positions: ['allonge', 'assis'], brands: ['Technogym'] }, 'ischios')
    expect(setupLabel(legCurl)).toBe('Technogym · assis ou allongé')
    expect(searchLibrary([legCurl], 'allonge').map((e) => e.id)).toEqual(['lc'])
    expect(searchLibrary([legCurl], 'assis').map((e) => e.id)).toEqual(['lc'])
  })
})

describe('plusieurs marques', () => {
  const adducteurs = ex('add', 'Adducteurs', { requires_equipment: true, positions: ['assis'], brands: ['Matrix', 'Technogym'] }, 'adducteurs')
  it('toutes les marques dans le libellé', () => {
    expect(setupLabel(adducteurs)).toBe('Matrix, Technogym · assis')
  })
  it('programmation : rangée sous chacune de ses marques', () => {
    expect(exerciseChoices([adducteurs]).brands.map((g) => `${g.brand}:${g.items.map((e) => e.id)}`)).toEqual(['Matrix:add', 'Technogym:add'])
  })
  it('recherche par l’une ou l’autre marque', () => {
    expect(searchLibrary([adducteurs], 'matrix').map((e) => e.id)).toEqual(['add'])
    expect(searchLibrary([adducteurs], 'technogym').map((e) => e.id)).toEqual(['add'])
  })
})

describe('exerciseChoices', () => {
  it('sans machine, puis toutes les machines par marque (sans marque en dernier)', () => {
    const { free, brands } = exerciseChoices(exercises)
    expect(free.map((e) => e.id)).toEqual(['militaire', 'pompes'])
    expect(brands.map((g) => `${g.brand}:${g.items.map((e) => e.id)}`)).toEqual(['Hammer Strength:presse', 'Technogym:peck', 'Sans marque:curl'])
  })
})

describe('sessionLibrary', () => {
  it('tous les exercices, par ordre alphabétique', () => {
    expect(sessionLibrary(exercises).map((e) => e.id)).toEqual(['militaire', 'curl', 'peck', 'pompes', 'presse'])
  })
  it('recherche sans accents, par nom, muscle, marque, position ou matériel, plusieurs mots', () => {
    const library = sessionLibrary(exercises)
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
    const library = sessionLibrary([ex('a', 'Curl pupitre'), ex('b', 'Leg curl'), ex('c', 'Hip thrust')])
    expect(searchLibrary(library, 'curl').map((e) => e.name)).toEqual(['Curl pupitre', 'Leg curl'])
  })
  it('trouve aussi par muscle secondaire, après les exercices dont c’est le muscle principal', () => {
    const library = sessionLibrary([
      ex('a', 'Développé couché', { secondary_muscles: ['triceps', 'epaules'] }),
      ex('b', 'Extension poulie', {}, 'triceps'),
      ex('c', 'Écarté'),
    ])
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
