import { describe, expect, it, vi } from 'vitest'

// Faux client Supabase : chaque requête est une chaîne qui se résout avec la réponse prévue pour sa table
const calls: string[] = []
const answers: Record<string, { data: unknown; error: { message: string } | null }> = {}
function chain(table: string): unknown {
  const steps: string[] = []
  const proxy: unknown = new Proxy(() => {}, {
    get: (_t, key) => {
      if (key === 'then') {
        calls.push(`${table}.${steps.join('.')}`)
        const answer = steps[0] === 'delete' ? { data: null, error: null } : answers[table]
        return (resolve: (v: unknown) => void) => resolve(answer)
      }
      return (..._args: unknown[]) => { steps.push(String(key)); return proxy }
    },
  })
  return proxy
}
vi.mock('./supabase', () => ({
  supabase: { from: (table: string) => chain(table) },
  unwrap: <T,>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data },
}))

const { startSession } = await import('./sessions')

describe('startSession', () => {
  it('retire la séance créée si ses séries ne peuvent pas être préparées (réseau coupé)', async () => {
    answers.sessions = { data: { id: 's1' }, error: null }
    answers.workout_exercises = { data: null, error: { message: 'Failed to fetch' } }
    await expect(startSession({ athleteId: 'a1', workout: { id: 'w1', name: 'Haut' } as never })).rejects.toThrow('Failed to fetch')
    expect(calls).toContain('sessions.delete.eq')
  })
})
