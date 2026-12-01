import { describe, expect, it } from 'vitest'
import { compactTempo, describeTempo, parseTempo } from './tempo'

describe('parseTempo', () => {
  it('normalise les écritures courantes', () => {
    expect(parseTempo('3-1-x-0')).toBe('3-1-X-0')
    expect(parseTempo(' 3 1 X 0 ')).toBe('3-1-X-0')
    expect(parseTempo('31X0')).toBe('3-1-X-0')
    expect(parseTempo('4.0.1.0')).toBe('4-0-1-0')
    expect(parseTempo('10-0-1-0')).toBe('10-0-1-0')
  })
  it('vide = pas de tempo', () => {
    expect(parseTempo('')).toBeNull()
    expect(parseTempo('   ')).toBeNull()
  })
  it('refuse le reste', () => {
    expect(parseTempo('3-1-1')).toBeUndefined()
    expect(parseTempo('lent')).toBeUndefined()
    expect(parseTempo('3-1-1-0-2')).toBeUndefined()
    expect(parseTempo('123-1-1-0')).toBeUndefined()
  })
})

describe('describeTempo', () => {
  it('décrit chaque phase', () => {
    expect(describeTempo('3-1-X-0')).toBe('3 s de descente · 1 s en bas · montée explosive · sans pause en haut')
    expect(describeTempo('2-0-2-1')).toBe('2 s de descente · sans pause en bas · 2 s de montée · 1 s en haut')
  })
})

describe('compactTempo', () => {
  it('colle les temps à un chiffre', () => {
    expect(compactTempo('3-1-X-0')).toBe('31X0')
    expect(compactTempo('10-0-1-0')).toBe('10-0-1-0')
  })
})
