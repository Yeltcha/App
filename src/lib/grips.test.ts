import { describe, expect, it } from 'vitest'
import { gripKey, gripLabel, gripOf, hasGrip, parseGripKey } from './grips'

describe('prise', () => {
  it('libellés courts', () => {
    expect(gripLabel({ grip: 'pronation', grip_width: 'epaules' })).toBe('Pronation · largeur d’épaules')
    expect(gripLabel({ grip: 'supination', grip_width: 'serree' })).toBe('Supination · serrée')
    expect(gripLabel({ grip: 'neutre' })).toBe('Prise neutre')
    expect(gripLabel({ grip_width: 'large' })).toBe('Prise large')
    expect(gripLabel({ grip: null, grip_width: null })).toBe('')
    expect(gripLabel(undefined)).toBe('')
  })

  it('clé d’historique, relue depuis l’adresse', () => {
    const g = { grip: 'pronation' as const, grip_width: 'large' as const }
    expect(gripKey(g)).toBe('pronation/large')
    expect(parseGripKey(gripKey(g))).toEqual(g)
    expect(parseGripKey('mixte/')).toEqual({ grip: 'mixte', grip_width: null })
    expect(parseGripKey(null)).toEqual({ grip: null, grip_width: null })
    expect(parseGripKey('n_importe/quoi')).toEqual({ grip: null, grip_width: null })
    expect(gripKey({})).toBe('')
  })

  it('recopie seulement une prise précisée', () => {
    expect(gripOf({ grip: 'supination', grip_width: null })).toEqual({ grip: 'supination' })
    expect(gripOf({})).toEqual({})
    expect(hasGrip({ grip_width: 'serree' })).toBe(true)
    expect(hasGrip(null)).toBe(false)
  })
})
