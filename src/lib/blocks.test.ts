import 'temporal-polyfill/global'
import { describe, expect, it } from 'vitest'
import { blockColumns, blockOffsets, copiedExercises, progressExercise, sortWorkouts, weekStartDate } from './blocks'
import type { WorkoutExercise } from './types'

const block = (id: string, position: number, weeks = 4) => ({ id, position, weeks, created_at: '2026-01-01T00:00:00Z' })
const workout = (id: string, block_id: string | null, week: number | null, position: number) =>
  ({ id, block_id, week, position, created_at: '2026-01-01T00:00:00Z' })

describe('sortWorkouts', () => {
  it('hors bloc, puis bloc par bloc, semaine par semaine, place par place', () => {
    const blocks = [block('B', 1), block('A', 0)]
    const list = [
      workout('b1', 'B', 1, 0), workout('a2-1', 'A', 2, 1), workout('a1-1', 'A', 1, 1),
      workout('libre', null, null, 5), workout('a1-0', 'A', 1, 0), workout('a2-0', 'A', 2, 0),
    ]
    expect(sortWorkouts(list, blocks).map((w) => w.id)).toEqual(['libre', 'a1-0', 'a1-1', 'a2-0', 'a2-1', 'b1'])
  })
})

describe('blockOffsets et weekStartDate', () => {
  it('semaine de départ cumulée de chaque bloc', () => {
    const offsets = blockOffsets([block('B', 1, 3), block('A', 0, 4), block('C', 2, 1)])
    expect([...offsets]).toEqual([['A', 0], ['B', 4], ['C', 7]])
  })
  it('date de la semaine', () => {
    expect(weekStartDate('2027-01-04', 4)).toBe('2027-02-01')
    expect(weekStartDate(null, 4)).toBeNull()
  })
})

describe('blockColumns', () => {
  it('séances prévues, ou plus si une semaine en contient davantage', () => {
    expect(blockColumns({ sessions_per_week: 3 }, [{ position: 0 }, { position: 1 }])).toBe(3)
    expect(blockColumns({ sessions_per_week: 3 }, [{ position: 4 }])).toBe(5)
  })
})

describe('progressExercise', () => {
  const item = {
    target_weight_kg: 100, target_rpe: 7.5,
    set_plan: [
      { kind: 'warmup' as const, rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: 60 },
      { kind: 'top' as const, rep_min: 3, rep_max: null, target_rpe: 8, target_weight_kg: 120 },
      { kind: 'backoff' as const, rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: null },
    ],
  }
  it('ajoute les kg et le RPE, sauf aux échauffements et aux valeurs vides', () => {
    const next = progressExercise(item, { kg: 2.5, rpe: 0.5 }, 2)
    expect(next.target_weight_kg).toBe(105)
    expect(next.target_rpe).toBe(8.5)
    expect(next.set_plan![0]).toEqual(item.set_plan[0])
    expect(next.set_plan![1]).toMatchObject({ target_weight_kg: 125, target_rpe: 9 })
    expect(next.set_plan![2]).toMatchObject({ target_weight_kg: null, target_rpe: null })
  })
  it('borne le RPE entre 6 et 10 et la charge à 0', () => {
    expect(progressExercise({ target_weight_kg: 2, target_rpe: 9.5, set_plan: null }, { kg: -5, rpe: 1 })).toEqual(
      { target_weight_kg: 0, target_rpe: 10, set_plan: null })
    expect(progressExercise({ target_weight_kg: null, target_rpe: 6.5, set_plan: null }, { kg: 0, rpe: -1 }).target_rpe).toBe(6)
  })
  it('sans progression, rien ne change', () => {
    expect(progressExercise(item, { kg: 0, rpe: 0 })).toBe(item)
  })
})

describe('copiedExercises', () => {
  it('retire l’identifiant et pointe vers la nouvelle séance', () => {
    const rows = copiedExercises([{ id: 'x', workout_id: 'old', target_weight_kg: 50, target_rpe: null, set_plan: null } as unknown as WorkoutExercise], 'new', { kg: 5, rpe: 0 })
    expect(rows).toEqual([{ workout_id: 'new', target_weight_kg: 55, target_rpe: null, set_plan: null }])
  })
})
