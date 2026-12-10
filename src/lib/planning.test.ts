import { describe, expect, it, vi } from 'vitest'
import type { Program, WorkoutExercise } from './types'

// Supabase factice : garde chaque insertion pour vérifier ce qui est copié
const inserts: { table: string; rows: unknown }[] = []
vi.mock('./supabase', () => ({
  supabase: {
    from: (table: string) => ({
      insert: (rows: unknown) => {
        inserts.push({ table, rows })
        const data = table === 'workouts'
          ? { id: 'nouvelle' }
          : (rows as { position: number }[]).map((r, i) => ({ id: `ex${i}`, position: r.position }))
        const result = { data, error: null }
        return { select: () => ({ single: async () => result, then: (ok: (r: typeof result) => void) => ok(result) }) }
      },
    }),
  },
  unwrap: <T,>(r: { data: T }) => r.data,
}))

const { importSources, importWorkout } = await import('./planning')

const exercise = (id: string, position: number, extra: Partial<WorkoutExercise> = {}): WorkoutExercise => ({
  id, workout_id: 'source', exercise_id: `mvt-${id}`, position, target_sets: 3, rep_min: 8, rep_max: 10,
  target_weight_kg: null, rest_sec: 120, notes: null, specialty: 'none' as WorkoutExercise['specialty'], target_rpe: null,
  set_plan: null, superset_with_previous: false, notes_visible: false, tempo: null, ...extra,
})

describe('importWorkout', () => {
  it('copie la séance et tous les réglages de ses exercices à la fin des séances hors bloc', async () => {
    inserts.length = 0
    const source = {
      id: 'source', program_id: 'autre', name: 'Push', position: 2, notes: 'Lourd', is_bonus: false,
      block_id: 'bloc', week: 3, created_at: '',
      exercises: [
        exercise('a', 0, { set_plan: [{ kind: 'warmup', reps: 5, work_pct: 50 }] as never, force_block_id: 'force' }),
        exercise('b', 1, { superset_with_previous: true, machine_brand: 'Technogym', machine_position: 'seated' as never }),
      ],
    }
    const current = [
      { id: 'x', block_id: null, position: 0 }, { id: 'y', block_id: null, position: 4 }, { id: 'z', block_id: 'b', position: 9 },
    ] as never
    expect(await importWorkout(source, 'courant', current, true)).toBeNull()

    expect(inserts[0]).toEqual({
      table: 'workouts',
      rows: { program_id: 'courant', block_id: null, week: null, position: 5, name: 'Push', notes: 'Lourd', is_bonus: true },
    })
    const rows = inserts[1].rows as Record<string, unknown>[]
    expect(inserts[1].table).toBe('workout_exercises')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ workout_id: 'nouvelle', exercise_id: 'mvt-a', force_block_id: 'force', set_plan: source.exercises[0].set_plan })
    expect(rows[1]).toMatchObject({ workout_id: 'nouvelle', superset_with_previous: true, machine_brand: 'Technogym', machine_position: 'seated' })
    expect(rows.every((r) => !('id' in r))).toBe(true)
    // L'original n'est pas modifié
    expect(source.is_bonus).toBe(false)
    expect(source.exercises[0].workout_id).toBe('source')
  })

  it('place la séance en premier si le programme n’a encore aucune séance hors bloc', async () => {
    inserts.length = 0
    await importWorkout({ id: 's', name: 'Legs', notes: null, is_bonus: true, exercises: [] } as never, 'courant', [], false)
    expect(inserts).toHaveLength(1)
    expect(inserts[0].rows).toMatchObject({ position: 0, is_bonus: false })
  })
})

describe('importSources', () => {
  const program = (id: string, name: string, ...athletes: (string | null)[]) =>
    ({ id, name, program_athletes: athletes.filter((a) => a !== null).map((athlete_id) => ({ athlete_id })) }) as unknown as Program
  it('modèles d’abord, puis un groupe par athlète, sans le programme courant', () => {
    const names: Record<string, string> = { a1: 'Zoé', a2: 'Alex' }
    const groups = importSources([
      program('p1', 'PPL', 'a1'), program('p2', 'Full body', null), program('courant', 'Actuel', 'a2'),
      program('p3', 'Haut / bas', 'a2'), program('p4', 'Force', 'a2'), program('p5', 'Bras', null),
    ], 'courant', (id) => names[id])
    expect(groups.map((g) => [g.label, g.programs.map((p) => p.name)])).toEqual([
      ['Modèles', ['Bras', 'Full body']],
      ['Alex', ['Force', 'Haut / bas']],
      ['Zoé', ['PPL']],
    ])
  })

  it('un programme partagé apparaît sous chacun de ses athlètes', () => {
    const names: Record<string, string> = { a1: 'Zoé', a2: 'Alex' }
    const groups = importSources([program('p1', 'Commun', 'a1', 'a2'), program('courant', 'Actuel', null)], 'courant', (id) => names[id])
    expect(groups.map((g) => [g.label, g.programs.map((p) => p.name)])).toEqual([
      ['Alex', ['Commun']],
      ['Zoé', ['Commun']],
    ])
  })

  it('rien à proposer quand il n’y a qu’un programme', () => {
    expect(importSources([program('courant', 'Seul', null)], 'courant', () => '')).toEqual([])
  })
})
