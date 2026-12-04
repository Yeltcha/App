import { describe, expect, it } from 'vitest'
import { parseRow, parseRows, resizeRows, rowActions, toRow, type RowState } from './setRows'
import type { PlannedSet } from './setPlan'

const row = (patch: Partial<RowState> = {}): RowState => ({
  kind: 'normal', repMin: '5', repMax: '', rpe: '', weight: '', tempo: '', pct: '', pct1rm: '',
  time: '', distance: '', calories: '', watts: '', ...patch,
})

describe('séries en cours d’édition', () => {
  it('garde le % du 1RM à l’aller-retour', () => {
    const set: PlannedSet = { kind: 'top', rep_min: 3, rep_max: null, target_rpe: 8, target_weight_kg: null, tempo: '3-1-X-0', backoff_pct: null, pct_1rm: 87.5 }
    expect(toRow(set).pct1rm).toBe('87,5')
    expect(parseRow(toRow(set), 0, false)).toEqual(set)
  })

  it('le % du 1RM remplace la charge en kg', () => {
    expect(parseRow(row({ pct1rm: '80', weight: '100' }), 0, false)).toMatchObject({ pct_1rm: 80, target_weight_kg: null })
    expect(parseRow(row({ weight: '100' }), 0, false)).toMatchObject({ pct_1rm: null, target_weight_kg: 100 })
  })

  it('refuse un % du 1RM hors limites', () => {
    expect(parseRow(row({ pct1rm: '150' }), 1, false)).toBe('Série 2 : % du 1RM invalide (entre 20 et 110, par exemple 80).')
  })

  it('un back-off en % ignore le % du 1RM', () => {
    const plan = parseRows([row({ kind: 'top', pct1rm: '85' }), row({ kind: 'backoff', pct: '10', pct1rm: '80' })], false)
    expect(plan).toMatchObject([{ pct_1rm: 85 }, { backoff_pct: 10, pct_1rm: null }])
  })

  it('refuse un back-off en % sans série de référence', () => {
    expect(parseRows([row({ kind: 'warmup' }), row({ kind: 'backoff', pct: '10' })], false)).toMatch(/^Série 2 : un back-off en %/)
  })

  it('ajoute des séries sur le modèle de la dernière', () => {
    const list = resizeRows([row({ kind: 'top', pct1rm: '85' })], 3, row())
    expect(list.map((r) => r.kind)).toEqual(['top', 'backoff', 'backoff'])
    expect(resizeRows(list, 1, row())).toHaveLength(1)
    expect(resizeRows(list, 0, row())).toBe(list)
  })

  it('raccourcis : top set + back-off et montée en RPE', () => {
    expect(rowActions.topAndBackoff([row(), row()]).map((r) => r.kind)).toEqual(['top', 'backoff'])
    expect(rowActions.ramp([row({ rpe: '7' }), row(), row()]).map((r) => r.rpe)).toEqual(['7', '7.5', '8'])
  })
})
