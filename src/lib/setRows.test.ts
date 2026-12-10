import { describe, expect, it } from 'vitest'
import { parseRow, parseRows, prepRow, resizeRows, rowActions, splitPrep, toRow, type RowState } from './setRows'
import type { PlannedSet } from './setPlan'

const row = (patch: Partial<RowState> = {}): RowState => ({
  kind: 'normal', repMin: '5', repMax: '', rpe: '', weight: '', tempo: '', pct: '', pct1rm: '',
  time: '', distance: '', calories: '', watts: '', ...patch,
})

describe('séries en cours d’édition', () => {
  it('garde le % du 1RM à l’aller-retour', () => {
    const set: PlannedSet = { kind: 'top', rep_min: 3, rep_max: null, target_rpe: 8, target_weight_kg: null, tempo: '3-1-X-0', backoff_pct: null, pct_1rm: 87.5, work_pct: null }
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

describe('échauffement et montée en gamme', () => {
  it('charge en % de la charge de travail, le kg est alors ignoré', () => {
    const r = row({ kind: 'warmup', repMin: '8', work: '50', weight: '40' })
    expect(parseRow(r, 0, false)).toMatchObject({ kind: 'warmup', work_pct: 50, target_weight_kg: null })
    expect(parseRow(row({ kind: 'ramp', weight: '60' }), 0, false)).toMatchObject({ kind: 'ramp', work_pct: null, target_weight_kg: 60 })
    expect(toRow({ kind: 'ramp', rep_min: 3, rep_max: null, target_rpe: null, target_weight_kg: null, work_pct: 85 }).work).toBe('85')
  })
  it('le % de travail ne vaut que pour l’échauffement et la montée en gamme', () => {
    expect(parseRow(row({ work: '50' }), 0, false)).toMatchObject({ work_pct: null })
  })
  it('refuse un % hors bornes ou sans série de travail après', () => {
    expect(parseRow(row({ kind: 'warmup', work: '150' }), 0, false)).toMatch(/% de la charge de travail invalide/)
    expect(parseRows([row(), row({ kind: 'ramp', work: '80' })], false)).toMatch(/Série 2 : .*avant une série de travail/)
    expect(parseRows([row({ kind: 'ramp', work: '80' }), row({ kind: 'top' })], false)).not.toBeTypeOf('string')
  })
  it('ajoute la montée type en tête, sans dépasser 20 séries', () => {
    const rows = rowActions.addPrep([row(), row()])
    expect(rows.map((r) => [r.kind, r.repMin, r.work])).toEqual([['warmup', '8', '50'], ['ramp', '5', '70'], ['ramp', '3', '85'], ['normal', '5', undefined], ['normal', '5', undefined]])
    expect(rowActions.addPrep(Array.from({ length: 19 }, () => row()))).toHaveLength(20)
  })
  it('top set + back-off laisse l’échauffement en place', () => {
    const rows = rowActions.topAndBackoff([prepRow('warmup', 8, 50), row(), row()])
    expect(rows.map((r) => r.kind)).toEqual(['warmup', 'top', 'backoff'])
  })
  it('les séries ajoutées après un échauffement sont des séries de travail', () => {
    const rows = resizeRows([prepRow('warmup', 8, 50)], 3, row({ repMin: '10' }))
    expect(rows.slice(1).map((r) => [r.kind, r.repMin, r.work])).toEqual([['normal', '10', ''], ['normal', '10', '']])
  })
  it('sépare la préparation des séries de travail', () => {
    const { prep, work } = splitPrep([{ kind: 'warmup' as const }, { kind: 'ramp' as const }, { kind: 'normal' as const }, { kind: 'warmup' as const }])
    expect(prep).toHaveLength(2)
    expect(work).toHaveLength(2)
  })
})

describe('drop sets dans le réglage des séries', () => {
  const base = { kind: 'normal' as const, rep_min: 10, rep_max: 12, target_rpe: null, target_weight_kg: null, tempo: null }

  it('lit et vérifie les drops d’une ligne', async () => {
    const { parseRow, toRow } = await import('./setRows')
    const row = { ...toRow(base), drops: '2', dropBy: '20', dropUnit: 'pct' as const, dropReps: '' }
    expect(parseRow(row, 0, false)).toMatchObject({ drop_count: 2, drop_pct: 20, drop_kg: null, drop_reps: null })
    expect(parseRow({ ...row, dropBy: '120' }, 2, false)).toMatch(/^Série 3 : baisse des drops invalide/)
    expect(parseRow({ ...row, dropUnit: 'kg', dropBy: '7,5', dropReps: '8' }, 0, false)).toMatchObject({ drop_kg: 7.5, drop_pct: null, drop_reps: 8 })
    // Un échauffement n'a pas de drops
    expect(parseRow({ ...row, kind: 'warmup' }, 0, false)).not.toHaveProperty('drop_count')
  })

  it('réglage simple : drops après la dernière série ou après chacune', async () => {
    const { simplePlan, withDrops } = await import('./setRows')
    const drops = { count: 1, pct: null, kg: 10, reps: null }
    const last = withDrops([base, base, base], drops, 'last')
    expect(last.map((s) => s.drop_count ?? null)).toEqual([null, null, 1])
    expect(simplePlan(last)).toMatchObject({ drops, dropScope: 'last', prep: [] })
    const all = withDrops([base, base], drops, 'all')
    expect(simplePlan(all)).toMatchObject({ drops, dropScope: 'all' })
    // Des drops différents d'une série à l'autre : réglage série par série
    expect(simplePlan([all[0], { ...all[1], drop_count: 2 }])).toBeNull()
    // Sans drops ni échauffement : pas de plan simple (séries identiques classiques)
    expect(simplePlan([base, base])).toBeNull()
  })

  it('raccourci : un drop sur la dernière série de travail', async () => {
    const { rowActions, toRow } = await import('./setRows')
    const rows = rowActions.dropLast([toRow(base), toRow(base)])
    expect(rows.map((r) => r.drops ?? '')).toEqual(['', '1'])
  })
})
