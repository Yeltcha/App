import { describe, expect, it } from 'vitest'
import { bestSuccessfulBar, nextAttemptWeight, defaultStep, forcePlanLines, isTestStep, readSteps, stepAfter, stepToDo, testStep, withBlockSteps } from './forceBlockSteps'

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

describe('bloc Force dans une séance', () => {
  const plan = (pct: number) => ({ set_plan: [{ kind: 'top' as const, rep_min: 3, rep_max: null, target_rpe: null, target_weight_kg: null, pct_1rm: pct }], notes: `à ${pct} %`, test_1rm: false })
  const block = {
    id: 'b', name: 'Squat', exercise_id: 'squat', loops: true, rest_sec: 240, notes: 'bloc', created_by: null, created_at: '', updated_at: '',
    steps: [plan(80), plan(85), { ...plan(90), notes: null }],
  }
  const we = (id: string, force_block_id: string | null) => ({
    id, force_block_id, exercise_id: 'autre', specialty: 'bodybuilding' as const, notes: 'séance', set_plan: null, rest_sec: 90,
  })

  it('prend la séance du bloc où en est l’athlète, les autres exercices ne changent pas', () => {
    const { exercises, steps } = withBlockSteps([we('a', 'b'), we('c', null)], new Map([['b', block]]), new Map([['b', { next_step: 2 }]]))
    expect(exercises[0]).toMatchObject({ exercise_id: 'squat', specialty: 'force', rest_sec: 240, notes: 'à 85 %', target_sets: 1, rep_min: 3 })
    expect(exercises[0]).toMatchObject({ set_plan: [{ pct_1rm: 85 }] })
    expect(exercises[1]).toEqual(we('c', null))
    expect(steps.get('a')).toMatchObject({ step: 2, total: 3 })
    expect(steps.has('c')).toBe(false)
  })

  it('sans progression : séance 1 ; consignes du bloc si la séance n’en a pas', () => {
    expect(withBlockSteps([we('a', 'b')], new Map([['b', block]]), new Map()).steps.get('a')?.step).toBe(1)
    const third = withBlockSteps([we('a', 'b')], new Map([['b', block]]), new Map([['b', { next_step: 3 }]]))
    expect(third.exercises[0].notes).toBe('bloc')
  })

  it('bloc supprimé ou introuvable : l’exercice garde son réglage', () => {
    expect(withBlockSteps([we('a', 'x')], new Map([['b', block]]), new Map()).exercises[0]).toEqual(we('a', 'x'))
  })

  it('résume une séance en regroupant les séries identiques', () => {
    const top = { kind: 'top' as const, rep_min: 3, rep_max: null, target_rpe: null, target_weight_kg: null, pct_1rm: 85 }
    const backoff = { kind: 'backoff' as const, rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: null, backoff_pct: 10 }
    const warmup = { kind: 'warmup' as const, rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: 60 }
    expect(forcePlanLines([warmup, top, backoff, backoff, backoff])).toEqual(['1 × 3 à 85 %', '3 × 5 −10 %'])
  })
})

describe('séance Test 1RM', () => {
  it('propose la meilleure barre réussie, séries cochées seulement', () => {
    expect(bestSuccessfulBar([])).toBeNull()
    expect(bestSuccessfulBar([
      { done: true, reps: 3, weight_kg: 100 },
      { done: true, reps: 1, weight_kg: '137.5' },
      { done: false, reps: 1, weight_kg: 145 },
      { done: true, reps: 0, weight_kg: 142.5 },
    ])).toBe(137.5)
  })

  it('reconnaît la séance de test du bloc', () => {
    const b = { steps: [defaultStep(), testStep()] }
    expect(isTestStep(b, 2)).toBe(true)
    expect(isTestStep(b, 1)).toBe(false)
    expect(isTestStep(b, null)).toBe(false)
    expect(isTestStep(undefined, 2)).toBe(false)
  })

  it('tentative suivante : meilleure barre réussie + 2,5 kg, sinon on retente la plus lourde', () => {
    expect(nextAttemptWeight([{ done: true, reps: 1, weight_kg: 140 }, { done: false, reps: 1, weight_kg: 145 }])).toBe(142.5)
    expect(nextAttemptWeight([{ done: false, reps: 1, weight_kg: 140 }])).toBe(140)
  })
})
