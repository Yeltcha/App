import { describe, expect, it } from 'vitest'
import { availableKinds, sessionKinds } from './sessionKinds'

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
  it('ne propose que les filtres présents, dans l’ordre', () => {
    expect(availableKinds([
      { workout_id: null, specialties: ['cardio'] },
      { workout_id: 'w1', is_bonus: false, specialties: ['force'] },
    ])).toEqual(['programme', 'libre', 'force', 'cardio'])
  })
})
