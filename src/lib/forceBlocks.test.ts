import { describe, expect, it } from 'vitest'
import { defaultStep, readSteps, stepAfter, stepToDo, testStep } from './forceBlocks'

const block = (n: number, loops: boolean) => ({ steps: Array.from({ length: n }, defaultStep), loops })

describe('blocs Force réutilisables', () => {
  it('séance à faire : la 1re sans progression, bornée à la dernière', () => {
    expect(stepToDo(block(7, false), null)).toBe(1)
    expect(stepToDo(block(7, false), { next_step: 4 })).toBe(4)
    expect(stepToDo(block(3, false), { next_step: 9 })).toBe(3)
  })

  it('après la dernière : boucle vers la 1re, ou répète la dernière', () => {
    expect(stepAfter(block(7, true), 3)).toEqual({ next: 4, lapDone: false })
    expect(stepAfter(block(7, true), 7)).toEqual({ next: 1, lapDone: true })
    expect(stepAfter(block(7, false), 7)).toEqual({ next: 7, lapDone: false })
  })

  it('lit les séances de la base et garde le % du 1RM', () => {
    const steps = readSteps([{ set_plan: [{ kind: 'top', rep_min: 1, pct_1rm: '100' }], test_1rm: true }, {}])
    expect(steps[0]).toMatchObject({ test_1rm: true, notes: null, set_plan: [{ kind: 'top', rep_min: 1, pct_1rm: 100, rep_max: null }] })
    expect(steps[1]).toEqual({ set_plan: [], notes: null, test_1rm: false })
    expect(readSteps(null)).toEqual([])
  })

  it('séance test 1RM : montée puis une tentative à 100 %', () => {
    const t = testStep()
    expect(t.test_1rm).toBe(true)
    expect(t.set_plan.at(-1)).toMatchObject({ kind: 'top', rep_min: 1, pct_1rm: 100 })
  })
})
