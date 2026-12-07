import { beforeAll, describe, expect, it } from 'vitest'
import { ensureTemporal } from './dates'
import { formatMonth, monthOf, monthWeeks, shiftMonth } from './calendar'

beforeAll(ensureTemporal)

describe('calendrier', () => {
  it('range les jours du mois du lundi au dimanche', () => {
    // 1er décembre 2026 : un mardi ; 31 décembre : un jeudi
    const weeks = monthWeeks('2026-12')
    expect(weeks).toHaveLength(5)
    expect(weeks[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(weeks[4]).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null])
  })
  it('février qui commence un lundi tient en quatre semaines', () => {
    expect(monthWeeks('2027-02')).toHaveLength(4)
    expect(monthWeeks('2027-02')[0][0]).toBe('2027-02-01')
  })
  it('passe d’un mois à l’autre, même d’une année à l’autre', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(monthOf('2026-11-24')).toBe('2026-11')
  })
  it('écrit le mois en toutes lettres', () => {
    expect(formatMonth('2026-11')).toBe('novembre 2026')
  })
})
