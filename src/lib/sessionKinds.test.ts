import { describe, expect, it } from 'vitest'
import { sessionKinds, sessionNames } from './sessionKinds'

describe('types de séance', () => {
  it('séance libre de bodybuilding', () => {
    expect(sessionKinds({ workout_id: null, specialties: ['bodybuilding'] })).toEqual(['libre', 'bodybuilding'])
  })
  it('séance du programme avec force, cardio et test 1RM', () => {
    expect(sessionKinds({ workout_id: 'w1', is_bonus: false, specialties: ['cardio', 'force'], has_1rm_test: true }))
      .toEqual(['programme', 'force', 'cardio', 'test-1rm'])
  })
  it('séance bonus', () => {
    expect(sessionKinds({ workout_id: 'w2', is_bonus: true, specialties: [] })).toEqual(['bonus'])
  })
  it('sans la migration, seule l’origine est connue', () => {
    expect(sessionKinds({ workout_id: 'w1' })).toEqual(['programme'])
  })
  it('liste les noms des séances, sans doublon, par ordre alphabétique', () => {
    expect(sessionNames([{ name: 'Séance libre' }, { name: 'Push Ascending' }, { name: 'Séance libre' }, { name: 'platz SQUAT' }])).toEqual([
      { name: 'platz SQUAT', count: 1 }, { name: 'Push Ascending', count: 1 }, { name: 'Séance libre', count: 2 },
    ])
  })
})
