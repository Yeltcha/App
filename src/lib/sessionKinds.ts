import type { SessionSummary } from './types'

/** Types de séance, affichés en pastilles dans l'historique ; une séance peut en avoir plusieurs (ex. programme + force). */
export type SessionKind = 'programme' | 'bonus' | 'libre' | 'force' | 'bodybuilding' | 'cardio' | 'test-1rm'

export const SESSION_KINDS: { value: SessionKind; label: string }[] = [
  { value: 'programme', label: 'Programme' },
  { value: 'bonus', label: 'Bonus' },
  { value: 'libre', label: 'Libre' },
  { value: 'force', label: 'Force' },
  { value: 'bodybuilding', label: 'Bodybuilding' },
  { value: 'cardio', label: 'Cardio' },
  { value: 'test-1rm', label: 'Test 1RM' },
]

export const SESSION_KIND_LABELS = Object.fromEntries(SESSION_KINDS.map((k) => [k.value, k.label])) as Record<SessionKind, string>

/**
 * Types d'une séance terminée : son origine (programme, bonus ou libre),
 * les spécialités de ses séries faites, et un test 1RM validé.
 */
export function sessionKinds(s: Pick<SessionSummary, 'workout_id' | 'is_bonus' | 'specialties' | 'has_1rm_test'>): SessionKind[] {
  const kinds: SessionKind[] = [s.workout_id ? (s.is_bonus ? 'bonus' : 'programme') : 'libre']
  for (const specialty of ['force', 'bodybuilding', 'cardio'] as const) {
    if (s.specialties?.includes(specialty)) kinds.push(specialty)
  }
  if (s.has_1rm_test) kinds.push('test-1rm')
  return kinds
}

/** Noms des séances de l'historique (filtre de l'historique), par ordre alphabétique, avec leur nombre. */
export function sessionNames(summaries: Pick<SessionSummary, 'name'>[]): { name: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const s of summaries) counts.set(s.name, (counts.get(s.name) ?? 0) + 1)
  return [...counts].map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base', numeric: true }))
}
