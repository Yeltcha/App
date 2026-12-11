import { describe, expect, it } from 'vitest'
import { maxFor, type ReferenceMax } from './oneRepMax'
import { historyKey } from './lastSession'

const estimate = (kg: number): ReferenceMax => ({ kg, source: 'estimé', date: '2026-12-01' })

describe('maxFor', () => {
  const maxes = new Map<string, ReferenceMax>([
    ['chest', estimate(80)],
    [historyKey('chest', 'Matrix'), estimate(80)],
    [historyKey('chest', 'Technogym'), estimate(60)],
  ])

  it('1RM estimé sur la marque de la machine, sans mélanger les marques', () => {
    expect(maxFor(maxes, 'chest', 'Technogym')?.kg).toBe(60)
    expect(maxFor(maxes, 'chest', 'Matrix')?.kg).toBe(80)
    expect(maxFor(maxes, 'chest', 'Hammer Strength')).toBeUndefined()
  })

  it('sans marque : la référence de l’exercice ; un 1RM testé vaut pour toutes les marques', () => {
    expect(maxFor(maxes, 'chest', null)?.kg).toBe(80)
    const tested = new Map<string, ReferenceMax>([['chest', { kg: 90, source: 'test', date: '2026-12-01' }]])
    expect(maxFor(tested, 'chest', 'Technogym')?.kg).toBe(90)
  })
})
