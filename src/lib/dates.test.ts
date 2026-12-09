import { beforeAll, describe, expect, it } from 'vitest'
import { daysBetween, ensureTemporal, formatClock, formatDuration, formatMinutes, formatNumericDate } from './dates'

beforeAll(ensureTemporal)

describe('dates', () => {
  it('formate une durée en heures et minutes', () => {
    expect(formatDuration(0, 65 * 60_000)).toMatch(/1\s?h.*5\s?min/)
    expect(formatDuration(0, 20_000)).toBe('< 1 min')
    // Durée moyenne qui tombe entre deux millisecondes (page Stats)
    expect(formatDuration(0, (3600 + 3600 + 1801) / 3 * 1000)).toMatch(/50\s?min/)
  })
  it('formate le minuteur de repos', () => {
    expect(formatClock(90)).toBe('1:30')
    expect(formatClock(4.2)).toBe('0:05')
    expect(formatClock(-3)).toBe('0:00')
  })
  it('compte les jours entre deux dates', () => {
    expect(daysBetween('2026-02-27', '2026-03-01')).toBe(2)
  })
  it('écrit la date en JJ/MM/AAAA', () => {
    expect(formatNumericDate('2026-12-07')).toBe('07/12/2026')
    expect(formatNumericDate('2027-01-31')).toBe('31/01/2027')
  })
  it('écrit la durée en minutes', () => {
    expect(formatMinutes(0, 90 * 60_000)).toBe('90 min')
    expect(formatMinutes(0, 109 * 60_000 + 20_000)).toBe('109 min')
    expect(formatMinutes(0, 20_000)).toBe('< 1 min')
  })
})
