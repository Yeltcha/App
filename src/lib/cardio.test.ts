import { describe, expect, it } from 'vitest'
import {
  cardioTarget, describeCardio, describeSessionCardio, formatDuration, parseCardioFields, parseDuration, parseMetric,
  sessionCardioColumns, sessionMetrics, toCardioFields,
} from './cardio'
import { parseRow, parseRows, toRow, type RowState } from './setRows'
import { describeSet, plannedSets } from './setPlan'

const row = (patch: Partial<RowState> = {}): RowState => ({
  kind: 'normal', repMin: '1', repMax: '', rpe: '', weight: '', tempo: '', pct: '', pct1rm: '',
  time: '', distance: '', calories: '', watts: '', ...patch,
})

describe('durées cardio', () => {
  it('lit min:s, h:min:s, secondes, minutes et heures', () => {
    expect(parseDuration('1:30')).toBe(90)
    expect(parseDuration('0:45')).toBe(45)
    expect(parseDuration('1:05:00')).toBe(3900)
    expect(parseDuration('30 s')).toBe(30)
    expect(parseDuration('30s')).toBe(30)
    expect(parseDuration('20')).toBe(1200)
    expect(parseDuration('20 min')).toBe(1200)
    expect(parseDuration('1,5 min')).toBe(90)
    expect(parseDuration('1 min 30')).toBe(90)
    expect(parseDuration('1h')).toBe(3600)
    expect(parseDuration('1h15')).toBe(4500)
    expect(parseDuration('')).toBeNull()
  })

  it('refuse le reste', () => {
    expect(parseDuration('abc')).toBeUndefined()
    expect(parseDuration('1:75')).toBeUndefined()
    expect(parseDuration('0')).toBeUndefined()
    expect(parseDuration('7 h')).toBeUndefined()
  })

  it('affiche une durée relue à l’identique', () => {
    for (const sec of [30, 60, 90, 1200, 3900]) expect(parseDuration(formatDuration(sec))).toBe(sec)
    expect(formatDuration(30)).toBe('30 s')
    expect(formatDuration(1200)).toBe('20 min')
    expect(formatDuration(105)).toBe('1:45')
    expect(formatDuration(3900)).toBe('1:05:00')
  })
})

describe('objectifs cardio', () => {
  it('lit des entiers dans leurs bornes', () => {
    expect(parseMetric('distance_m', '2 000')).toBe(2000)
    expect(parseMetric('watts', '250')).toBe(250)
    expect(parseMetric('calories', '12,5')).toBeUndefined()
    expect(parseMetric('watts', '5000')).toBeUndefined()
    expect(parseMetric('calories', ' ')).toBeNull()
  })

  it('demande au moins un objectif, et pas des watts seuls', () => {
    expect(parseCardioFields({ time: '', distance: '', calories: '', watts: '' })).toMatch(/au moins un objectif/)
    expect(parseCardioFields({ time: '', distance: '', calories: '', watts: '300' })).toMatch(/watts/)
    expect(parseCardioFields({ time: '30 s', distance: '', calories: '', watts: '300' }))
      .toEqual({ duration_sec: 30, distance_m: null, calories: null, watts: 300 })
  })

  it('décrit un intervalle en clair', () => {
    expect(describeCardio({ distance_m: 500, duration_sec: 105 })).toBe('500 m en 1:45')
    expect(describeCardio({ duration_sec: 30, watts: 300 })).toBe('30 s à 300 W')
    expect(describeCardio({ calories: 20 })).toBe('20 cal')
    expect(describeCardio({ distance_m: 2000 })).toBe('2\u202f000 m')
    expect(describeCardio({ duration_sec: 1200 })).toBe('20 min')
  })

  it('reprend les anciennes minutes comme un temps', () => {
    expect(cardioTarget({ rep_min: 10 })).toEqual({ duration_sec: 600, distance_m: null, calories: null, watts: null })
    expect(cardioTarget({ rep_min: 1, distance_m: 500 }).duration_sec).toBeNull()
    const old = { kind: 'normal' as const, rep_min: 10, rep_max: null, target_rpe: null, target_weight_kg: null }
    expect(describeSet(old, 'cardio', null)).toBe('10 min')
    expect(toRow(old, true).time).toBe('10 min')
  })
})

describe('intervalles dans le programme', () => {
  it('enregistre les objectifs avec les séries et les relit', () => {
    const plan = parseRows([row({ kind: 'warmup', time: '5 min' }), row({ distance: '500', time: '1:45' }), row({ calories: '20' })], true)
    expect(plan).toEqual([
      expect.objectContaining({ kind: 'warmup', duration_sec: 300, rep_min: 5 }),
      expect.objectContaining({ kind: 'normal', distance_m: 500, duration_sec: 105, target_rpe: null, target_weight_kg: null }),
      expect.objectContaining({ calories: 20, duration_sec: null }),
    ])
    const sets = plannedSets({ target_sets: 3, rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: null, set_plan: plan as never })
    expect(sets[1]).toMatchObject({ distance_m: 500, duration_sec: 105 })
    expect(describeSet(sets[1], 'cardio', null)).toBe('500 m en 1:45')
    expect(toCardioFields(cardioTarget(sets[1]))).toEqual({ time: '1:45', distance: '500', calories: '', watts: '' })
  })

  it('signale l’intervalle invalide', () => {
    expect(parseRow(row(), 1, true)).toBe('Intervalle 2 : indique au moins un objectif (temps, distance, calories ou watts).')
    expect(parseRow(row({ time: 'vite' }), 0, true)).toMatch(/^Intervalle 1 : temps invalide/)
  })

  it('un top set ou un back-off devient un intervalle', () => {
    expect(parseRow(row({ kind: 'top', time: '1 min' }), 0, true)).toMatchObject({ kind: 'normal' })
  })
})

describe('intervalles en séance', () => {
  it('préremplit le réalisé avec l’objectif', () => {
    expect(sessionCardioColumns({ duration_sec: 30, distance_m: null, calories: null, watts: 300 })).toEqual({
      target_duration_sec: 30, target_distance_m: null, target_calories: null, target_watts: 300,
      duration_sec: 30, distance_m: null, calories: null, watts: 300,
    })
  })

  it('montre les colonnes des objectifs, sinon temps et distance', () => {
    expect(sessionMetrics([{ target_distance_m: 500, distance_m: 500 }, { target_watts: 250 }])).toEqual(['distance_m', 'watts'])
    expect(sessionMetrics([{}])).toEqual(['duration_sec', 'distance_m'])
  })

  it('décrit le réalisé, y compris les anciennes séances en minutes', () => {
    expect(describeSessionCardio({ reps: 0, distance_m: 500, duration_sec: 102 })).toBe('500 m en 1:42')
    expect(describeSessionCardio({ reps: 10 })).toBe('10 min')
  })
})
