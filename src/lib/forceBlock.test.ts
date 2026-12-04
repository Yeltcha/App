import { describe, expect, it } from 'vitest'
import { cycleWeekIndex, usesForceBlocks, weekInBlocks, withForcePlans, type ForcePlan } from './forceBlock'
import { describeSet, plannedSetLoad, type PlannedSet } from './setPlan'
import type { WorkoutExercise } from './types'

const block = (id: string, position: number, weeks: number) => ({ id, position, weeks, created_at: '2026-12-01' })

describe('semaines du bloc Force', () => {
  it('un tour des séances fixes = une semaine', () => {
    expect(cycleWeekIndex(0, 3)).toBe(0)
    expect(cycleWeekIndex(2, 3)).toBe(0)
    expect(cycleWeekIndex(3, 3)).toBe(1)
    expect(cycleWeekIndex(7, 3)).toBe(2)
    expect(cycleWeekIndex(5, 0)).toBe(0)
  })

  it('les blocs se suivent, puis plus rien', () => {
    const blocks = [block('b2', 1, 2), block('b1', 0, 3)]
    expect(weekInBlocks(blocks, 0)).toMatchObject({ block: { id: 'b1' }, week: 1 })
    expect(weekInBlocks(blocks, 2)).toMatchObject({ block: { id: 'b1' }, week: 3 })
    expect(weekInBlocks(blocks, 3)).toMatchObject({ block: { id: 'b2' }, week: 1 })
    expect(weekInBlocks(blocks, 5)).toBeNull()
  })

  it('séances fixes avec blocs, ou programmation par blocs', () => {
    expect(usesForceBlocks([block('b', 0, 4)], [{ block_id: null }, { block_id: null }])).toBe(true)
    expect(usesForceBlocks([block('b', 0, 4)], [{ block_id: 'b' }])).toBe(false)
    expect(usesForceBlocks([], [{ block_id: null }])).toBe(false)
  })
})

const exercise = (id: string, specialty: WorkoutExercise['specialty']): WorkoutExercise => ({
  id, workout_id: 'w', exercise_id: `ex-${id}`, equipment_id: null, position: 0, target_sets: 3, rep_min: 8, rep_max: 10,
  target_weight_kg: null, rest_sec: 90, notes: 'base', specialty, target_rpe: 10, set_plan: null,
  superset_with_previous: false, notes_visible: true, tempo: null,
})

const top: PlannedSet = { kind: 'top', rep_min: 3, rep_max: null, target_rpe: null, target_weight_kg: null, pct_1rm: 85, tempo: '3-1-X-0' }
const backoff: PlannedSet = { kind: 'backoff', rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: null, backoff_pct: 10 }

describe('plan de la semaine dans la séance fixe', () => {
  const plans: ForcePlan[] = [
    { id: 'p1', program_id: 'p', block_id: 'b1', workout_exercise_id: 'squat', week: 2, set_plan: [top, backoff, backoff], notes: 'Semaine lourde' },
    { id: 'p2', program_id: 'p', block_id: 'b1', workout_exercise_id: 'curl', week: 2, set_plan: [top], notes: null },
  ]
  const exercises = [exercise('squat', 'force'), exercise('curl', 'bodybuilding')]

  it('remplace les séries des exercices Force seulement', () => {
    const [squat, curl] = withForcePlans(exercises, plans, 'b1', 2)
    expect(squat).toMatchObject({ set_plan: [top, backoff, backoff], target_sets: 3, rep_min: 3, rep_max: null, tempo: '3-1-X-0', notes: 'Semaine lourde' })
    expect(curl).toBe(exercises[1])
  })

  it('sans plan cette semaine, ou hors bloc : le réglage de base', () => {
    expect(withForcePlans(exercises, plans, 'b1', 1)).toEqual(exercises)
    expect(withForcePlans(exercises, plans, null, null)).toBe(exercises)
  })
})

describe('% du 1RM', () => {
  const max = { kg: 140, source: 'test' as const, date: '2026-11-01' }
  it('charge calculée depuis le 1RM, arrondie à 2,5 kg', () => {
    expect(plannedSetLoad(top, 'force', max)).toBe(120)
    expect(plannedSetLoad(top, 'force', undefined)).toBeNull()
    expect(plannedSetLoad({ ...top, target_weight_kg: 100 }, 'force', max)).toBe(100)
  })
  it('affichage', () => {
    expect(describeSet(top, 'force', 120).replace(/ /g, ' ')).toBe('3 à 85 % du 1RM, ≈ 120 kg')
  })
})
